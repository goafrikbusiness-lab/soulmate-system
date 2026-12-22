import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { hashPassword, verifyPassword, randomToken, encrypt } from "./lib/crypto.ts";
import { normalizePhone, todayMA, weekStartSunday, weekRanges, deliveryRate, stockStatus, restockSuggestion, addDays } from "./lib/rules.ts";
import { ozonCall, ozonCities, deepFind } from "./lib/ozon.ts";
import { reserve, release, movement, receiveReturn, type Line } from "./lib/stock.ts";
import { syncOzon, freezeWeek } from "./lib/sync.ts";
import { allowedSections, routeSections, cleanSections, ROLES } from "../shared/access.ts";
import { financeSummary, articleProfits, isExpenseCategory, cleanBook } from "../shared/finance.ts";
import { getToken, fetchOrder, parseOrder, signatureOk, saveTokens, enqueueYoucan, processYoucanQueue } from "./lib/youcan.ts";

type U = { id: number; name: string; role: "owner" | "admin" | "office" | "agent"; brands: number[]; pages: string[] };
const app = new Hono<{ Bindings: Env; Variables: { user: U } }>();
const SESSION_DAYS = 14;

// ---------- Auth ----------
app.post("/api/setup", async (c) => { // crée le 1er owner + 1ère marque, une seule fois
  const n = await c.env.DB.prepare("SELECT COUNT(*) n FROM users").first<{ n: number }>();
  if (n!.n > 0) return c.json({ error: "Déjà initialisé" }, 403);
  const b = await c.req.json();
  const brand = await c.env.DB.prepare("INSERT INTO brands (name, webhook_token) VALUES (?,?)").bind(b.brand || "Soulmate", randomToken()).run();
  await c.env.DB.prepare("INSERT INTO users (name,phone,role,brand_ids,password_hash) VALUES (?,?,?,?,?)")
    .bind(b.name, normalizePhone(b.phone) ?? b.phone, "owner", JSON.stringify([brand.meta.last_row_id]), await hashPassword(b.password)).run();
  return c.json({ ok: true });
});
app.post("/api/login", async (c) => {
  const { phone, password } = await c.req.json();
  const u = await c.env.DB.prepare("SELECT * FROM users WHERE phone=? AND is_active=1").bind(normalizePhone(phone) ?? phone).first<any>();
  if (!u || !(await verifyPassword(password, u.password_hash))) return c.json({ error: "Identifiants incorrects" }, 401);
  const token = randomToken();
  await c.env.DB.prepare("INSERT INTO sessions VALUES (?,?,?)").bind(token, u.id, new Date(Date.now() + SESSION_DAYS * 864e5).toISOString()).run();
  setCookie(c, "sid", token, { httpOnly: true, secure: true, sameSite: "Lax", path: "/", maxAge: SESSION_DAYS * 86400 });
  return c.json({ ok: true });
});
app.post("/api/logout", async (c) => { const t = getCookie(c, "sid"); if (t) await c.env.DB.prepare("DELETE FROM sessions WHERE token=?").bind(t).run(); deleteCookie(c, "sid"); return c.json({ ok: true }); });

