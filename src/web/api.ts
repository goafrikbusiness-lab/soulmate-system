export async function api<T = any>(path: string, opts: { method?: string; body?: any } = {}): Promise<T> {
  const r = await fetch("/api" + path, { method: opts.method || (opts.body ? "POST" : "GET"), headers: opts.body ? { "Content-Type": "application/json" } : undefined, body: opts.body ? JSON.stringify(opts.body) : undefined, credentials: "same-origin" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || "Erreur"), { status: r.status });
  return j;
}
export const mad = (n: number | null | undefined) => (n == null ? "—" : `${Math.round(n * 100) / 100} MAD`);
export const statusLabel: Record<string, [string, string]> = {
  waiting_pickup: ["En attente de ramassage", ""], in_transit: ["En transit", "warn"], delivered: ["Livré", "ok"], returned: ["Retour en cours", "bad"],
  refused: ["Refusé", "bad"], cancelled: ["Annulé", "bad"], return_received: ["Retour reçu (stock rendu)", ""] };

/** Numéro WhatsApp international (Maroc) : 06…/07… → 2126…, accepte aussi +212 / 00212. */
export function waNumber(phone?: string | null) {
  let d = String(phone ?? "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("0")) d = "212" + d.slice(1);
  else if (!d.startsWith("212") && d.length === 9) d = "212" + d;
  return d.length >= 11 ? d : "";
}
/** Lien qui ouvre directement la discussion : WhatsApp Web sur ordinateur, l'appli sur téléphone. */
export function waLink(phone?: string | null) {
  const n = waNumber(phone); if (!n) return "";
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ? `https://wa.me/${n}` : `https://web.whatsapp.com/send?phone=${n}`;
}
/** Android : ouvre directement l'appli WhatsApp Business (com.whatsapp.w4b) ; repli sur wa.me si elle n'est pas installée.
 *  Sur iPhone il n'y a pas de lien propre à Business : wa.me ouvre l'appli installée. Sur PC, WhatsApp Web marche aussi avec un compte Business. */
export function waBusinessLink(phone?: string | null) {
  const n = waNumber(phone); if (!n || !/Android/i.test(navigator.userAgent)) return "";
  return `intent://send?phone=${n}#Intent;scheme=whatsapp;package=com.whatsapp.w4b;S.browser_fallback_url=${encodeURIComponent(`https://wa.me/${n}`)};end`;
}
