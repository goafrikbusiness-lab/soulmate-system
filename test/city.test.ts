import { test } from "node:test";
import assert from "node:assert/strict";
import { matchCity, searchCities } from "../src/shared/city.ts";

// Extrait de la vraie liste Ozon (Casablanca est découpée en quartiers).
const C = [
  { id: "37", name: "Agadir" }, { id: "49", name: "Ait Melloul" }, { id: "109", name: "El Jadida" }, { id: "127", name: "Fes" },
  { id: "1454", name: "Ras El Ma-FES" }, { id: "1984", name: "Rabat" }, { id: "1982", name: "SALE" }, { id: "1983", name: "Sale El Jadida" },
  { id: "61", name: "Safi" }, { id: "2347", name: "Mohammedia" }, { id: "2165", name: "Casablanca – Sidi Maarouf" },
  { id: "2173", name: "Casablanca – Ain Diab" }, { id: "1419", name: "sidi hajjaj-casa" }, { id: "1995", name: "AIN ATTIQ-TEMARA" },
];
const id = (s: string) => matchCity(s, C)?.id ?? null;
const ids = (s: string) => searchCities(s, C).map((c) => c.id);

test("matchCity : choisit seulement quand c'est sûr", () => {
  assert.equal(id("Rabat"), "1984"); assert.equal(id("Jadida"), "109"); assert.equal(id("el jadida"), "109");
  assert.equal(id("Fès"), "127"); assert.equal(id("Fez"), "127"); assert.equal(id("Mohammedia"), "2347"); assert.equal(id("salé"), "1982");
  assert.equal(id("Casablanca"), null); assert.equal(id("CASA"), null); // quartiers : l'agent choisit
  assert.equal(id("Ait meloulle"), null); assert.equal(id("Sala"), null); assert.equal(id(""), null);
});
test("searchCities : suggestions utiles", () => {
  assert.deepEqual(ids("casa").slice(0, 2).sort(), ["2165", "2173"]);
  assert.ok(ids("CASA").includes("2173")); assert.ok(!ids("Casablanca").includes("127"));
  assert.equal(ids("Ait meloulle")[0], "49");
  assert.equal(ids("Ain attiq")[0], "1995");
  assert.equal(ids("fes")[0], "127");
  assert.ok(ids("Sala").includes("1982"));
});
