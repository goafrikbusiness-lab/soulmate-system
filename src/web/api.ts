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
