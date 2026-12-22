import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTracking } from "../src/worker/lib/tracking.ts";
import { mapOzonStatus } from "../src/worker/lib/rules.ts";

const ev = (STATUT: string, TIME: string, TIME_STR: string) => ({ STATUT, TIME, TIME_STR, COMMENT: "" });
test("Ozon : le statut actuel est le dernier de l'historique", () => {
  const HISTORY = { "1": ev("Nouveau Colis", "1797873840", "2026-12-21 17:24"), "2": ev("Attente De Ramassage", "1797873995", "2026-12-21 17:26"), "3": ev("Ramassé", "1797874044", "2026-12-21 17:27") };
  assert.equal(parseTracking({ TRACKING: { RESULT: "SUCCESS", HISTORY } }).raw, "Ramassé");
  assert.equal(mapOzonStatus("Ramassé"), "in_transit");
  const d = parseTracking({ HISTORY: { ...HISTORY, "4": ev("Livré", "1798000000", "2026-12-23 04:26") } });
  assert.equal(d.raw, "Livré"); assert.equal(d.events.find((e) => e.status === "Livré")?.date, "2026-12-23");
});
test("Ozon : historique absent => statut direct ; vide => rien", () => {
  assert.equal(parseTracking({ status: "Livré" }).raw, "Livré"); assert.equal(parseTracking({}).raw, "");
});
