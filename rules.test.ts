import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizePhone, mapOzonStatus, commissionFor, weekRanges, weekStartSunday, stockStatus, restockSuggestion, deliveryRate } from "../src/worker/lib/rules.ts";

test("téléphone", () => {
  assert.equal(normalizePhone("+212 661-234578"), "0661234578");
  assert.equal(normalizePhone("212661234578"), "0661234578");
  assert.equal(normalizePhone("0461234578"), null);
  assert.equal(normalizePhone("06123"), null);
});
test("statuts Ozon (ordre des règles)", () => {
  assert.equal(mapOzonStatus("Livré"), "delivered");
  assert.equal(mapOzonStatus("En cours de livraison"), "in_transit");
  assert.equal(mapOzonStatus("Retourné - Reçu par client"), "return_received");
  assert.equal(mapOzonStatus("Retour en cours"), "returned");
  assert.equal(mapOzonStatus("Refusé par le client"), "refused");
  assert.equal(mapOzonStatus("Annulé"), "cancelled");
  assert.equal(mapOzonStatus("Nouveau colis"), "waiting_pickup");
  assert.equal(mapOzonStatus("Attente de ramassage"), "waiting_pickup");
  assert.equal(mapOzonStatus("Expédié"), "in_transit");
});
test("commission : échange et < 50 MAD = 0", () => {
  assert.equal(commissionFor({ amountPaid: 199, isExchange: true, fixedPerParcel: 10 }), 0);
  assert.equal(commissionFor({ amountPaid: 40, isExchange: false, fixedPerParcel: 10 }), 0);
  assert.equal(commissionFor({ amountPaid: 200, isExchange: false, pct: 10 }), 20);
  assert.equal(commissionFor({ amountPaid: 200, isExchange: false, fixedPerParcel: 8, belowMinNotApproved: true, belowMinRate: 3 }), 3);
});
test("semaine : colis samedi livré mardi suivant = semaine 2", () => {
  const sun = weekStartSunday("2026-11-28"); // samedi
  assert.equal(sun, "2026-11-22");
  const w1 = weekRanges(sun), w2 = weekRanges("2026-11-29");
  assert.deepEqual(w1.confirmed, ["2026-11-22", "2026-11-28"]);
  assert.deepEqual(w1.delivered, ["2026-11-23", "2026-11-29"]);
  const delivered = "2026-12-01"; // mardi
  assert.ok(!(delivered >= w1.delivered[0] && delivered <= w1.delivered[1]));
  assert.ok(delivered >= w2.delivered[0] && delivered <= w2.delivered[1]);
  assert.equal(deliveryRate(3, 4), 75);
});
test("stock", () => {
  assert.equal(stockStatus({ quantity: 0, salesLast14: 5, lowDays: 7 }).status, "Out of stock");
  assert.equal(stockStatus({ quantity: 3, salesLast14: 0, lowDays: 7 }).status, "Critical");
  assert.equal(stockStatus({ quantity: 12, salesLast14: 28, lowDays: 7 }).status, "Low");
  assert.equal(stockStatus({ quantity: 20, salesLast14: 28, lowDays: 7 }).status, "Healthy");
});
test("restock", () => assert.equal(restockSuggestion(10, 14, 4), 6));
