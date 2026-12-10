import { mapOzonStatus, isReturnLike, commissionFor, todayMA, weekStartSunday, weekRanges, deliveryRate } from "./rules.ts";
import { ozonCall, deepFind } from "./ozon.ts";
import { receiveReturn } from "./stock.ts";
import { enqueueYoucan } from "./youcan.ts";

const dayOf = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : undefined);

/** Sync Ozon (toutes les 10 min). Max 40 colis/passage (limite de sous-requêtes Workers), les plus anciennement vérifiés d'abord. */
export async function syncOzon(env: Env) {
  const today = todayMA();
  const { results } = await env.DB.prepare(
    `SELECT o.*, b.ozon_customer_id, b.ozon_api_key_enc, b.ozon_api_url, b.commission_pct, b.below_min_commission, b.tl_bonus
     FROM orders o JOIN brands b ON b.id=o.brand_id
     WHERE o.tracking_code IS NOT NULL AND o.deleted_at IS NULL AND b.ozon_api_key_enc IS NOT NULL
       AND o.status NOT IN ('delivered','return_received')
     ORDER BY COALESCE(o.last_sync_at,'') ASC LIMIT 40`).all<any>();
  for (const o of results) {
    const r = await ozonCall(o, "tracking", { "tracking-number": o.tracking_code }, env.ENCRYPTION_KEY);
    await env.DB.prepare("UPDATE orders SET last_sync_at=? WHERE id=?").bind(new Date().toISOString(), o.id).run();
    if (!r.ok) continue;
    const raw = String(deepFind(r.json, ["statut", "status", "last-status"]) ?? "");
    if (!raw) continue;
    const history: any[] = [].concat(deepFind(r.json, ["history", "historique"]) ?? []) as any[];
    const st = mapOzonStatus(raw);
    if (st === o.status && raw === o.ozon_status_raw) continue; // ne rien changer si rien n'a changé
    // Dates : livraison = jour du « Livré » dans l'historique ; retour = 1er statut retour/refus/annulation, jamais déplacé.
    const find = (pred: (s: string) => boolean) => history.map((h) => ({ s: String(h?.STATUT ?? h?.status ?? h?.statut ?? ""), d: dayOf(String(h?.DATE ?? h?.date ?? h?.created_at ?? "")) })).find((h) => pred(mapOzonStatus(h.s)) && h.d);
    const delivered = st === "delivered" ? (find((s) => s === "delivered")?.d ?? today) : undefined;
    const ret = isReturnLike(st) && !o.returned_at ? (find(isReturnLike)?.d ?? today) : undefined;
    await env.DB.prepare("UPDATE orders SET status=?, ozon_status_raw=?, status_changed_at=?, ozon_history_json=?, delivery_date=COALESCE(?,delivery_date), returned_at=COALESCE(returned_at,?) WHERE id=?")
      .bind(st === "return_received" ? o.status : st, raw, new Date().toISOString(), JSON.stringify(history), delivered ?? null, ret ?? null, o.id).run();
    if (st !== o.status && o.youcan_order_id) await enqueueYoucan(env.DB, o.brand_id, o.youcan_order_id, st === "return_received" ? "returned" : st, o.tracking_code);
    if (st === "delivered") await onDelivered(env, o);
    if (st === "return_received") await receiveReturn(env.DB, o.id, today);
  }
  await env.DB.prepare("INSERT INTO app_settings (key,value) VALUES ('last_ozon_sync',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(new Date().toISOString()).run();
}

async function onDelivered(env: Env, o: any) {
  // Prix réellement encaissé (parcel-info) ; sinon le prix saisi.
  const info = await ozonCall(o, "parcel-info", { "tracking-number": o.tracking_code }, env.ENCRYPTION_KEY);
  const collected = Number(deepFind(info.json, ["crbt", "price", "parcel-price"]));
  const paid = Number.isFinite(collected) && collected > 0 ? collected : o.cod_amount;
  let commission = 0, bonus = 0;
  if (o.agent_id && ["order_form", "youcan_lead"].includes(o.source)) {
    const first = JSON.parse(o.items_json)[0];
    const art = first ? await env.DB.prepare("SELECT commission_override FROM articles WHERE id=?").bind(first.article_id).first<any>() : null;
    commission = commissionFor({ amountPaid: paid, isExchange: !!o.is_exchange, pct: o.commission_pct, override: art?.commission_override, belowMinNotApproved: !o.price_approved, belowMinRate: o.below_min_commission });
    const lead = await env.DB.prepare("SELECT team_lead_id FROM users WHERE id=?").bind(o.agent_id).first<any>();
    if (lead?.team_lead_id && !o.is_exchange) bonus = o.tl_bonus || 0;
  }
  await env.DB.prepare("UPDATE orders SET amount_paid=?, commission_amount=?, team_lead_bonus=? WHERE id=?").bind(paid, commission, bonus, o.id).run();
}

/** Dimanche 23:59 : fige la semaine, une ligne par agent et marque. */
export async function freezeWeek(env: Env, sunday = weekStartSunday(todayMA())) {
  const r = weekRanges(sunday);
  const { results: pairs } = await env.DB.prepare("SELECT DISTINCT brand_id, agent_id FROM orders WHERE agent_id IS NOT NULL AND order_date BETWEEN ? AND ?").bind(...r.confirmed).all<any>();
  for (const p of pairs) {
    const q = (sql: string, ...a: any[]) => env.DB.prepare(sql).bind(p.brand_id, p.agent_id, ...a).first<any>();
    const confirmed = (await q("SELECT COUNT(*) n FROM orders WHERE brand_id=? AND agent_id=? AND deleted_at IS NULL AND order_date BETWEEN ? AND ?", ...r.confirmed)).n;
    const del = await q("SELECT COUNT(*) n, COALESCE(SUM(commission_amount),0) c, COALESCE(SUM(team_lead_bonus),0) b FROM orders WHERE brand_id=? AND agent_id=? AND status='delivered' AND delivery_date BETWEEN ? AND ?", ...r.delivered);
    const ret = (await q("SELECT COUNT(*) n FROM orders WHERE brand_id=? AND agent_id=? AND returned_at BETWEEN ? AND ?", ...r.delivered)).n;
    const otw = (await q(`SELECT COUNT(*) n FROM orders WHERE brand_id=? AND agent_id=? AND deleted_at IS NULL AND order_date BETWEEN ? AND ?
      AND NOT (status='delivered' AND delivery_date <= ?) AND NOT (returned_at IS NOT NULL AND returned_at <= ?)`, ...r.confirmed, r.delivered[1], r.delivered[1])).n;
    const data = { confirmed, delivered: del.n, returned: ret, on_the_way: otw, rate: deliveryRate(del.n, confirmed), commission: del.c, team_bonus: del.b };
    await env.DB.prepare("INSERT OR IGNORE INTO weekly_reports (week_start,agent_id,brand_id,data_json) VALUES (?,?,?,?)").bind(sunday, p.agent_id, p.brand_id, JSON.stringify(data)).run();
  }
}
