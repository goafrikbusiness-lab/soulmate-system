import { test } from "node:test";
import assert from "node:assert/strict";
import { financeSummary, expenseTotal } from "../src/shared/finance.ts";
import { allowedSections, routeSections } from "../src/shared/access.ts";

test("bénéfice : TVA 20 % sur les ads uniquement", () => {
  const s = financeSummary(10000, { production: 3000, transport: 1000, ads: 2000, other: 100 });
  assert.equal(s.ads_tva, 400); assert.equal(s.ads_ttc, 2400);
  assert.equal(s.charges, 6500); assert.equal(s.profit, 3500); assert.equal(s.margin, 35);
  assert.equal(expenseTotal("ads", 100), 120); assert.equal(expenseTotal("transport", 100), 100);
});
test("perte, et aucune vente", () => {
  const s = financeSummary(0, { ads: 99.99 });
  assert.equal(s.ads_ttc, 119.99); assert.equal(s.profit, -119.99); assert.equal(s.margin, null);
});
test("Finance : owner par défaut, les autres seulement si l'owner coche la section", () => {
  assert.deepEqual(routeSections("GET", "/api/finance"), ["finance"]);
  assert.deepEqual(routeSections("DELETE", "/api/finance/expenses/3"), ["finance"]);
  assert.ok(allowedSections("owner", null).includes("finance"));
  for (const r of ["admin", "office", "agent"]) assert.ok(!allowedSections(r, null).includes("finance"));
});
