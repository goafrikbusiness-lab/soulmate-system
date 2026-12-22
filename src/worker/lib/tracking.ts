import { deepFind } from "./ozon.ts";

export type TrackEvent = { status: string; date?: string };
const dayOf = (s: string) => (/^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : undefined);

/**
 * Réponse « tracking » d'Ozon. L'historique est un objet { "1": {STATUT, TIME, TIME_STR}, "2": … } (parfois un tableau),
 * du plus ancien au plus récent : le statut actuel est le DERNIER, pas le premier.
 */
export function parseTracking(json: any): { raw: string; events: TrackEvent[]; history: any[] } {
  const h = deepFind(json, ["history", "historique"]);
  const history: any[] = (Array.isArray(h) ? h : h && typeof h === "object" ? Object.values(h) : []).filter((x: any) => x && typeof x === "object" && (x.STATUT ?? x.statut ?? x.status));
  const time = (x: any) => Number(x.TIME) || Date.parse(x.TIME_STR ?? x.DATE ?? x.date ?? x.created_at ?? "") / 1000 || 0;
  if (history.every((x) => time(x) > 0)) history.sort((a, b) => time(a) - time(b)); // tri stable : à égalité, l'ordre d'Ozon est gardé
  const events = history.map((x) => ({ status: String(x.STATUT ?? x.statut ?? x.status), date: dayOf(String(x.TIME_STR ?? x.DATE ?? x.date ?? x.created_at ?? "")) }));
  return { raw: events.at(-1)?.status ?? String(deepFind(json, ["statut", "status", "last-status"]) ?? ""), events, history };
}
