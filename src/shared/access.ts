// Sections de l'app et droits d'accès. Partagé par le serveur (contrôle réel) et l'interface (menu).
export const SECTIONS = [
  { key: "new", label: "Nouvelle commande" },
  { key: "leads", label: "Leads site web" },
  { key: "suivi", label: "Suivi des commandes" },
  { key: "bl", label: "Bon de livraison" },
  { key: "weekly", label: "Rapport hebdomadaire" },
  { key: "finance", label: "Finance" },
  { key: "stock", label: "Stock" },
  { key: "settings", label: "Paramètres (Ozon, YouCan)" },
] as const;
export type Section = (typeof SECTIONS)[number]["key"] | "users";
export const ROLES = ["admin", "office", "agent"] as const; // l'owner n'est pas créé depuis l'app
export const ROLE_LABEL: Record<string, string> = { owner: "Owner", admin: "Admin", office: "Bureau", agent: "Agent (confirmation)" };

/** Sections par défaut quand l'owner n'a rien choisi pour un utilisateur. */
export const ROLE_DEFAULTS: Record<string, string[]> = {
  admin: ["new", "leads", "suivi", "bl", "weekly", "stock"],
  office: ["new", "leads", "suivi", "bl", "weekly", "stock"],
  agent: ["new", "leads", "suivi", "weekly"],
};
const KEYS = SECTIONS.map((s) => s.key as string);

/** Sections réellement ouvertes à un utilisateur. L'owner a tout, y compris « users » (gestion des comptes). */
export function allowedSections(role: string, pagesJson: string | null | undefined): string[] {
  if (role === "owner") return [...KEYS, "users"];
  let picked: unknown = null;
  try { picked = pagesJson ? JSON.parse(pagesJson) : null; } catch { picked = null; }
  const list = Array.isArray(picked) ? picked : ROLE_DEFAULTS[role] ?? [];
  return KEYS.filter((k) => list.includes(k));
}
export const cleanSections = (x: unknown) => (Array.isArray(x) ? KEYS.filter((k) => x.includes(k)) : null);

/** Quelle(s) section(s) donne(nt) le droit d'appeler une route de l'API. null = tout utilisateur connecté. */
export function routeSections(method: string, path: string): string[] | null {
  const p = path.replace(/^\/api/, "");
  if (p === "/me" || p.startsWith("/me/")) return null;
  if (p.startsWith("/users")) return ["users"];
  if (p.startsWith("/settings") || p.startsWith("/youcan")) return ["settings"];
  if (p === "/cities" || p === "/phone/check") return ["new", "leads", "suivi"];
  if (p === "/orders") return method === "POST" ? ["new", "leads"] : ["suivi"];
  if (p.startsWith("/orders/")) return ["suivi"];
  if (p === "/stock") return ["stock", "new", "leads"];
  if (p.startsWith("/articles")) return ["stock"];
  if (p.startsWith("/leads")) return ["leads"];
  if (p.startsWith("/delivery-notes")) return ["bl"];
  if (p === "/finance" || p.startsWith("/finance/")) return ["finance"];
  if (p === "/weekly" || p === "/daily-report") return ["weekly"];
  return ["users"]; // route inconnue : owner seulement, par prudence
}
