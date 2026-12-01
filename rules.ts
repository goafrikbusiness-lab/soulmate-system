// Règles métier pures (sans I/O) : testables avec `npm test`.

/** Normalise 212…, +212…, espaces → 06XXXXXXXX. Retourne null si invalide (05/06/07 + 8 chiffres). */
export function normalizePhone(raw: string): string | null {
  let p = (raw || "").replace(/[\s.\-()]/g, "");
  if (p.startsWith("+")) p = p.slice(1);
  if (p.startsWith("00212")) p = p.slice(2);
  if (p.startsWith("212")) p = "0" + p.slice(3);
  return /^0[567]\d{8}$/.test(p) ? p : null;
}

export type OrderStatus = "waiting_pickup" | "in_transit" | "delivered" | "returned" | "refused" | "cancelled" | "return_received";

/** Mapping du texte OzoneExpress, dans l'ordre exact du cahier des charges (§3). */
export function mapOzonStatus(text: string): OrderStatus {
  const t = (text || "").toLowerCase();
  // 1. « Livré » = livré. « En cours de livraison » / « Livraison programmée » contiennent « livraison » => PAS livré.
  if (t.includes("livr") && !t.includes("retour") && !t.includes("livraison")) return "delivered";
  if (t.includes("retour") && t.includes("reçu par client")) return "return_received";
  if (t.includes("refus")) return "refused";
  if (t.includes("annul")) return "cancelled";
  if (t.includes("retour")) return "returned";
  if (/nouveau|attente de ramassage|pré ramassage|pre ramassage/.test(t)) return "waiting_pickup";
  return "in_transit";
}

export const isFinished = (s: string) => ["delivered", "returned", "refused", "cancelled", "return_received"].includes(s);
export const isReturnLike = (s: string) => ["returned", "refused", "cancelled", "return_received"].includes(s);

export function stockStatus(o: { quantity: number; salesLast14: number; lowDays: number }) {
  const speed = o.salesLast14 / 14;
  const daysLeft = speed > 0 ? o.quantity / speed : null;
  let status = "Healthy";
  if (o.quantity === 0) status = "Out of stock";
  else if (o.quantity <= 3 || (daysLeft !== null && daysLeft <= 4)) status = "Critical";
  else if (daysLeft !== null && daysLeft <= o.lowDays) status = "Low";
  else if (speed < 0.15 && o.quantity >= 25 && o.salesLast14 > 0) status = "Slow-moving";
  else if (o.salesLast14 === 0) status = "Not selling";
  return { speed, daysLeft, status };
}

/** Restock suggéré = max(vendu 7j, moitié de 14j) arrondi au-dessus, moins le stock (min 0). */
export const restockSuggestion = (sold7: number, sold14: number, onShelf: number) =>
  Math.max(0, Math.ceil(Math.max(sold7, sold14 / 2)) - onShelf);

export interface CommissionInput {
  amountPaid: number; isExchange: boolean; fixedPerParcel?: number | null; pct?: number; override?: number | null;
  belowMinNotApproved?: boolean; belowMinRate?: number;
}
/** Commission par colis livré (§11) : 0 si échange ou prix encaissé < 50 MAD. */
export function commissionFor(c: CommissionInput): number {
  if (c.isExchange || c.amountPaid < 50) return 0;
  if (c.belowMinNotApproved) return c.belowMinRate ?? 0;
  if (c.override != null) return c.override;
  if (c.fixedPerParcel) return c.fixedPerParcel;
  return Math.round(((c.pct ?? 0) / 100) * c.amountPaid * 100) / 100;
}

const d = (s: string) => new Date(s + "T00:00:00Z");
const iso = (x: Date) => x.toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => iso(new Date(d(s).getTime() + n * 86400000));
/** Dimanche de la semaine contenant `day`. */
export const weekStartSunday = (day: string) => addDays(day, -d(day).getUTCDay());
/** Semaine (§9) : confirmées Dim→Sam ; livrées/retournées Lun→Dim suivant. */
export function weekRanges(sunday: string) {
  return { confirmed: [sunday, addDays(sunday, 6)], delivered: [addDays(sunday, 1), addDays(sunday, 7)] };
}
export const deliveryRate = (delivered: number, confirmed: number) => (confirmed ? Math.round((delivered / confirmed) * 1000) / 10 : 0);

/** Date du jour au Maroc (YYYY-MM-DD). */
export const todayMA = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Casablanca" }).format(now);
