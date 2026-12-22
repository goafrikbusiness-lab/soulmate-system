// Calcul du bénéfice (page Finance). Partagé par le serveur et l'interface, sans I/O.
export const ADS_TVA = 0.2; // TVA ajoutée aux dépenses pub, saisies hors taxe
export const EXPENSE_CATEGORIES = [
  { key: "production", label: "Production" },
  { key: "transport", label: "Transport" },
  { key: "ads", label: "Ads (HT)" },
  { key: "other", label: "Autre" },
] as const;
export const isExpenseCategory = (x: unknown) => EXPENSE_CATEGORIES.some((c) => c.key === x);

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const adsTva = (ht: number) => r2(ht * ADS_TVA);
/** Coût réel d'une charge : la TVA de 20 % s'ajoute aux ads seulement. */
export const expenseTotal = (category: string, amount: number) => (category === "ads" ? r2(amount + adsTva(amount)) : r2(amount));

/** Bénéfice = encaissé sur les colis livrés − production − transport − ads TTC − autres charges. */
export function financeSummary(revenue: number, byCategory: Record<string, number>) {
  const v = (k: string) => r2(byCategory[k] || 0);
  const production = v("production"), transport = v("transport"), ads_ht = v("ads"), other = v("other");
  const ads_tva = adsTva(ads_ht), ads_ttc = r2(ads_ht + ads_tva);
  const charges = r2(production + transport + ads_ttc + other), profit = r2(revenue - charges);
  return { revenue: r2(revenue), production, transport, ads_ht, ads_tva, ads_ttc, other, charges, profit, margin: revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : null };
}
