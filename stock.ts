// Règle STOCK (§4) : réserver d'abord (UPDATE atomique), créer le colis ensuite, rendre les pièces si Ozon refuse.
export interface Line { article_id: number; code: string; qty: number }

export async function reserve(db: D1Database, lines: Line[]): Promise<{ ok: true; balances: Record<number, number> } | { ok: false; error: string }> {
  const done: Line[] = [];
  for (const l of lines) {
    const r = await db.prepare("UPDATE articles SET quantity = quantity - ?1 WHERE id = ?2 AND quantity >= ?1 AND archived_at IS NULL").bind(l.qty, l.article_id).run();
    if (!r.meta.changes) { await release(db, done); return { ok: false, error: `Stock insuffisant pour ${l.code}` }; }
    done.push(l);
  }
  const balances: Record<number, number> = {};
  for (const l of lines) balances[l.article_id] = (await db.prepare("SELECT quantity q FROM articles WHERE id=?").bind(l.article_id).first<{ q: number }>())!.q;
  return { ok: true, balances };
}
export async function release(db: D1Database, lines: Line[]) {
  for (const l of lines) await db.prepare("UPDATE articles SET quantity = quantity + ? WHERE id = ?").bind(l.qty, l.article_id).run();
}
/** Une ligne de mouvement par changement de stock — jamais de changement sans mouvement. */
export function movement(db: D1Database, m: { brand_id: number; article_id: number; type: string; delta: number; balance: number; order_id?: number | null; note?: string; by?: number | null; date: string }) {
  return db.prepare("INSERT INTO stock_movements (brand_id,article_id,type,quantity_delta,balance_after,order_id,note,created_by,movement_date) VALUES (?,?,?,?,?,?,?,?,?)")
    .bind(m.brand_id, m.article_id, m.type, m.delta, m.balance, m.order_id ?? null, m.note ?? null, m.by ?? null, m.date);
}
/** Retour reçu en entrepôt : une seule fois (garde SQL), seulement si le colis était sorti. */
export async function receiveReturn(db: D1Database, orderId: number, today: string, by?: number) {
  const o = await db.prepare("SELECT * FROM orders WHERE id=?").bind(orderId).first<any>();
  if (!o) return false;
  const g = await db.prepare("UPDATE orders SET return_received_at=?, status='return_received' WHERE id=? AND return_received_at IS NULL").bind(today, orderId).run();
  if (!g.meta.changes) return false; // déjà reçu : jamais deux fois
  if (o.stock_deducted !== 1) return true;
  for (const it of JSON.parse(o.items_json) as Line[]) {
    await db.prepare("UPDATE articles SET quantity = quantity + ? WHERE id=?").bind(it.qty, it.article_id).run();
    const q = (await db.prepare("SELECT quantity q FROM articles WHERE id=?").bind(it.article_id).first<{ q: number }>())!.q;
    await movement(db, { brand_id: o.brand_id, article_id: it.article_id, type: "in_return", delta: it.qty, balance: q, order_id: orderId, note: `Retour ${o.tracking_code}`, by, date: today }).run();
  }
  return true;
}
