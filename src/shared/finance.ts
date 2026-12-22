// Calcul du bénéfice (page Finance). Partagé par le serveur et l'interface, sans I/O.
export const ADS_TVA = 0.2; // TVA ajoutée aux dépenses pub, saisies hors taxe
export const EXPENSE_CATEGORIES = [
  { key: "production", label: "Production" },
  { key: "transport", label: "Transport" },
  { key: "packaging", label: "Emballage" },
  { key: "ads", label: "Ads (HT)" },
  { key: "other", label: "Autre" },
] as const;
export const isExpenseCategory = (x: unknown) => EXPENSE_CATEGORIES.some((c) => c.key === x);

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const adsTva = (ht: number) => r2(ht * ADS_TVA);
/** Coût réel d'une charge : la TVA de 20 % s'ajoute aux ads seulement. */
export const expenseTotal = (category: string, amount: number) => (category === "ads" ? r2(amount + adsTva(amount)) : r2(amount));

/** Bénéfice = encaissé sur les colis livrés − production − transport − emballage − ads TTC − autres charges. */
export function financeSummary(revenue: number, byCategory: Record<string, number>) {
  const v = (k: string) => r2(byCategory[k] || 0);
  const production = v("production"), transport = v("transport"), packaging = v("packaging"), ads_ht = v("ads"), other = v("other");
  const ads_tva = adsTva(ads_ht), ads_ttc = r2(ads_ht + ads_tva);
  const charges = r2(production + transport + packaging + ads_ttc + other), profit = r2(revenue - charges);
  return { revenue: r2(revenue), production, transport, packaging, ads_ht, ads_tva, ads_ttc, other, charges, profit, margin: revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : null };
}

export type ArticleRow = { id: number; sent: number; delivered: number; revenue: number; costs: Record<string, number>; charges: number; profit: number };
type Item = { article_id: number; qty: number };
type Expense = { category: string; amount: number; article_ids?: number[] | null };

/**
 * Bénéfice par article. Une charge commune est répartie entre ses articles (tous si aucun n'est choisi) selon les pièces SORTIES ;
 * si rien n'est sorti sur la période, selon les pièces livrées. Le prix d'un colis de plusieurs pièces est partagé à parts égales par pièce.
 * Ce qui ne peut être rattaché à aucun article va dans la ligne id = 0, pour que le total reste égal au bénéfice global.
 */
export function articleProfits(ids: number[], sentOrders: Item[][], deliveredOrders: { items: Item[]; paid: number }[], expenses: Expense[]): ArticleRow[] {
  const m = new Map<number, ArticleRow>();
  const row = (id: number) => { let r = m.get(id); if (!r) m.set(id, (r = { id, sent: 0, delivered: 0, revenue: 0, costs: {}, charges: 0, profit: 0 })); return r; };
  ids.forEach(row);
  for (const o of sentOrders) for (const l of o) row(l.article_id).sent += l.qty;
  for (const o of deliveredOrders) {
    const pieces = o.items.reduce((s, l) => s + l.qty, 0);
    if (!pieces) { row(0).revenue += o.paid; continue; }
    for (const l of o.items) { const r = row(l.article_id); r.delivered += l.qty; r.revenue += (o.paid * l.qty) / pieces; }
  }
  for (const e of expenses) {
    const targets = e.article_ids?.length ? e.article_ids.map(row) : [...m.values()].filter((r) => r.id !== 0);
    const sum = (k: "sent" | "delivered") => targets.reduce((s, r) => s + r[k], 0);
    const key = sum("sent") ? "sent" : sum("delivered") ? "delivered" : null, total = expenseTotal(e.category, e.amount);
    const add = (r: ArticleRow, x: number) => { r.costs[e.category] = (r.costs[e.category] || 0) + x; r.charges += x; };
    if (key) { const n = sum(key); for (const r of targets) add(r, (total * r[key]) / n); }
    else if (e.article_ids?.length) for (const r of targets) add(r, total / targets.length);
    else add(row(0), total);
  }
  for (const r of m.values()) {
    r.profit = r2(r.revenue - r.charges); r.revenue = r2(r.revenue); r.charges = r2(r.charges);
    for (const k in r.costs) r.costs[k] = r2(r.costs[k]);
  }
  return [...m.values()];
}

export type Arrival = { name: string; cost: number | null; qty: Record<string, number> };
/** Historique d'avant l'app. delivered = pièces livrées jusqu'à `date` incluse ; après, l'app compte elle-même. workshop = pièces encore à l'atelier, pas encore dans le stock. */
export type ArrivalBook = { date: string; arrivals: Arrival[]; free: Record<string, number>; workshop: Record<string, number>; delivered: Record<string, number> };

export function cleanBook(x: any, ids: number[], today: string): ArrivalBook {
  const n = (v: unknown) => { const k = Math.floor(Number(v)); return k > 0 && k < 1e6 ? k : 0; };
  const map = (o: any) => Object.fromEntries(ids.map((id) => [id, n(o?.[id])]).filter(([, v]) => v)) as Record<string, number>;
  return { date: /^\d{4}-\d{2}-\d{2}$/.test(x?.date) ? x.date : today, free: map(x?.free), workshop: map(x?.workshop), delivered: map(x?.delivered),
    arrivals: (Array.isArray(x?.arrivals) ? x.arrivals : []).slice(0, 100).map((a: any, i: number) => ({ name: String(a?.name ?? "").trim().slice(0, 60) || `Arrivage ${i + 1}`, cost: Number(a?.cost) > 0 ? r2(Number(a.cost)) : null, qty: map(a?.qty) })) };
}
/** En cours = tout ce qui est arrivé et qui n'est ni en stock, ni à l'atelier, ni donné, ni livré. */
export function arrivalLine(b: ArrivalBook, id: number, stock: number, deliveredAfter: number) {
  const total = b.arrivals.reduce((s, a) => s + (Number(a.qty[id]) || 0), 0), delivered = (Number(b.delivered[id]) || 0) + deliveredAfter;
  return { total, delivered, transit: total - stock - (Number(b.workshop[id]) || 0) - (Number(b.free[id]) || 0) - delivered };
}
