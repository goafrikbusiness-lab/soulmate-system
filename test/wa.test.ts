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
test("Android : lien direct WhatsApp Business avec repli wa.me", async () => {
  const { waBusinessLink } = await import("../src/web/api.ts");
  Object.defineProperty(globalThis, "navigator", { value: { userAgent: "Mozilla/5.0 (Linux; Android 14)" }, configurable: true });
  assert.equal(waBusinessLink("0629500000"), "intent://send?phone=212629500000#Intent;scheme=whatsapp;package=com.whatsapp.w4b;S.browser_fallback_url=https%3A%2F%2Fwa.me%2F212629500000;end");
  Object.defineProperty(globalThis, "navigator", { value: { userAgent: "Mozilla/5.0 (iPhone)" }, configurable: true });
  assert.equal(waBusinessLink("0629500000"), "");
});
