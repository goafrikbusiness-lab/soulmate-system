// Villes Ozon ↔ ville tapée par le client sur YouCan.
// matchCity : choisit tout seul SEULEMENT si c'est sûr (même nom, une seule ville). Sinon null → l'agent choisit.
// searchCities : suggestions pour la liste (accents et « El/Al » ignorés, petites fautes tolérées).
// Ozon découpe certaines villes en quartiers (« Casablanca – Ain Diab »…) : là, l'agent doit choisir le quartier.

export const normCity = (s: string) =>
  String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").replace(/\b(el|al)\b/g, " ").replace(/\s+/g, "").trim();

const ALIASES: Record<string, string> = { casa: "casablanca", fez: "fes", tangier: "tanger", marrakesh: "marrakech" };
const key = (s: string) => { const n = normCity(s); return ALIASES[n] ?? n; };

function lev(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

export function matchCity<T extends { id: string; name: string }>(raw: string, cities: T[]): T | null {
  const q = key(raw); if (!q) return null;
  const exact = cities.filter((c) => normCity(c.name) === q);
  return exact.length === 1 ? exact[0] : null;
}

export function searchCities<T extends { id: string; name: string }>(raw: string, cities: T[], limit = 40): T[] {
  const q = key(raw); if (!q) return [];
  const scored: { c: T; s: number }[] = [];
  for (const c of cities) {
    const n = normCity(c.name);
    let s = -1;
    if (n === q) s = 0;
    else if (n.startsWith(q)) s = 1;
    else if (n.includes(q)) s = 2;
    else if (q.length >= 4) { const d = Math.min(lev(q, n), n.length >= q.length ? lev(q, n.slice(0, q.length)) : 99, n.length >= q.length - 2 ? lev(q.slice(0, n.length), n) : 99); if (d <= (q.length > 6 ? 2 : 1)) s = 3 + d; }
    if (s >= 0) scored.push({ c, s });
  }
  return scored.sort((a, b) => a.s - b.s || a.c.name.localeCompare(b.c.name)).slice(0, limit).map((x) => x.c);
}
