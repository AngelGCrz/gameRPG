import type { CreatureView } from "@aetherbound/server-core";
import { describe, expect, it } from "vitest";
import { EMPTY_QUERY, queryCollection } from "../src/ui/collection/query";

const make = (p: Partial<CreatureView>): CreatureView =>
  ({ id: "x", displayName: "X", speciesName: "X", elements: ["roca"], rarity: "common", level: 5, favorite: false, caughtAt: "2026-01-01T00:00:00Z", nature: { id: "seria", name: "Seria", up: null, down: null }, ...p }) as CreatureView;

const list = [
  make({ id: "a", displayName: "Chispa", speciesName: "Zumbit", elements: ["volt"], level: 12, caughtAt: "2026-01-03T00:00:00Z" }),
  make({ id: "b", displayName: "Tallux", speciesName: "Tallux", elements: ["roca"], level: 20, rarity: "uncommon", favorite: true, caughtAt: "2026-01-01T00:00:00Z" }),
  make({ id: "c", displayName: "Nubrí", speciesName: "Nubrí", elements: ["marea"], level: 7, rarity: "rare", caughtAt: "2026-01-02T00:00:00Z", nature: { id: "audaz", name: "Audaz", up: "pow", down: "res" } }),
];
const order = new Map([["common", 0], ["uncommon", 1], ["rare", 2]]);
const ids = (q: Partial<typeof EMPTY_QUERY>) => queryCollection(list, { ...EMPTY_QUERY, ...q }, order).map((c) => c.id);

describe("queryCollection", () => {
  it("busca sin distinguir mayúsculas ni tildes, en mote, especie y naturaleza", () => {
    expect(ids({ text: "NUBRI" })).toEqual(["c"]);
    expect(ids({ text: "zumbit" })).toEqual(["a"]);
    expect(ids({ text: "audaz" })).toEqual(["c"]);
  });
  it("filtra por elemento, rareza y favoritos", () => {
    expect(ids({ element: "volt" })).toEqual(["a"]);
    expect(ids({ rarity: "rare" })).toEqual(["c"]);
    expect(ids({ favoritesOnly: true })).toEqual(["b"]);
  });
  it("ordena con los favoritos primero", () => {
    expect(ids({ sort: "recent" })).toEqual(["b", "a", "c"]);
    expect(ids({ sort: "level" })).toEqual(["b", "a", "c"]);
    expect(ids({ sort: "rarity" })).toEqual(["b", "c", "a"]);
    expect(ids({ sort: "name" })).toEqual(["b", "a", "c"]);
  });
});
