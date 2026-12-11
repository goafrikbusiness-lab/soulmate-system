import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { parseOrder, signatureOk, YOUCAN_STATUS_MAP } from "../src/worker/lib/youcan.ts";

test("parseOrder : commande YouCan (GET /orders/{id}?include=…)", () => {
  const o = parseOrder({
    id: "9a1c", ref: "021A", total: 349, currency: "MAD",
    customer: { first_name: "Sara", last_name: "Amrani", phone: "+212 6 12 34 56 78" },
    shipping: { price: 0, address: { first_name: "Sara", last_name: "Amrani", phone: "0612345678", city: "Casablanca", first_line: "Hay Hassani, rue 12" } },
    variants: [
      { price: 199, quantity: 1, variant: { sku: "SM-ROBE-NOIR-M", values: ["Noir", "M"], product: { name: "Robe Soulmate" } } },
      { price: 150, quantity: 2, variant: { sku: "", product: { name: "Foulard" } } },
    ],
  });
  assert.equal(o.id, "9a1c"); assert.equal(o.ref, "021A");
  assert.equal(o.name, "Sara Amrani"); assert.equal(o.phone, "0612345678");
  assert.equal(o.city, "Casablanca"); assert.equal(o.address, "Hay Hassani, rue 12"); assert.equal(o.total, 349);
  assert.deepEqual(o.lines, [
    { sku: "SM-ROBE-NOIR-M", name: "Robe Soulmate / Noir / M", qty: 1, price: 199 },
    { sku: "", name: "Foulard", qty: 2, price: 150 },
  ]);
});

test("parseOrder : webhook réduit (adresse vide en tableau, téléphone ailleurs)", () => {
  const o = parseOrder({ id: 7, customer: { first_name: "Omar" }, shipping: { address: [] }, extra_fields: { phone: "212700112233", city: "Fès" } });
  assert.equal(o.id, "7"); assert.equal(o.name, "Omar"); assert.equal(o.phone, "0700112233"); assert.equal(o.city, "Fès"); assert.deepEqual(o.lines, []);
});

test("signatureOk : HMAC-SHA256 hex du corps brut", async () => {
  const raw = '{"event_name":"order.created","data":{"id":"1"}}', secret = "s3cret";
  const good = createHmac("sha256", secret).update(raw).digest("hex");
  assert.equal(await signatureOk(raw, good, secret), true);
  assert.equal(await signatureOk(raw, good.toUpperCase(), secret), true);
  assert.equal(await signatureOk(raw + " ", good, secret), false);
  assert.equal(await signatureOk(raw, "abc", secret), false);
});

test("chaque statut Ozon final a une action YouCan", () => {
  for (const s of ["confirmed", "in_transit", "delivered", "returned", "refused", "cancelled", "lead_cancelled"]) assert.ok(YOUCAN_STATUS_MAP[s]?.length, s);
});