// Le webhook YouCan est public mais protégé par son token : déclaré AVANT le middleware d'auth.
app.post("/api/leads/webhook", async (c) => {
  const token = c.req.query("token") || c.req.header("X-Webhook-Token");
  const brand = token ? await c.env.DB.prepare("SELECT id FROM brands WHERE webhook_token=?").bind(token).first<any>() : null;
  if (!brand) return c.json({ error: "forbidden" }, 403);
  const raw = await c.req.text(), ct = c.req.header("content-type") || "";
  let body: any = {};
  try { body = ct.includes("json") || raw.trim().startsWith("{") ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw) as any); } catch { body = {}; }
  // Signature YouCan (HMAC du corps brut avec le client secret). Le token de l'URL reste la protection principale :
  // une signature fausse est notée dans les logs mais ne bloque pas, pour ne jamais perdre une commande.
  const sig = c.req.header("x-youcan-signature"), secret = c.env.YOUCAN_CLIENT_SECRET;
  if (sig && secret && !(await signatureOk(raw, sig, secret))) await setSetting(c.env, "youcan_signature_mismatch", new Date().toISOString());
  await setSetting(c.env, "last_webhook", new Date().toISOString() + " " + raw.slice(0, 3000));
  const event = String(body.event_name ?? c.req.header("x-youcan-topic") ?? "order.created");
  if (!/^order\.create/.test(event)) return c.json({ ok: true, ignored: event }); // order.updated, order.paid… : rien à faire
  c.executionCtx.waitUntil(handleYoucanOrder(c.env, brand.id, body).catch((e) => setSetting(c.env, "last_webhook_error", new Date().toISOString() + " " + String(e))));
  return c.json({ ok: true });
});
/** Prix par nombre de pièces (offre : 1 pièce = 199, 2 pièces = 299…), par marque. */
async function getPacks(env: Env, brandId: number): Promise<{ qty: number; price: number }[]> {
  const r = await env.DB.prepare("SELECT value FROM app_settings WHERE key=?").bind(`pack_prices:${brandId}`).first<any>();
  try { return cleanPacks(JSON.parse(r?.value || "[]")); } catch { return []; }
}
function cleanPacks(x: unknown): { qty: number; price: number }[] {
  if (!Array.isArray(x)) return [];
  const m = new Map<number, number>();
  for (const p of x as any[]) { const q = Math.floor(Number(p?.qty)), pr = Number(p?.price); if (q >= 1 && pr > 0) m.set(q, pr); }
  return [...m].map(([qty, price]) => ({ qty, price })).sort((a, b) => a.qty - b.qty);
}
const setSetting = (env: Env, key: string, value: string) => env.DB.prepare("INSERT INTO app_settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(key, value).run();

app.use("/api/*", async (c, next) => {
  const t = getCookie(c, "sid");
  const row = t ? await c.env.DB.prepare("SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires_at>? AND u.is_active=1").bind(t, new Date().toISOString()).first<any>() : null;
  if (!row) return c.json({ error: "Non connecté" }, 401);
  const user: U = { id: row.id, name: row.name, role: row.role, brands: JSON.parse(row.brand_ids || "[]"), pages: allowedSections(row.role, row.pages) };
  c.set("user", user);
  // Accès par section, choisi par l'owner (Utilisateurs). Vérifié ici pour toute l'API, pas seulement dans le menu.
  const need = routeSections(c.req.method, c.req.path);
  if (need && !need.some((s) => user.pages.includes(s))) return c.json({ error: "Tu n'as pas accès à cette section. Demande à l'owner." }, 403);
  await next();
});
const isOwner = (u: U) => u.role === "owner";
const isStaff = (u: U) => u.role !== "agent";
const brandOk = (u: U, id: number) => isOwner(u) || u.brands.includes(id);
// Stock, articles, bons de livraison : contrôlés par les sections choisies par l'owner (middleware), plus par le rôle.
const needStaff = async (c: any, next: any) => (isStaff(c.get("user")) ? next() : c.json({ error: "Non autorisé" }, 403));
const needOwner = async (c: any, next: any) => (isOwner(c.get("user")) ? next() : c.json({ error: "Non autorisé" }, 403));

app.get("/api/me", async (c) => {
  const u = c.get("user");
  const ids = isOwner(u) ? undefined : u.brands;
  const brands = (await c.env.DB.prepare("SELECT id,name,color,order_moves_stock,low_stock_days,stuck_days FROM brands").all<any>()).results.filter((b) => !ids || ids.includes(b.id));
  const agents = isStaff(u) ? (await c.env.DB.prepare("SELECT id,name,brand_ids FROM users WHERE role='agent' AND is_active=1").all<any>()).results : [];
  return c.json({ user: u, brands, agents });
});

// ---------- Villes, vérification téléphone ----------
app.get("/api/cities", async (c) => {
  const brand = await c.env.DB.prepare("SELECT * FROM brands WHERE id=?").bind(Number(c.req.query("brand_id"))).first<any>();
  if (!brand) return c.json([]);
  const cached = await c.env.DB.prepare("SELECT value FROM app_settings WHERE key=?").bind(`cities:${brand.id}`).first<any>();
  if (cached) { const j = JSON.parse(cached.value); if (Date.now() - j.t < 864e5) return c.json(j.list); }
  const raw = await ozonCities(brand);
  const arr: any[] = Array.isArray(raw) ? raw : Object.values(deepFind(raw, ["cities"]) ?? raw);
  const list = arr.map((x: any) => ({ id: String(x.ID ?? x.id ?? x.CITY_ID), name: String(x.NAME ?? x.name ?? x.CITY_NAME) })).filter((x) => x.name);
  await c.env.DB.prepare("INSERT INTO app_settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(`cities:${brand.id}`, JSON.stringify({ t: Date.now(), list })).run();
  return c.json(list);
});
app.get("/api/phone/check", async (c) => {
  const phone = normalizePhone(c.req.query("phone") || "");
  if (!phone) return c.json({ error: "Numéro invalide (06/07/05 + 8 chiffres)" }, 400);
  const s = await c.env.DB.prepare("SELECT SUM(status='delivered') delivered, SUM(status IN ('returned','refused','return_received')) returned FROM orders WHERE phone=? AND deleted_at IS NULL").bind(phone).first<any>();
  return c.json({ phone, delivered: s?.delivered ?? 0, returned: s?.returned ?? 0, ozon_blacklist: null /* TODO phase 2 : V2/BlackList/SearchAjax (session client) */ });
});

// ---------- Commandes ----------
async function createOrder(env: Env, u: U, b: any) {
  const brandId = Number(b.brand_id);
  if (!brandOk(u, brandId)) return { status: 403, error: "Marque non autorisée" };
  const phone = normalizePhone(b.phone); if (!phone) return { status: 400, error: "Téléphone invalide" };
  if (!b.customer_name || !b.address || !b.city_id) return { status: 400, error: "Nom, ville (liste Ozon) et adresse obligatoires" };
  const price = Number(b.price); if (!(price > 0) && !(b.is_exchange && price === 0)) return { status: 400, error: "Prix obligatoire (0 seulement pour un échange)" };
  const agentId = u.role === "agent" ? u.id : Number(b.agent_id) || u.id;
  // Anti double envoi : le nonce est inséré en 1er (clé primaire => 2e tentative refusée).
  const n = await env.DB.prepare("INSERT OR IGNORE INTO app_settings (key,value) VALUES (?,?)").bind(`nonce:${b.nonce}`, new Date().toISOString()).run();
  if (!b.nonce || !n.meta.changes) return { status: 409, error: "Déjà envoyé — vérifie la liste en dessous." };
  const fail = async (status: number, error: string) => { await env.DB.prepare("DELETE FROM app_settings WHERE key=?").bind(`nonce:${b.nonce}`).run(); return { status, error }; };

  const brand = await env.DB.prepare("SELECT * FROM brands WHERE id=?").bind(brandId).first<any>();
  const lines: (Line & { art: any })[] = [];
  for (const it of b.items as { code: string; qty: number }[]) {
    const art = await env.DB.prepare("SELECT * FROM articles WHERE brand_id=? AND code=? AND archived_at IS NULL").bind(brandId, String(it.code).trim()).first<any>();
    if (!art) return fail(400, `Code inconnu : ${it.code}`);
    if (art.quantity < it.qty) return fail(400, `Stock insuffisant pour ${art.code} (${art.quantity} restantes)`);
    lines.push({ article_id: art.id, code: art.code, qty: Number(it.qty), art });
  }
  // Contrôle du prix : en dessous du minimum (ou du prix combo) => raison obligatoire + validation owner. Coupon = client déjà livré.
  const codesKey = lines.map((l) => `${l.code}x${l.qty}`).sort().join("+");
  const combos = (await env.DB.prepare("SELECT * FROM combos WHERE brand_id=?").bind(brandId).all<any>()).results;
  const combo = combos.find((x) => JSON.parse(x.items_json).map((i: any) => `${i.code}x${i.qty}`).sort().join("+") === codesKey);
  const pieces = lines.reduce((s, l) => s + l.qty, 0);
  const pack = (await getPacks(env, brandId)).find((p) => p.qty === pieces);
  const minTotal = combo ? combo.price : pack ? pack.price : lines.reduce((s, l) => s + l.art.min_price * l.qty, 0);
  const couponTotal = lines.every((l) => l.art.coupon_price != null) ? lines.reduce((s, l) => s + l.art.coupon_price * l.qty, 0) : null;
  const prev = await env.DB.prepare("SELECT COUNT(*) n FROM orders WHERE phone=? AND status='delivered'").bind(phone).first<any>();
  const couponOk = couponTotal != null && prev!.n > 0 && price >= couponTotal;
  const below = !b.is_exchange && minTotal > 0 && price < minTotal && !couponOk;
  if (below && !String(b.price_reason || "").trim()) return fail(400, `Prix sous le minimum (${minTotal} MAD) : écris une raison.`);

  const moves = brand.order_moves_stock === 1;
  if (moves) { const r = await reserve(env.DB, lines); if (!r.ok) return fail(400, r.error); }
  const stripped = lines.map(({ art, ...l }) => l);
  const rollback = async () => { if (moves) await release(env.DB, stripped); };
  // Création du colis chez Ozon.
  const oz = await ozonCall(brand, "add-parcel", {
    "parcel-receiver": b.customer_name, "parcel-phone": phone, "parcel-city": String(b.city_id), "parcel-address": b.address, "parcel-note": b.note || "",
    "parcel-price": String(price), "parcel-nature": lines.flatMap((l) => Array(l.qty).fill(l.code)).join("+"), "parcel-stock": "0",
    "parcel-open": b.open === false ? "2" : "1", "parcel-fragile": "0", "parcel-replace": b.is_exchange ? "1" : "0" }, env.ENCRYPTION_KEY);
  const tracking = deepFind(oz.json, ["tracking-number"]);
  if (!oz.ok || !tracking) { await rollback(); return fail(502, `Ozon a refusé : ${oz.message || "réponse inattendue"}`); }

  const today = todayMA();
  const ins = await env.DB.prepare(`INSERT INTO orders (brand_id,tracking_code,source,agent_id,order_date,customer_name,phone,city,city_id,address,note,items_json,is_exchange,open_parcel,cod_amount,price_reason,price_approved,stock_deducted,form_nonce,lead_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(brandId, String(tracking), b.lead_id ? "youcan_lead" : "order_form", agentId, today, b.customer_name, phone, b.city || null, String(b.city_id), b.address, b.note || null,
    JSON.stringify(stripped), b.is_exchange ? 1 : 0, b.open === false ? 0 : 1, price, below ? b.price_reason : null, below ? 0 : 1, moves ? 1 : 2, b.nonce, b.lead_id ?? null).run();
  const orderId = ins.meta.last_row_id;
  if (moves) {
    const bal = await Promise.all(stripped.map((l) => env.DB.prepare("SELECT quantity q FROM articles WHERE id=?").bind(l.article_id).first<any>()));
    await env.DB.batch(stripped.map((l, i) => movement(env.DB, { brand_id: brandId, article_id: l.article_id, type: "out_order", delta: -l.qty, balance: bal[i].q, order_id: orderId, note: `Parcel ${tracking} created`, by: u.id, date: today })));
  }
  if (b.lead_id) {
    await env.DB.prepare("UPDATE website_leads SET status='confirmed', order_id=? WHERE id=?").bind(orderId, b.lead_id).run();
    const lead = await env.DB.prepare("SELECT external_id FROM website_leads WHERE id=? AND brand_id=?").bind(b.lead_id, brandId).first<any>();
    if (lead?.external_id) {
      await env.DB.prepare("UPDATE orders SET youcan_order_id=? WHERE id=?").bind(lead.external_id, orderId).run();
      await enqueueYoucan(env.DB, brandId, lead.external_id, "confirmed", String(tracking));
    }
    await env.DB.prepare("INSERT INTO lead_activities (lead_id,user_id,action,from_status,to_status,note) VALUES (?,?,'confirm','', 'confirmed', ?)").bind(b.lead_id, u.id, `Colis ${tracking}`).run();
  }
  return { status: 200, ok: true, tracking, id: orderId, pending_approval: below };
}
app.post("/api/orders", async (c) => { const r: any = await createOrder(c.env, c.get("user"), await c.req.json()); return c.json(r, r.status); });

app.get("/api/orders", async (c) => {
  const u = c.get("user"), q = c.req.query();
  const where = ["o.deleted_at IS NULL"], args: any[] = [];
  if (u.role === "agent") { where.push("o.agent_id=?"); args.push(u.id); } else if (q.agent_id) { where.push("o.agent_id=?"); args.push(Number(q.agent_id)); }
  if (q.brand_id) { if (!brandOk(u, Number(q.brand_id))) return c.json({ error: "Non autorisé" }, 403); where.push("o.brand_id=?"); args.push(Number(q.brand_id)); }
  else if (!isOwner(u)) { where.push(`o.brand_id IN (${u.brands.map(() => "?").join(",") || "NULL"})`); args.push(...u.brands); }
  if (q.from) { where.push("o.order_date>=?"); args.push(q.from); } if (q.to) { where.push("o.order_date<=?"); args.push(q.to); }
  if (q.status) { where.push("o.status=?"); args.push(q.status); }
  if (q.q) { where.push("(o.tracking_code LIKE ? OR o.customer_name LIKE ? OR o.phone LIKE ? OR o.items_json LIKE ?)"); const l = `%${q.q}%`; args.push(l, l, l, l); }
  if (q.stuck) { where.push("o.status IN ('waiting_pickup','in_transit') AND julianday('now')-julianday(COALESCE(o.status_changed_at,o.created_at))>=?"); args.push(Number(q.stuck)); }
  const rows = (await c.env.DB.prepare(`SELECT o.*, u.name agent_name FROM orders o LEFT JOIN users u ON u.id=o.agent_id WHERE ${where.join(" AND ")} ORDER BY o.id DESC LIMIT 500`).bind(...args).all<any>()).results;
  // La commission n'apparaît qu'une fois livré ; jamais l'argent des autres agents.
  return c.json(rows.map((o) => ({ ...o, commission_amount: o.status === "delivered" ? o.commission_amount : null, team_lead_bonus: u.role === "agent" ? undefined : o.team_lead_bonus })));
});
async function ownOrder(c: any, id: number) {
  const u = c.get("user"); const o = await c.env.DB.prepare("SELECT * FROM orders WHERE id=? AND deleted_at IS NULL").bind(id).first<any>();
  if (!o || !brandOk(u, o.brand_id) || (u.role === "agent" && o.agent_id !== u.id)) return null; return o;
}
app.delete("/api/orders/:id", async (c) => { // seulement avant ramassage
  const o = await ownOrder(c, Number(c.req.param("id"))); if (!o) return c.json({ error: "Non autorisé" }, 403);
  if (o.status !== "waiting_pickup" || o.pickup_date) return c.json({ error: "Déjà ramassé : suppression impossible" }, 400);
  await c.env.DB.prepare("UPDATE orders SET deleted_at=datetime('now'), status='cancelled' WHERE id=?").bind(o.id).run();
  if (o.stock_deducted === 1) for (const l of JSON.parse(o.items_json) as Line[]) {
    await c.env.DB.prepare("UPDATE articles SET quantity=quantity+? WHERE id=?").bind(l.qty, l.article_id).run();
    const q = (await c.env.DB.prepare("SELECT quantity q FROM articles WHERE id=?").bind(l.article_id).first<any>()).q;
    await movement(c.env.DB, { brand_id: o.brand_id, article_id: l.article_id, type: "adjustment", delta: l.qty, balance: q, order_id: o.id, note: `Commande ${o.tracking_code} supprimée`, by: c.get("user").id, date: todayMA() }).run();
  }
  return c.json({ ok: true });
});
app.patch("/api/orders/:id", async (c) => { // l'API Ozon n'a pas d'édition => on enregistre + on file une réclamation
  const o = await ownOrder(c, Number(c.req.param("id"))); if (!o) return c.json({ error: "Non autorisé" }, 403);
  const b = await c.req.json();
  if (["delivered", "returned", "refused", "cancelled", "return_received"].includes(o.status)) { await c.env.DB.prepare("UPDATE orders SET note=? WHERE id=?").bind(b.note ?? o.note, o.id).run(); return c.json({ ok: true, claim: false }); }
  const f: any = {}; for (const k of ["customer_name", "phone", "city", "address", "note"]) if (b[k] !== undefined) f[k] = b[k];
  if (b.price !== undefined) f.cod_amount = Number(b.price);
  if (f.phone && !(f.phone = normalizePhone(f.phone) as string)) return c.json({ error: "Téléphone invalide" }, 400);
  const keys = Object.keys(f); if (!keys.length) return c.json({ ok: true });
  await c.env.DB.prepare(`UPDATE orders SET ${keys.map((k) => `${k}=?`).join(",")} WHERE id=?`).bind(...keys.map((k) => f[k]), o.id).run();
  await c.env.DB.prepare("INSERT INTO reclamations (order_id,kind,new_values) VALUES (?,?,?)").bind(o.id, keys.join("+"), JSON.stringify(f)).run();
  return c.json({ ok: true, claim: "queued" });
});
app.put("/api/orders/:id/items", async (c) => { // le client ne veut plus qu'une partie : retirer des pièces (jamais en ajouter ici)
  const u = c.get("user"); if (u.role === "agent") return c.json({ error: "Réservé à l'owner, l'admin et le bureau" }, 403);
  const o = await ownOrder(c, Number(c.req.param("id"))); if (!o) return c.json({ error: "Non autorisé" }, 403);
  if (["delivered", "returned", "refused", "cancelled", "return_received"].includes(o.status)) return c.json({ error: "Colis déjà terminé : modification impossible" }, 400);
  const b = await c.req.json(), old = JSON.parse(o.items_json || "[]") as Line[];
  const items = (Array.isArray(b.items) ? b.items : []) as { code: string; qty: number }[], next: Line[] = [], kept: number[] = [];
  if (items.length !== old.length) return c.json({ error: "Le colis a changé entre-temps, recharge la page" }, 409);
  for (let i = 0; i < old.length; i++) { // ligne par ligne, dans le même ordre que le colis
    const prev = old[i], qty = Math.floor(Number(items[i]?.qty));
    if (items[i]?.code !== prev.code) return c.json({ error: "Le colis a changé entre-temps, recharge la page" }, 409);
    if (!(qty >= 0) || qty > prev.qty) return c.json({ error: `Quantité invalide pour ${prev.code} (max ${prev.qty})` }, 400);
    kept.push(qty); if (qty > 0) next.push({ ...prev, qty });
  }
  if (!next.length) return c.json({ error: "Il faut garder au moins une pièce (sinon supprime ou annule le colis)" }, 400);
  const price = Number(b.price); if (!(price > 0) && !(o.is_exchange && price === 0)) return c.json({ error: "Prix obligatoire" }, 400);
  await c.env.DB.prepare("UPDATE orders SET items_json=?, cod_amount=? WHERE id=?").bind(JSON.stringify(next), price, o.id).run();
  if (o.stock_deducted === 1) for (const [i, l] of old.entries()) { // les pièces retirées reviennent en stock, avec leur ligne au journal
    const back = l.qty - kept[i]; if (back <= 0) continue;
    await c.env.DB.prepare("UPDATE articles SET quantity=quantity+? WHERE id=?").bind(back, l.article_id).run();
    const q = (await c.env.DB.prepare("SELECT quantity q FROM articles WHERE id=?").bind(l.article_id).first<any>()).q;
    await movement(c.env.DB, { brand_id: o.brand_id, article_id: l.article_id, type: "adjustment", delta: back, balance: q, order_id: o.id, note: `Commande ${o.tracking_code} : ${back} pièce(s) retirée(s)`, by: u.id, date: todayMA() }).run();
  }
  await c.env.DB.prepare("INSERT INTO reclamations (order_id,kind,new_values) VALUES (?,?,?)").bind(o.id, "items+price", JSON.stringify({ items: next.map((l) => `${l.code}x${l.qty}`).join("+"), cod_amount: price })).run();
  return c.json({ ok: true });
});
app.post("/api/orders/:id/return-received", async (c) => {
  const o = await ownOrder(c, Number(c.req.param("id"))); if (!o) return c.json({ error: "Non autorisé" }, 403);
  return c.json({ ok: await receiveReturn(c.env.DB, o.id, todayMA(), c.get("user").id) });
});

// ---------- Stock ----------
app.get("/api/stock", async (c) => {
  const u = c.get("user"), brandId = Number(c.req.query("brand_id")); if (!brandOk(u, brandId)) return c.json({ error: "Non autorisé" }, 403);
  const today = todayMA(), from = c.req.query("from") || today, to = c.req.query("to") || today;
  const brand = await c.env.DB.prepare("SELECT low_stock_days FROM brands WHERE id=?").bind(brandId).first<any>();
  const arts = (await c.env.DB.prepare(`SELECT a.*,
      (SELECT COALESCE(-SUM(quantity_delta),0) FROM stock_movements m WHERE m.article_id=a.id AND m.type='out_order' AND m.movement_date>? ) s14,
      (SELECT COALESCE(-SUM(quantity_delta),0) FROM stock_movements m WHERE m.article_id=a.id AND m.type='out_order' AND m.movement_date>? ) s7,
      (SELECT COALESCE(SUM(quantity_delta),0) FROM stock_movements m WHERE m.article_id=a.id AND quantity_delta>0 AND m.movement_date BETWEEN ? AND ?) in_range,
      (SELECT COALESCE(-SUM(quantity_delta),0) FROM stock_movements m WHERE m.article_id=a.id AND quantity_delta<0 AND m.movement_date BETWEEN ? AND ?) out_range
    FROM articles a WHERE a.brand_id=? AND a.archived_at IS NULL ORDER BY a.style, a.colour`).bind(addDays(today, -14), addDays(today, -7), from, to, from, to, brandId).all<any>()).results;
  const rows = arts.map((a) => ({ ...a, ...stockStatus({ quantity: a.quantity, salesLast14: a.s14, lowDays: brand.low_stock_days }), restock: restockSuggestion(a.s7, a.s14, a.quantity), unit_cost: isOwner(u) || u.role === "admin" ? a.unit_cost : undefined }));
  const log = (await c.env.DB.prepare("SELECT m.*, a.code FROM stock_movements m JOIN articles a ON a.id=m.article_id WHERE m.brand_id=? AND m.movement_date BETWEEN ? AND ? ORDER BY m.id DESC LIMIT 300").bind(brandId, from, to).all<any>()).results;
  return c.json({ articles: rows, log, pack_prices: await getPacks(c.env, brandId) });
});
app.post("/api/articles", async (c) => {
  const u = c.get("user"), b = await c.req.json(); if (!brandOk(u, b.brand_id)) return c.json({ error: "Non autorisé" }, 403);
  const old = await c.env.DB.prepare("SELECT id FROM articles WHERE brand_id=? AND code=?").bind(b.brand_id, b.code).first<any>();
  if (old) { await c.env.DB.prepare("UPDATE articles SET archived_at=NULL WHERE id=?").bind(old.id).run(); return c.json({ ok: true, restored: true }); }
  const r = await c.env.DB.prepare("INSERT INTO articles (brand_id,code,style,colour,quantity,unit_cost,selling_price,min_price) VALUES (?,?,?,?,?,?,?,?)").bind(b.brand_id, b.code, b.style ?? null, b.colour ?? null, Number(b.quantity) || 0, b.unit_cost ?? 0, b.selling_price ?? 0, b.min_price ?? 0).run();
  if (Number(b.quantity) > 0) await movement(c.env.DB, { brand_id: b.brand_id, article_id: r.meta.last_row_id, type: "in_restock", delta: Number(b.quantity), balance: Number(b.quantity), note: "Quantité de départ", by: u.id, date: todayMA() }).run();
  return c.json({ ok: true });
});
app.post("/api/articles/:id/stock", async (c) => { // + Ajouter / − Retirer / Fixer le total
  const u = c.get("user"), { mode, qty, note } = await c.req.json();
  const a = await c.env.DB.prepare("SELECT * FROM articles WHERE id=?").bind(Number(c.req.param("id"))).first<any>();
  if (!a || !brandOk(u, a.brand_id)) return c.json({ error: "Non autorisé" }, 403);
  const n = Math.floor(Number(qty)); if (!(n >= 0)) return c.json({ error: "Quantité invalide" }, 400);
  const delta = mode === "add" ? n : mode === "remove" ? -n : n - a.quantity;
  if (a.quantity + delta < 0) return c.json({ error: "Stock négatif impossible" }, 400);
  if (delta === 0) return c.json({ ok: true });
  const r = await c.env.DB.prepare("UPDATE articles SET quantity=quantity+?1 WHERE id=?2 AND quantity+?1>=0").bind(delta, a.id).run();
  if (!r.meta.changes) return c.json({ error: "Stock changé entre-temps, réessaie" }, 409);
  await movement(c.env.DB, { brand_id: a.brand_id, article_id: a.id, type: mode === "add" ? "in_restock" : "adjustment", delta, balance: a.quantity + delta, note: note || (mode === "add" ? "Restock received" : null) as any, by: u.id, date: todayMA() }).run();
  return c.json({ ok: true, quantity: a.quantity + delta });
});
app.put("/api/articles/:id", async (c) => { // Modifier : code, style, couleur, prix. La quantité passe par /stock (journal).
  const u = c.get("user"), b = await c.req.json();
  const a = await c.env.DB.prepare("SELECT * FROM articles WHERE id=?").bind(Number(c.req.param("id"))).first<any>();
  if (!a || !brandOk(u, a.brand_id)) return c.json({ error: "Non autorisé" }, 403);
  const code = String(b.code ?? a.code).trim();
  if (!code) return c.json({ error: "Le code est obligatoire" }, 400);
  if (code !== a.code) {
    const dup = await c.env.DB.prepare("SELECT archived_at FROM articles WHERE brand_id=? AND code=? AND id<>?").bind(a.brand_id, code, a.id).first<any>();
    if (dup) return c.json({ error: dup.archived_at ? `Le code ${code} appartient à un article supprimé` : `Le code ${code} existe déjà` }, 409);
  }
  const num = (v: any, old: number) => (v === undefined || v === "" || v === null || !Number.isFinite(Number(v)) || Number(v) < 0 ? old : Number(v));
  const canCost = isOwner(u) || u.role === "admin"; // le coût d'achat reste caché aux autres rôles
  await c.env.DB.prepare("UPDATE articles SET code=?, style=?, colour=?, selling_price=?, min_price=?, unit_cost=? WHERE id=?")
    .bind(code, String(b.style ?? a.style ?? "").trim() || null, String(b.colour ?? a.colour ?? "").trim() || null,
      num(b.selling_price, a.selling_price), num(b.min_price, a.min_price), canCost ? num(b.unit_cost, a.unit_cost) : a.unit_cost, a.id).run();
  return c.json({ ok: true });
});
app.delete("/api/articles/:id", async (c) => { // masqué, jamais effacé
  const a = await c.env.DB.prepare("SELECT brand_id FROM articles WHERE id=?").bind(Number(c.req.param("id"))).first<any>();
  if (!a || !brandOk(c.get("user"), a.brand_id)) return c.json({ error: "Non autorisé" }, 403);
  await c.env.DB.prepare("UPDATE articles SET archived_at=datetime('now') WHERE id=?").bind(Number(c.req.param("id"))).run(); return c.json({ ok: true });
});

// ---------- Leads YouCan ----------
/** Webhook order.created : on relit la commande complète par l'API (le webhook n'a pas le téléphone / l'adresse / les SKU). */
async function handleYoucanOrder(env: Env, brandId: number, body: any) {
  let p = body?.data ?? body;
  const id = String(p?.id ?? p?.order_id ?? "");
  const brand = await env.DB.prepare("SELECT id, youcan_access_enc, youcan_refresh_enc, youcan_expires_at FROM brands WHERE id=?").bind(brandId).first<any>();
  if (id && brand?.youcan_access_enc) {
    try { const token = await getToken(env, brand); if (token) p = { ...p, ...(await fetchOrder(token, id)) }; }
    catch (e) { await setSetting(env, "youcan_fetch_error", new Date().toISOString() + " " + String(e)); } // on garde au moins le contenu du webhook
  }
  await saveLead(env, brandId, p);
}

async function saveLead(env: Env, brandId: number, p: any) {
  const o = parseOrder(p), ext = o.id || o.ref; if (!ext) return;
  // Même commande YouCan reçue 2 fois (retries du webhook) => ignorée.
  if (await env.DB.prepare("SELECT 1 FROM website_leads WHERE brand_id=? AND external_id=?").bind(brandId, ext).first()) return;
  let needs = o.lines.length === 0 ? 1 : 0;
  const prods = [];
  for (const v of o.lines) {
    const art = v.sku ? await env.DB.prepare("SELECT code FROM articles WHERE brand_id=? AND code=? AND archived_at IS NULL").bind(brandId, v.sku).first<any>() : null;
    if (!art) needs = 1; // jamais deviner un produit par son nom
    prods.push({ code: art?.code ?? null, sku: v.sku || null, name: v.name || v.sku, qty: v.qty, price: v.price });
  }
  // Même téléphone avec un lead ouvert < 24h => regroupé.
  const dup = o.phone ? await env.DB.prepare("SELECT id FROM website_leads WHERE brand_id=? AND phone=? AND status IN ('new','attempt1','attempt2','attempt3','callback') AND created_at>datetime('now','-1 day')").bind(brandId, o.phone).first<any>() : null;
  if (dup) { await env.DB.prepare("INSERT INTO lead_activities (lead_id,action,note) VALUES (?,'merged',?)").bind(dup.id, `Commande YouCan ${o.ref || ext} regroupée`).run(); return; }
  await env.DB.prepare("INSERT OR IGNORE INTO website_leads (brand_id,external_id,customer_name,phone,city,address,products_json,price,needs_product,raw_json) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .bind(brandId, ext, o.name, o.phone, o.city, o.address, JSON.stringify(prods), o.total, needs, JSON.stringify(p).slice(0, 20000)).run();
}
app.get("/api/leads", async (c) => {
  const u = c.get("user"), brandId = Number(c.req.query("brand_id")); if (!brandOk(u, brandId)) return c.json({ error: "Non autorisé" }, 403);
  const own = u.role === "agent" ? " AND (l.agent_id=? OR l.agent_id IS NULL)" : "";
  const rows = (await c.env.DB.prepare(`SELECT l.*, o.status ozon_status, o.tracking_code, a.name agent_name FROM website_leads l LEFT JOIN orders o ON o.id=l.order_id LEFT JOIN users a ON a.id=l.agent_id WHERE l.brand_id=?${own} ORDER BY l.id DESC LIMIT 300`).bind(...(own ? [brandId, u.id] : [brandId])).all<any>()).results;
  return c.json(rows);
});
app.post("/api/leads/:id/action", async (c) => {
  const u = c.get("user"), id = Number(c.req.param("id")), b = await c.req.json();
  const l = await c.env.DB.prepare("SELECT * FROM website_leads WHERE id=?").bind(id).first<any>();
  if (!l || !brandOk(u, l.brand_id) || (u.role === "agent" && l.agent_id && l.agent_id !== u.id)) return c.json({ error: "Non autorisé" }, 403);
  let status = l.status, set: Record<string, any> = {};
  switch (b.action) {
    case "attempt": { const n = Math.min(3, l.attempts + 1); status = `attempt${n}`; set = { attempts: n }; break; }
    case "callback": if (!b.callback_at) return c.json({ error: "Date et heure requises" }, 400); status = "callback"; set = { callback_at: b.callback_at }; break;
    case "cancel": if (!String(b.note || "").trim()) return c.json({ error: "Motif obligatoire" }, 400); status = "cancelled"; break;
    case "unreachable": status = "unreachable"; break;
    case "reopen": status = "new"; break;
    case "claim": if (l.agent_id) return c.json({ error: "Déjà assigné" }, 400); set = { agent_id: u.id }; break;
    case "assign": if (!isStaff(u)) return c.json({ error: "Non autorisé" }, 403); set = { agent_id: Number(b.agent_id) }; break;
    case "edit": for (const k of ["customer_name", "phone", "city", "address", "price"]) if (b[k] !== undefined) set[k] = b[k]; break;
    default: return c.json({ error: "Action inconnue" }, 400);
  }
  const f = { ...(status !== l.status ? { status } : {}), ...set }; const ks = Object.keys(f);
  if (ks.length) await c.env.DB.prepare(`UPDATE website_leads SET ${ks.map((k) => `${k}=?`).join(",")} WHERE id=?`).bind(...ks.map((k) => f[k]), id).run();
  await c.env.DB.prepare("INSERT INTO lead_activities (lead_id,user_id,action,from_status,to_status,note) VALUES (?,?,?,?,?,?)").bind(id, u.id, b.action, l.status, status, b.note ?? null).run();
  if (status === "cancelled" && l.status !== "cancelled") await enqueueYoucan(c.env.DB, l.brand_id, l.external_id, "lead_cancelled");
  return c.json({ ok: true, status });
});

// ---------- Bon de livraison ----------
app.get("/api/delivery-notes", async (c) => {
  const brandId = Number(c.req.query("brand_id")); if (!brandOk(c.get("user"), brandId)) return c.json({ error: "Non autorisé" }, 403);
  const pending = (await c.env.DB.prepare("SELECT id,tracking_code,customer_name,city,items_json,cod_amount FROM orders WHERE brand_id=? AND status='waiting_pickup' AND delivery_note_ref IS NULL AND deleted_at IS NULL ORDER BY id").bind(brandId).all<any>()).results;
  const history = (await c.env.DB.prepare("SELECT * FROM delivery_notes WHERE brand_id=? ORDER BY created_at DESC LIMIT 50").bind(brandId).all<any>()).results;
  return c.json({ pending, history });
});
app.post("/api/delivery-notes", async (c) => {
  const u = c.get("user"), { brand_id, order_ids } = await c.req.json(); if (!brandOk(u, brand_id) || !order_ids?.length) return c.json({ error: "Rien à envoyer" }, 400);
  const brand = await c.env.DB.prepare("SELECT * FROM brands WHERE id=?").bind(brand_id).first<any>();
  const orders = (await c.env.DB.prepare(`SELECT * FROM orders WHERE brand_id=? AND id IN (${order_ids.map(() => "?").join(",")}) AND delivery_note_ref IS NULL`).bind(brand_id, ...order_ids).all<any>()).results;
  const codes = orders.map((o) => o.tracking_code);
  const a = await ozonCall(brand, "add-delivery-note", {}, c.env.ENCRYPTION_KEY); const ref = String(deepFind(a.json, ["ref"]) ?? "");
  if (!a.ok || !ref) return c.json({ error: `Ozon : ${a.message}` }, 502);
  const b = await ozonCall(brand, "add-parcel-to-delivery-note", { Ref: ref, "Codes[]": codes }, c.env.ENCRYPTION_KEY);
  if (!b.ok) return c.json({ error: `Ozon : ${b.message}` }, 502);
  const s = await ozonCall(brand, "save-delivery-note", { Ref: ref }, c.env.ENCRYPTION_KEY);
  if (!s.ok) return c.json({ error: `Ozon : ${s.message}` }, 502);
  await c.env.DB.prepare("INSERT INTO delivery_notes (ref,brand_id,tracking_codes,created_by) VALUES (?,?,?,?)").bind(ref, brand_id, JSON.stringify(codes), u.id).run();
  await c.env.DB.prepare(`UPDATE orders SET delivery_note_ref=? WHERE id IN (${orders.map(() => "?").join(",")})`).bind(ref, ...orders.map((o) => o.id)).run();
  // Si « New order moves the stock » est OFF : le stock sort ici (stock_deducted 2 -> 1).
  for (const o of orders.filter((o) => o.stock_deducted === 2)) {
    for (const l of JSON.parse(o.items_json) as Line[]) {
      const r = await c.env.DB.prepare("UPDATE articles SET quantity=MAX(0,quantity-?) WHERE id=?").bind(l.qty, l.article_id).run(); void r;
      const q = (await c.env.DB.prepare("SELECT quantity q FROM articles WHERE id=?").bind(l.article_id).first<any>()).q;
      await movement(c.env.DB, { brand_id, article_id: l.article_id, type: "out_order", delta: -l.qty, balance: q, order_id: o.id, note: `BL ${ref}`, by: u.id, date: todayMA() }).run();
    }
    await c.env.DB.prepare("UPDATE orders SET stock_deducted=1 WHERE id=?").bind(o.id).run();
  }
  const base = "https://client.ozoneexpress.ma";
  return c.json({ ok: true, ref, pdf: `${base}/pdf-delivery-note?dn-ref=${ref}`, tickets: `${base}/pdf-delivery-note-tickets?dn-ref=${ref}`, tickets4: `${base}/pdf-delivery-note-tickets-4-4?dn-ref=${ref}` });
});

// ---------- Rapport hebdo (semaines figées = immuables) ----------
app.get("/api/weekly", async (c) => {
  const u = c.get("user"), brandId = Number(c.req.query("brand_id")); if (!brandOk(u, brandId)) return c.json({ error: "Non autorisé" }, 403);
  const sunday = weekStartSunday(c.req.query("week_start") || todayMA()), r = weekRanges(sunday), brand = await c.env.DB.prepare("SELECT tl_bonus FROM brands WHERE id=?").bind(brandId).first<any>();
  const agents = (await c.env.DB.prepare("SELECT id,name,weekly_salary,role FROM users WHERE is_active=1 AND (role='agent' OR role='office') AND brand_ids LIKE ?").bind(`%${brandId}%`).all<any>()).results.filter((a) => u.role !== "agent" || a.id === u.id);
  const frozen = new Map((await c.env.DB.prepare("SELECT agent_id,data_json FROM weekly_reports WHERE week_start=? AND brand_id=?").bind(sunday, brandId).all<any>()).results.map((x) => [x.agent_id, JSON.parse(x.data_json)]));
  const rows = [];
  for (const a of agents) {
    let d = frozen.get(a.id);
    if (!d) {
      const q = (sql: string, ...x: any[]) => c.env.DB.prepare(sql).bind(brandId, a.id, ...x).first<any>();
      const confirmed = (await q("SELECT COUNT(*) n FROM orders WHERE brand_id=? AND agent_id=? AND deleted_at IS NULL AND order_date BETWEEN ? AND ?", ...r.confirmed)).n;
      const del = await q("SELECT COUNT(*) n, COALESCE(SUM(commission_amount),0) c, COALESCE(SUM(team_lead_bonus),0) b FROM orders WHERE brand_id=? AND agent_id=? AND status='delivered' AND delivery_date BETWEEN ? AND ?", ...r.delivered);
      const ret = (await q("SELECT COUNT(*) n FROM orders WHERE brand_id=? AND agent_id=? AND returned_at BETWEEN ? AND ?", ...r.delivered)).n;
      const otw = (await q(`SELECT COUNT(*) n FROM orders WHERE brand_id=? AND agent_id=? AND deleted_at IS NULL AND order_date BETWEEN ? AND ? AND NOT (status='delivered' AND delivery_date<=?) AND NOT (returned_at IS NOT NULL AND returned_at<=?)`, ...r.confirmed, r.delivered[1], r.delivered[1])).n;
      d = { confirmed, delivered: del.n, returned: ret, on_the_way: otw, rate: deliveryRate(del.n, confirmed), commission: del.c, team_bonus: del.b };
    }
    const row: any = { agent_id: a.id, agent: a.name, ...d, salary: a.role === "office" ? a.weekly_salary : 0 };
    row.total = row.commission + row.team_bonus + row.salary;
    if (isOwner(u)) { // Owner seulement : dépense pub × 1,2 (TVA) et CPA
      const ad = (await c.env.DB.prepare("SELECT COALESCE(SUM(ad_spend),0) s FROM daily_reports WHERE brand_id=? AND agent_id=? AND date BETWEEN ? AND ?").bind(brandId, a.id, ...r.confirmed).first<any>()).s * 1.2;
      row.ad_spend = ad; row.cpa = d.delivered ? ad / d.delivered : null; // Spec : « ad spend × 1.2 ÷ delivered » — le ×1.2 est déjà dans ad (pas appliqué 2 fois).
    }
    rows.push(row);
  }
  return c.json({ week_start: sunday, frozen: frozen.size > 0, rows });
});

// ---------- Finance : encaissé (automatique) − charges (saisies à la main) ----------
// La table est aussi créée ici : la page marche même si la migration 0004 n'a pas encore été appliquée.
const ensureExpenses = (env: Env) => env.DB.batch([
  env.DB.prepare("CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, brand_id INTEGER NOT NULL, category TEXT NOT NULL, amount REAL NOT NULL, usd REAL, rate REAL, article_ids TEXT, date TEXT NOT NULL, note TEXT, created_by INTEGER, created_at TEXT DEFAULT (datetime('now')))"),
  env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_expenses_brand_date ON expenses (brand_id, date)")]);
const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
async function expenseFields(env: Env, brandId: number, b: any) {
  const r2 = (n: number) => Math.round(n * 100) / 100, usd = b.currency === "USD" ? r2(Number(b.amount)) : null, rate = usd != null ? Number(b.rate) : null;
  if (rate != null && !(rate > 0 && rate < 1000)) return { error: "Taux du dollar invalide" };
  const amount = r2(usd != null ? usd * rate! : Number(b.amount));
  if (!isExpenseCategory(b.category)) return { error: "Type de charge invalide" };
  if (!Number.isFinite(amount) || amount <= 0) return { error: "Montant invalide" };
  if (!isDay(b.date)) return { error: "Date invalide" };
  const ids = [...new Set((Array.isArray(b.article_ids) ? b.article_ids : []).map(Number))] as number[];
  if (ids.length) {
    const own = new Set((await env.DB.prepare("SELECT id FROM articles WHERE brand_id=?").bind(brandId).all<any>()).results.map((x) => x.id));
    if (ids.some((x) => !own.has(x))) return { error: "Article inconnu" };
  }
  return { values: [b.category, amount, usd, rate, ids.length ? JSON.stringify(ids) : null, b.date, String(b.note ?? "").trim() || null] };
}
app.get("/api/finance", async (c) => {
  const brandId = Number(c.req.query("brand_id")), from = c.req.query("from"), to = c.req.query("to");
  if (!brandOk(c.get("user"), brandId)) return c.json({ error: "Non autorisé" }, 403);
  if (!isDay(from) || !isDay(to) || from > to) return c.json({ error: "Période invalide" }, 400);
  await ensureExpenses(c.env);
  const q = async (sql: string, ...x: any[]) => (await c.env.DB.prepare(sql).bind(brandId, ...x).all<any>()).results;
  const [sent, delivered, exp, arts] = await Promise.all([
    q("SELECT items_json FROM orders WHERE brand_id=? AND deleted_at IS NULL AND order_date BETWEEN ? AND ?", from, to),
    q("SELECT items_json, COALESCE(amount_paid,cod_amount,0) paid FROM orders WHERE brand_id=? AND status='delivered' AND deleted_at IS NULL AND delivery_date BETWEEN ? AND ?", from, to),
    q("SELECT id,category,amount,usd,rate,article_ids,date,note FROM expenses WHERE brand_id=? AND date BETWEEN ? AND ? ORDER BY date DESC, id DESC", from, to),
    q("SELECT id,code,style,colour,archived_at FROM articles WHERE brand_id=? ORDER BY code")]);
  const items = (o: any) => JSON.parse(o.items_json || "[]") as Line[];
  const expenses = exp.map((e) => ({ ...e, article_ids: e.article_ids ? (JSON.parse(e.article_ids) as number[]) : [] }));
  const by: Record<string, number> = {}; for (const e of expenses) by[e.category] = (by[e.category] || 0) + e.amount;
  const rows = articleProfits(arts.filter((a) => !a.archived_at).map((a) => a.id), sent.map(items), delivered.map((o) => ({ items: items(o), paid: o.paid })), expenses);
  const info = new Map(arts.map((a) => [a.id, a]));
  return c.json({ delivered: delivered.length, summary: financeSummary(delivered.reduce((s, o) => s + o.paid, 0), by), expenses,
    articles: arts.map((a) => ({ id: a.id, code: a.code, name: [a.style, a.colour].filter(Boolean).join(" "), archived: !!a.archived_at })),
    by_article: rows.map((r) => ({ ...r, code: r.id ? info.get(r.id)?.code ?? "?" : "Non réparti", name: [info.get(r.id)?.style, info.get(r.id)?.colour].filter(Boolean).join(" ") })) });
});
async function getBook(env: Env, brandId: number) {
  const arts = (await env.DB.prepare("SELECT id,code,style,colour,quantity,archived_at FROM articles WHERE brand_id=? ORDER BY code").bind(brandId).all<any>()).results;
  const r = await env.DB.prepare("SELECT value FROM app_settings WHERE key=?").bind(`arrivals:${brandId}`).first<any>();
  let raw: any = null; try { raw = JSON.parse(r?.value ?? "null"); } catch { /* valeur illisible : on repart de zéro */ }
  return { arts, book: cleanBook(raw, arts.map((a) => a.id), todayMA()) };
}
app.get("/api/finance/arrivals", async (c) => {
  const brandId = Number(c.req.query("brand_id")); if (!brandOk(c.get("user"), brandId)) return c.json({ error: "Non autorisé" }, 403);
  const { arts, book } = await getBook(c.env, brandId), after: Record<string, number> = {};
  const rows = (await c.env.DB.prepare("SELECT items_json FROM orders WHERE brand_id=? AND status='delivered' AND deleted_at IS NULL AND delivery_date>?").bind(brandId, book.date).all<any>()).results;
  for (const o of rows) for (const l of JSON.parse(o.items_json || "[]") as Line[]) after[l.article_id] = (after[l.article_id] || 0) + l.qty;
  const used = (id: number) => book.arrivals.some((a) => a.qty[id]);
  return c.json({ book, articles: arts.filter((a) => !a.archived_at || used(a.id)).map((a) => ({ id: a.id, code: a.code, name: [a.style, a.colour].filter(Boolean).join(" "), quantity: a.quantity, delivered_after: after[a.id] || 0 })) });
});
app.put("/api/finance/arrivals", async (c) => {
  const b = await c.req.json(), brandId = Number(b.brand_id); if (!brandId || !brandOk(c.get("user"), brandId)) return c.json({ error: "Non autorisé" }, 403);
  const { arts } = await getBook(c.env, brandId);
  await setSetting(c.env, `arrivals:${brandId}`, JSON.stringify(cleanBook(b.book, arts.map((a) => a.id), todayMA())));
  return c.json({ ok: true });
});
app.post("/api/finance/expenses", async (c) => {
  const u = c.get("user"), b = await c.req.json(), brandId = Number(b.brand_id); if (!brandId || !brandOk(u, brandId)) return c.json({ error: "Non autorisé" }, 403);
  const f = await expenseFields(c.env, brandId, b); if (!f.values) return c.json({ error: f.error }, 400);
  await ensureExpenses(c.env);
  await c.env.DB.prepare("INSERT INTO expenses (brand_id,category,amount,usd,rate,article_ids,date,note,created_by) VALUES (?,?,?,?,?,?,?,?,?)").bind(brandId, ...f.values, u.id).run();
  return c.json({ ok: true });
});
async function ownExpense(c: any) {
  await ensureExpenses(c.env);
  const e = await c.env.DB.prepare("SELECT id,brand_id FROM expenses WHERE id=?").bind(Number(c.req.param("id"))).first<any>();
  return e && brandOk(c.get("user"), e.brand_id) ? e : null;
}
app.put("/api/finance/expenses/:id", async (c) => {
  const e = await ownExpense(c); if (!e) return c.json({ error: "Charge introuvable" }, 404);
  const f = await expenseFields(c.env, e.brand_id, await c.req.json()); if (!f.values) return c.json({ error: f.error }, 400);
  await c.env.DB.prepare("UPDATE expenses SET category=?, amount=?, usd=?, rate=?, article_ids=?, date=?, note=? WHERE id=?").bind(...f.values, e.id).run();
  return c.json({ ok: true });
});
app.delete("/api/finance/expenses/:id", async (c) => {
  const e = await ownExpense(c); if (!e) return c.json({ error: "Charge introuvable" }, 404);
  await c.env.DB.prepare("DELETE FROM expenses WHERE id=?").bind(e.id).run(); return c.json({ ok: true });
});

// ---------- Paramètres ----------
app.get("/api/settings/:brandId", async (c) => {
  const id = Number(c.req.param("brandId"));
  if (!brandOk(c.get("user"), id)) return c.json({ error: "Non autorisé" }, 403);
  const b = await c.env.DB.prepare("SELECT id,name,color,ozon_customer_id,ozon_api_url,ozon_mode,default_delivery_fee,default_return_fee,low_stock_days,stuck_days,order_moves_stock,commission_pct,below_min_commission,tl_bonus,youcan_store_url,webhook_token, (ozon_api_key_enc IS NOT NULL) has_ozon_key, (youcan_token_enc IS NOT NULL) has_youcan_token, (youcan_access_enc IS NOT NULL) youcan_connected, youcan_connected_at, youcan_expires_at FROM brands WHERE id=?").bind(id).first<any>();
  if (!b) return c.json({ error: "Marque introuvable" }, 404);
  const q = await c.env.DB.prepare("SELECT SUM(done_at IS NULL AND attempts<5) pending, SUM(done_at IS NULL AND attempts>=5) failed FROM youcan_updates WHERE brand_id=?").bind(id).first<any>();
  const lastErr = await c.env.DB.prepare("SELECT youcan_order_id, kind, value, last_error FROM youcan_updates WHERE brand_id=? AND done_at IS NULL AND last_error IS NOT NULL ORDER BY id DESC LIMIT 1").bind(id).first<any>();
  const diag = Object.fromEntries((await c.env.DB.prepare("SELECT key, substr(value,1,400) value FROM app_settings WHERE key IN ('last_webhook','last_webhook_error','youcan_fetch_error','youcan_signature_mismatch')").all<any>()).results.map((r) => [r.key, r.value]));
  return c.json({ ...b, pack_prices: await getPacks(c.env, id), youcan_client_ready: !!(c.env.YOUCAN_CLIENT_ID && c.env.YOUCAN_CLIENT_SECRET), youcan_queue: { pending: q?.pending ?? 0, failed: q?.failed ?? 0, last_error: lastErr }, youcan_diag: diag }); // les clés ne sont JAMAIS renvoyées
});
app.put("/api/settings/:brandId", async (c) => {
  const b = await c.req.json(), id = Number(c.req.param("brandId")), set: Record<string, any> = {};
  if (!brandOk(c.get("user"), id)) return c.json({ error: "Non autorisé" }, 403);
  for (const k of ["name", "color", "ozon_customer_id", "ozon_api_url", "ozon_mode", "default_delivery_fee", "default_return_fee", "low_stock_days", "stuck_days", "order_moves_stock", "commission_pct", "below_min_commission", "tl_bonus", "youcan_store_url"]) if (b[k] !== undefined) set[k] = b[k];
  if (b.ozon_api_key) set.ozon_api_key_enc = await encrypt(b.ozon_api_key, c.env.ENCRYPTION_KEY);
  if (b.youcan_token) set.youcan_token_enc = await encrypt(b.youcan_token, c.env.ENCRYPTION_KEY);
  if (b.regenerate_webhook) set.webhook_token = randomToken();
  if (b.pack_prices !== undefined) await setSetting(c.env, `pack_prices:${id}`, JSON.stringify(cleanPacks(b.pack_prices)));
  const ks = Object.keys(set); if (ks.length) await c.env.DB.prepare(`UPDATE brands SET ${ks.map((k) => `${k}=?`).join(",")} WHERE id=?`).bind(...ks.map((k) => set[k]), id).run();
  return c.json({ ok: true });
});
// ---------- Comptes : mot de passe perso + gestion des utilisateurs (owner) ----------
const MIN_PW = 6;
app.post("/api/me/password", async (c) => {
  const u = c.get("user"), b = await c.req.json();
  const row = await c.env.DB.prepare("SELECT password_hash FROM users WHERE id=?").bind(u.id).first<any>();
  if (!row || !(await verifyPassword(String(b.current ?? ""), row.password_hash))) return c.json({ error: "Mot de passe actuel incorrect" }, 400);
  if (String(b.next ?? "").length < MIN_PW) return c.json({ error: `Le nouveau mot de passe doit faire au moins ${MIN_PW} caractères` }, 400);
  await c.env.DB.prepare("UPDATE users SET password_hash=? WHERE id=?").bind(await hashPassword(String(b.next)), u.id).run();
  await c.env.DB.prepare("DELETE FROM sessions WHERE user_id=? AND token<>?").bind(u.id, getCookie(c, "sid") ?? "").run(); // déconnecte les autres appareils
  return c.json({ ok: true });
});
app.get("/api/users", needOwner, async (c) => {
  const rows = (await c.env.DB.prepare("SELECT id,name,phone,role,brand_ids,is_active,pages,weekly_salary FROM users ORDER BY role='owner' DESC, is_active DESC, name").all<any>()).results;
  return c.json(rows.map((r) => ({ ...r, brand_ids: JSON.parse(r.brand_ids || "[]"), custom_pages: r.pages != null, pages: allowedSections(r.role, r.pages) })));
});
async function userFields(c: any, b: any, creating: boolean) {
  const out: Record<string, any> = {};
  if (b.name !== undefined) { const n = String(b.name).trim(); if (!n) throw new Error("Le nom est obligatoire"); out.name = n; }
  if (b.phone !== undefined) { const p = normalizePhone(String(b.phone)); if (!p) throw new Error("Téléphone invalide (ex : 0612345678)"); out.phone = p; }
  if (b.role !== undefined) { if (!(ROLES as readonly string[]).includes(b.role)) throw new Error("Rôle invalide"); out.role = b.role; }
  if (b.pages !== undefined) { const p = cleanSections(b.pages); out.pages = p ? JSON.stringify(p) : null; }
  if (b.brand_ids !== undefined) out.brand_ids = JSON.stringify((Array.isArray(b.brand_ids) ? b.brand_ids : []).map(Number).filter(Boolean));
  if (b.weekly_salary !== undefined) out.weekly_salary = Number(b.weekly_salary) || 0;
  if (b.is_active !== undefined) out.is_active = b.is_active ? 1 : 0;
  if (b.password) { if (String(b.password).length < MIN_PW) throw new Error(`Mot de passe : au moins ${MIN_PW} caractères`); out.password_hash = await hashPassword(String(b.password)); }
  else if (creating) throw new Error("Mot de passe obligatoire");
  if (out.phone) { const dup = await c.env.DB.prepare("SELECT id FROM users WHERE phone=? AND id<>?").bind(out.phone, Number(c.req.param("id") || 0)).first(); if (dup) throw new Error("Ce téléphone est déjà utilisé par un autre compte"); }
  return out;
}
app.post("/api/users", needOwner, async (c) => {
  const b = await c.req.json();
  try {
    const f = await userFields(c, { role: "agent", ...b }, true);
    if (!f.name || !f.phone) throw new Error("Nom et téléphone obligatoires");
    if (!f.brand_ids) f.brand_ids = JSON.stringify((await c.env.DB.prepare("SELECT id FROM brands").all<any>()).results.map((r) => r.id));
    const ks = Object.keys(f);
    await c.env.DB.prepare(`INSERT INTO users (${ks.join(",")}) VALUES (${ks.map(() => "?").join(",")})`).bind(...ks.map((k) => f[k])).run();
    return c.json({ ok: true });
  } catch (e: any) { return c.json({ error: e.message }, 400); }
});
app.put("/api/users/:id", needOwner, async (c) => {
  const id = Number(c.req.param("id")), me = c.get("user"), b = await c.req.json();
  const target = await c.env.DB.prepare("SELECT id, role FROM users WHERE id=?").bind(id).first<any>();
  if (!target) return c.json({ error: "Utilisateur introuvable" }, 404);
  if (target.role === "owner") { // un owner ne peut modifier ici que son propre nom/téléphone (son mot de passe : « Mon compte »)
    if (target.id !== me.id) return c.json({ error: "On ne modifie pas un autre owner" }, 403);
    b.role = b.pages = b.is_active = b.brand_ids = b.password = undefined;
  }
  try {
    const f = await userFields(c, b, false), ks = Object.keys(f);
    if (ks.length) await c.env.DB.prepare(`UPDATE users SET ${ks.map((k) => `${k}=?`).join(",")} WHERE id=?`).bind(...ks.map((k) => f[k]), id).run();
    if (f.password_hash || f.is_active === 0) await c.env.DB.prepare("DELETE FROM sessions WHERE user_id=?").bind(id).run(); // force la reconnexion
    return c.json({ ok: true });
  } catch (e: any) { return c.json({ error: e.message }, 400); }
});
app.post("/api/daily-report", needStaff, async (c) => {
  const b = await c.req.json(); if (!brandOk(c.get("user"), b.brand_id)) return c.json({ error: "Non autorisé" }, 403);
  await c.env.DB.prepare("INSERT INTO daily_reports (brand_id,agent_id,date,ad_spend,notes) VALUES (?,?,?,?,?) ON CONFLICT(brand_id,agent_id,date) DO UPDATE SET ad_spend=excluded.ad_spend, notes=excluded.notes").bind(b.brand_id, b.agent_id, b.date, b.ad_spend, b.notes ?? null).run();
  return c.json({ ok: true });
});

// ---------- Connexion YouCan : abonne le webhook des nouvelles commandes ----------
app.get("/api/youcan/connect", async (c) => {
  const env = c.env, brandId = Number(c.req.query("brand_id") || 1), state = `${brandId}.${randomToken()}`;
  if (!brandOk(c.get("user"), brandId)) return c.text("Non autorisé pour cette marque.", 403);
  if (!env.YOUCAN_CLIENT_ID || !env.YOUCAN_CLIENT_SECRET) return c.text("YOUCAN_CLIENT_ID / YOUCAN_CLIENT_SECRET manquants : ajoute-les avec « wrangler secret put » (voir README).", 500);
  setCookie(c, "yc_state", state, { httpOnly: true, secure: true, sameSite: "Lax", path: "/", maxAge: 600 });
  const q = new URLSearchParams({ client_id: env.YOUCAN_CLIENT_ID, redirect_uri: `${new URL(c.req.url).origin}/api/youcan/callback`, response_type: "code", state });
  for (const s of ["read-orders", "edit-orders", "edit-rest-hooks"]) q.append("scope[]", s);
  return c.redirect(`https://seller-area.youcan.shop/admin/oauth/authorize?${q}`);
});
app.get("/api/youcan/callback", async (c) => {
  const env = c.env, origin = new URL(c.req.url).origin, { code, state } = c.req.query();
  if (!code || !state || state !== getCookie(c, "yc_state")) return c.text("Connexion refusée ou expirée, recommence.", 400);
  const brandId = Number(state.split(".")[0]);
  const brand = await c.env.DB.prepare("SELECT webhook_token FROM brands WHERE id=?").bind(brandId).first<any>();
  if (!brand) return c.text("Marque introuvable", 404);
  const t = await fetch("https://api.youcan.shop/oauth/token", { method: "POST", headers: { Accept: "application/json" },
    body: new URLSearchParams({ grant_type: "authorization_code", client_id: env.YOUCAN_CLIENT_ID!, client_secret: env.YOUCAN_CLIENT_SECRET!, redirect_uri: `${origin}/api/youcan/callback`, code }) });
  const tok: any = await t.json().catch(() => ({}));
  if (!tok.access_token) return c.text(`YouCan a refusé le token (${t.status})`, 502);
  await saveTokens(c.env, brandId, tok); // gardé (chiffré) pour relire les commandes et renvoyer les statuts
  const s = await fetch("https://api.youcan.shop/resthooks/subscribe", { method: "POST",
    headers: { Authorization: `Bearer ${tok.access_token}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ event: "order.created", target_url: `${origin}/api/leads/webhook?token=${encodeURIComponent(brand.webhook_token)}` }) });
  if (!s.ok) return c.text(`Token YouCan enregistré, mais l'abonnement au webhook a été refusé (${s.status}) : ${(await s.text()).slice(0, 300)}`, 502);
  return c.redirect("/?youcan=connected#settings");
});

export default {
  fetch: app.fetch,
  async scheduled(ev: ScheduledController, env: Env, ctx: ExecutionContext) {
    // Doivent être identiques à wrangler.jsonc. Cloudflare : 1 = dimanche … 7 = samedi, d'où « SUN ».
    if (ev.cron === "59 22 * * SUN") ctx.waitUntil(freezeWeek(env));
    else if (ev.cron === "5-59/10 * * * *") ctx.waitUntil(processYoucanQueue(env));
    else ctx.waitUntil(syncOzon(env));
  },
};
