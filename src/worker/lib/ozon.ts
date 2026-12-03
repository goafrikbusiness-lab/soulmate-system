import { decrypt } from "./crypto.ts";

export interface Brand { id: number; ozon_customer_id: string; ozon_api_key_enc: string; ozon_api_url: string; [k: string]: any }

/** Cherche une clé (insensible à la casse) n'importe où dans la réponse : les réponses Ozon varient, on reste tolérant. */
export function deepFind(o: any, keys: string[]): any {
  if (o && typeof o === "object") {
    for (const [k, v] of Object.entries(o)) if (keys.includes(k.toLowerCase().replace(/_/g, "-"))) return v;
    for (const v of Object.values(o)) { const r = deepFind(v, keys); if (r !== undefined) return r; }
  }
  return undefined;
}

export async function ozonCall(brand: Brand, action: string, fields: Record<string, string | string[]> = {}, secret: string) {
  const key = await decrypt(brand.ozon_api_key_enc, secret);
  const url = `${brand.ozon_api_url || "https://api.ozonexpress.ma"}/customers/${brand.ozon_customer_id}/${key}/${action}`;
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) Array.isArray(v) ? v.forEach((x) => fd.append(k, x)) : fd.append(k, v);
  const res = await fetch(url, { method: "POST", body: fd });
  const text = await res.text();
  let json: any; try { json = JSON.parse(text); } catch { json = { raw: text }; }
  const result = String(deepFind(json, ["result"]) ?? "").toUpperCase();
  const ok = res.ok && result !== "ERROR" && !deepFind(json, ["error"]);
  return { ok, json, message: String(deepFind(json, ["message", "error"]) ?? (ok ? "" : text.slice(0, 200))) };
}

export async function ozonCities(brand: Brand) {
  const res = await fetch(`${brand.ozon_api_url || "https://api.ozonexpress.ma"}/cities`);
  return res.json() as Promise<any>;
}
