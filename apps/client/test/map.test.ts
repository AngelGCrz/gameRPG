import { describe, expect, it } from "vitest";
import brezal from "../public/maps/brezal.json";
import cueva from "../public/maps/cueva.json";
import { readMapContent } from "../src/map/MapContent";
import { MapFormatError, parseTiledMap } from "../src/map/TiledMapParser";
import { buildCollisionGrid } from "../src/world/collisionBuilder";

describe("parseTiledMap", () => {
  const map = parseTiledMap("brezal", brezal, "/maps/brezal.json");

  it("lee dimensiones, propiedades y tileset", () => {
    expect(map.width).toBe(48);
    expect(map.height).toBe(40);
    expect(map.displayName).toBe("Costa de Brezal");
    expect(map.tilesets[0]?.imageUrl).toBe("/maps/tileset.png");
  });

  it("lee la animación y la transitabilidad de los tiles", () => {
    const water = map.tiles.get(5);
    expect(water?.walkable).toBe(false);
    expect(water?.animation?.map((f) => f.gid)).toEqual([5, 6]);
    expect(map.tiles.get(1)?.walkable).toBe(true);
  });

  it("convierte coordenadas de objeto isométricas a tiles", () => {
    const spawn = map.objects.find((o) => o.type === "player_spawn" && o.name === "default");
    expect(spawn).toMatchObject({ x: 15.5, y: 26.5, isPoint: true });
  });

  it("rechaza mapas no isométricos con un mensaje claro", () => {
    expect(() => parseTiledMap("x", { ...brezal, orientation: "orthogonal" }, "/maps/x.json")).toThrow(MapFormatError);
  });
});

describe("contenido y colisión de los mapas de demo", () => {
  for (const [key, raw] of [["brezal", brezal], ["cueva", cueva]] as const) {
    const map = parseTiledMap(key, raw, `/maps/${key}.json`);
    const content = readMapContent(map);
    const grid = buildCollisionGrid(map, content);

    it(`${key}: no hay tipos de objeto desconocidos`, () => {
      expect(content.warnings).toEqual([]);
    });

    it(`${key}: los puntos de aparición y las transiciones no están bloqueados`, () => {
      for (const p of content.spawnPoints.values()) expect(grid.isBlocked(Math.floor(p.x), Math.floor(p.y))).toBe(false);
      for (const t of content.transitions) expect(grid.isBlocked(Math.floor(t.x + t.width / 2), Math.floor(t.y))).toBe(false);
    });

    it(`${key}: todas las transiciones apuntan a un punto de aparición existente`, () => {
      const targets = { brezal: readMapContent(parseTiledMap("brezal", brezal, "/maps/brezal.json")), cueva: readMapContent(parseTiledMap("cueva", cueva, "/maps/cueva.json")) };
      for (const t of content.transitions) expect(targets[t.targetMap as keyof typeof targets]?.spawnPoints.has(t.targetSpawn)).toBe(true);
    });
  }
});
