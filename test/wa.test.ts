import { test } from "node:test";
import assert from "node:assert/strict";
(globalThis as any).navigator ??= { userAgent: "Mozilla/5.0 (Windows NT 10.0)" };
const { waNumber, waLink } = await import("../src/web/api.ts");
test("numéro WhatsApp marocain", () => {
  assert.equal(waNumber("0629500000"), "212629500000");
  assert.equal(waNumber("+212 6 29 50 00 00"), "212629500000");
  assert.equal(waNumber("00212629500000"), "212629500000");
  assert.equal(waNumber("629500000"), "212629500000");
  assert.equal(waNumber(""), ""); assert.equal(waNumber("123"), "");
});
test("ordinateur : ouvre WhatsApp Web directement", () => {
  assert.equal(waLink("0629500000"), "https://web.whatsapp.com/send?phone=212629500000");
});
