// Intégration YouCan : tokens OAuth (chiffrés, rafraîchis), lecture d'une commande, renvoi des statuts.
// Doc : https://docs.youcan.shop/store-admin (orders/get, orders/update_status, orders/fulfill, resthooks).
import { encrypt, decrypt } from "./crypto.ts";
import { deepFind } from "./ozon.ts";
import { normalizePhone } from "./rules.ts";

const API = "https://api.youcan.shop";

// ---------- Tokens ----------
export async function saveTokens(env: Env, brandId: number, tok: { access_token: string; refresh_token?: string; expires_in?: number }) {
  const exp = new Date(Date.now() + (Number(tok.expires_in) || 15 * 86400) * 1000).toISOString();
  await env.DB.prepare("UPDATE brands SET youcan_access_enc=?, youcan_refresh_enc=COALESCE(?,youcan_refresh_enc), youcan_expires_at=?, youcan_connected_at=COALESCE(youcan_connected_at,datetime('now')) WHERE id=?")
    .bind(await encrypt(tok.access_token, env.ENCRYPTION_KEY), tok.refresh_token ? await encrypt(tok.refresh_token, env.ENCRYPTION_KEY) : null, exp, brandId).run();
}

/** Token valide pour la marque (rafraîchi s'il expire dans moins de 2 jours). null si YouCan n'est pas connecté. */
export async function getToken(env: Env, brand: any): Promise<string | null> {
  if (!brand?.youcan_access_enc) return null;
  const access = await decrypt(brand.youcan_access_enc, env.ENCRYPTION_KEY);
  const exp = brand.youcan_expires_at ? Date.parse(brand.youcan_expires_at) : 0;
  if (exp - Date.now() > 2 * 864e5 || !brand.youcan_refresh_enc || !env.YOUCAN_CLIENT_ID) return access;
  const r = await fetch(`${API}/oauth/token`, { method: "POST", headers: { Accept: "application/json" }, body: new URLSearchParams({
    grant_type: "refresh_token", client_id: env.YOUCAN_CLIENT_ID, client_secret: env.YOUCAN_CLIENT_SECRET || "",
    refresh_token: await decrypt(brand.youcan_refresh_enc, env.ENCRYPTION_KEY) }) });
  const j: any = await r.json().catch(() => ({}));
  if (j.access_token) { await saveTokens(env, brand.id, j); return j.access_token; }
  if (exp > Date.now()) return access; // le refresh a échoué mais l'ancien token marche encore
  throw new Error(`YouCan : token expiré et refresh refusé (${r.status}). Reconnecte YouCan dans Paramètres.`);
}

