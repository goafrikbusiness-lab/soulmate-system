import { test } from "node:test";
import assert from "node:assert/strict";
import { allowedSections, routeSections, cleanSections } from "../src/shared/access.ts";

test("owner : tout, y compris la gestion des utilisateurs", () => {
  const p = allowedSections("owner", '["leads"]');
  assert.ok(p.includes("settings") && p.includes("users") && p.includes("stock"));
});
test("sections choisies par l'owner, sinon valeurs par défaut du rôle", () => {
  assert.deepEqual(allowedSections("agent", '["leads","users","n importe quoi"]'), ["leads"]); // « users » jamais donnable
  assert.deepEqual(allowedSections("agent", null), ["new", "leads", "suivi", "weekly"]);
  assert.deepEqual(allowedSections("office", "[]"), []);
  assert.deepEqual(allowedSections("admin", "pas du json"), ["new", "leads", "suivi", "bl", "weekly", "stock"]);
  assert.deepEqual(cleanSections(["stock", "users", 3]), ["stock"]);
});
test("routes protégées par section", () => {
  assert.equal(routeSections("GET", "/api/me"), null);
  assert.equal(routeSections("POST", "/api/me/password"), null);
  assert.deepEqual(routeSections("GET", "/api/users"), ["users"]);
  assert.deepEqual(routeSections("POST", "/api/orders"), ["new", "leads"]);
  assert.deepEqual(routeSections("PATCH", "/api/orders/4"), ["suivi"]);
  assert.deepEqual(routeSections("GET", "/api/youcan/connect"), ["settings"]);
  assert.deepEqual(routeSections("GET", "/api/route-inconnue"), ["users"]);
});
