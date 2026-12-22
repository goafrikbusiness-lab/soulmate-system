import { test } from "node:test";
import assert from "node:assert/strict";
import { financeSummary, expenseTotal, articleProfits, cleanBook, arrivalLine } from "../src/shared/finance.ts";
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

test("par article : charge commune partagée selon les pièces sorties", () => {
  const it = (article_id: number, qty = 1) => ({ article_id, qty });
  const rows = articleProfits([1, 2, 3], [[it(1, 3)], [it(2)]], [{ items: [it(1), it(2)], paid: 300 }], [
    { category: "ads", amount: 100 }, { category: "transport", amount: 30, article_ids: [2] }]);
  const [a, b, c] = rows;
  assert.equal(a.costs.ads, 90); assert.equal(b.costs.ads, 30); assert.equal(c.charges, 0); // 120 TTC, 3 pièces contre 1
  assert.equal(b.costs.transport, 30); assert.equal(a.profit, 60); assert.equal(b.profit, 90);
});
test("par article : rien de sorti => ligne « non réparti », total conservé", () => {
  const rows = articleProfits([1], [], [], [{ category: "other", amount: 50 }]);
  assert.equal(rows.find((r) => r.id === 0)?.profit, -50); assert.equal(rows.find((r) => r.id === 1)?.profit, 0);
});

test("arrivages : en cours = arrivé − stock − atelier − gratuit − livré", () => {
  const b = cleanBook({ date: "2026-12-22", arrivals: [{ qty: { 3: 7 } }, { qty: { 3: 45 } }, { qty: { 3: "55", 99: 4 } }], free: { 3: 5 }, workshop: { 3: 10 }, delivered: { 3: 62 } }, [3], "2026-01-01");
  assert.deepEqual(b.arrivals[2], { name: "Arrivage 3", cost: null, qty: { 3: 55 } });
  assert.deepEqual(arrivalLine(b, 3, 22, 0), { total: 107, delivered: 62, transit: 8 });
  assert.deepEqual(arrivalLine(b, 3, 22, 3), { total: 107, delivered: 65, transit: 5 });
});