export async function yc(token: string, method: string, path: string, body?: any) {
  const r = await fetch(`${API}${path}`, { method, headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let json: any; try { json = JSON.parse(text); } catch { json = { raw: text }; }
  return { ok: r.ok, status: r.status, json, text };
}

/** Commande complète (le webhook n'envoie qu'une partie des champs). */
export async function fetchOrder(token: string, id: string) {
  const r = await yc(token, "GET", `/orders/${encodeURIComponent(id)}?include=customer,variants,shipping,payment`);
  if (!r.ok) throw new Error(`YouCan GET /orders/${id} : ${r.status} ${r.text.slice(0, 200)}`);
  return r.json?.data?.id ? r.json.data : r.json;
}

// ---------- Signature des webhooks (HMAC-SHA256 du corps brut, clé = client secret) ----------
export async function signatureOk(raw: string, signature: string, secret: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  const s = signature.trim().toLowerCase();
  if (s.length !== hex.length) return false;
  let d = 0; for (let i = 0; i < s.length; i++) d |= s.charCodeAt(i) ^ hex.charCodeAt(i);
  return d === 0;
}

// ---------- Lecture tolérante d'une commande YouCan ----------
const obj = (x: any) => (Array.isArray(x) ? x[0] ?? {} : x && typeof x === "object" ? x : {});
const str = (...xs: any[]) => { for (const x of xs) if (x != null && String(x).trim()) return String(x).trim(); return ""; };

export function parseOrder(p: any) {
  const cust = obj(p.customer);
  const ship = obj(p.shipping?.address ?? p.shipping_address ?? p.shipping);
  const pay = obj(p.payment?.address ?? p.billing_address);
  const name = str([ship.first_name, ship.last_name].filter(Boolean).join(" "), ship.full_name, [cust.first_name, cust.last_name].filter(Boolean).join(" "), cust.full_name, cust.name, p.customer_name, [p.first_name, p.last_name].filter(Boolean).join(" "));
  const phoneRaw = str(ship.phone, pay.phone, cust.phone, p.phone, deepFind(p, ["phone", "phone-number", "telephone"]));
  const city = str(ship.city, pay.city, cust.city, p.city, deepFind(p, ["city", "ville"]));
  const address = str([ship.first_line, ship.second_line].filter(Boolean).join(", "), ship.address, ship.address1, [pay.first_line, pay.second_line].filter(Boolean).join(", "), cust.address, cust.location, p.address, deepFind(p, ["first-line", "address"]), ship.region, cust.region);
  const vars: any[] = Array.isArray(p.variants) ? p.variants : Array.isArray(p.items) ? p.items : Array.isArray(p.products) ? p.products : [];
  const lines = vars.map((v) => {
    const values = Array.isArray(v.variant?.values) ? v.variant.values.filter((x: any) => typeof x === "string") : [];
    return {
      sku: str(v.variant?.sku, v.sku, v.product?.sku),
      name: [str(v.variant?.product?.name, v.product?.name, v.name, v.title), ...values].filter(Boolean).join(" / "),
      qty: Number(v.quantity ?? 1) || 1,
      price: Number(v.price ?? v.variant?.price ?? 0) || 0,
    };
  });
  return { id: str(p.id, p.order_id), ref: str(p.ref), name, phone: normalizePhone(phoneRaw) ?? phoneRaw, city, address, total: Number(p.total ?? p.amount ?? 0) || 0, lines };
}

// ---------- Renvoi des statuts vers YouCan (file d'attente, traitée par le cron) ----------
// Modifie ce tableau pour changer ce que YouCan affiche à chaque étape.
type Upd = { kind: "shipping" | "status" | "payment" | "fulfill"; value: string };
export const YOUCAN_STATUS_MAP: Record<string, Upd[]> = {
  confirmed: [{ kind: "shipping", value: "processing" }],                           // colis créé chez Ozon
  in_transit: [{ kind: "shipping", value: "shipped" }],                             // ramassé / en route
  delivered: [{ kind: "fulfill", value: "fulfilled" }, { kind: "payment", value: "paid" }], // livré + COD encaissé
  returned: [{ kind: "shipping", value: "canceled" }],
  refused: [{ kind: "shipping", value: "canceled" }],
  cancelled: [{ kind: "shipping", value: "canceled" }],
  lead_cancelled: [{ kind: "status", value: "canceled-by-seller" }],                // le client a annulé au téléphone
};

export async function enqueueYoucan(db: D1Database, brandId: number, youcanOrderId: string | null | undefined, step: string, tracking?: string | null) {
  if (!youcanOrderId) return;
  for (const u of YOUCAN_STATUS_MAP[step] ?? [])
    await db.prepare("INSERT OR IGNORE INTO youcan_updates (brand_id,youcan_order_id,kind,value,tracking) VALUES (?,?,?,?,?)").bind(brandId, youcanOrderId, u.kind, u.value, tracking ?? null).run();
}

/** Envoie au plus `limit` mises à jour en attente. 5 essais max par mise à jour. */
export async function processYoucanQueue(env: Env, limit = 12) {
  const { results } = await env.DB.prepare("SELECT q.*, b.youcan_access_enc, b.youcan_refresh_enc, b.youcan_expires_at FROM youcan_updates q JOIN brands b ON b.id=q.brand_id WHERE q.done_at IS NULL AND q.attempts<5 ORDER BY q.id LIMIT ?").bind(limit).all<any>();
  const tokens = new Map<number, string | null>();
  for (const q of results) {
    try {
      if (!tokens.has(q.brand_id)) tokens.set(q.brand_id, await getToken(env, { id: q.brand_id, youcan_access_enc: q.youcan_access_enc, youcan_refresh_enc: q.youcan_refresh_enc, youcan_expires_at: q.youcan_expires_at }));
      const token = tokens.get(q.brand_id);
      if (!token) throw new Error("YouCan non connecté");
      const id = encodeURIComponent(q.youcan_order_id);
      const r = q.kind === "fulfill"
        ? await yc(token, "PUT", `/orders/${id}/fulfill`, { tracking_number: q.tracking || undefined, seller_note: q.tracking ? `OzoneExpress ${q.tracking}` : undefined })
        : await yc(token, "PUT", q.kind === "status" ? `/orders/${id}/status` : `/orders/${id}/status/${q.kind}`, { status: q.value });
      const already = r.status === 422 && /ALREADY/i.test(r.text);
      if (!r.ok && !already) throw new Error(`${r.status} ${r.text.slice(0, 200)}`);
      await env.DB.prepare("UPDATE youcan_updates SET done_at=datetime('now'), attempts=attempts+1, last_error=NULL WHERE id=?").bind(q.id).run();
    } catch (e) {
      await env.DB.prepare("UPDATE youcan_updates SET attempts=attempts+1, last_error=? WHERE id=?").bind(String(e).slice(0, 500), q.id).run();
    }
  }
}
