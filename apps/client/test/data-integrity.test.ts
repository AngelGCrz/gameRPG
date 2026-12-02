import { defaultGameData } from "@aetherbound/game-data";
import { describe, expect, it } from "vitest";
import brezal from "../public/maps/brezal.json";
import cueva from "../public/maps/cueva.json";
import { readMapContent } from "../src/map/MapContent";
import { parseTiledMap } from "../src/map/TiledMapParser";

describe("integridad mapas ↔ datos de juego", () => {
  const data = defaultGameData();
  for (const [key, raw] of [["brezal", brezal], ["cueva", cueva]] as const) {
    const map = parseTiledMap(key, raw, `/maps/${key}.json`);
    it(`${key}: su región tiene entorno definido`, () => {
      expect(data.environment.regions[map.region]).toBeDefined();
    });
    it(`${key}: cada zona de criaturas apunta a una tabla de encuentros existente`, () => {
      const zones = readMapContent(map).zones;
      expect(zones.length).toBeGreaterThan(0);
      for (const z of zones) expect(data.encounters.tables[z.table], `tabla "${z.table}"`).toBeDefined();
    });
  }

  it("cada NPC de las misiones existe en un mapa de su región (las misiones son completables)", () => {
    const maps = [["brezal", brezal], ["cueva", cueva]] as const;
    const onMaps = new Map<string, string>();
    for (const [key, raw] of maps) {
      const map = parseTiledMap(key, raw, `/maps/${key}.json`);
      for (const npc of readMapContent(map).npcs) onMaps.set(npc.key, map.region);
    }
    for (const [key, npc] of Object.entries(data.quests.npcs)) expect(onMaps.get(key), `NPC "${key}"`).toBe(npc.region);
    for (const q of data.quests.quests) {
      for (const o of q.objectives) if (o.type === "visit") expect(maps.some(([k, raw]) => parseTiledMap(k, raw, "/maps/x.json").region === o.region), `región "${o.region}"`).toBe(true);
    }
  });
});

