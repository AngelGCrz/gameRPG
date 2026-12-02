import { describe, expect, it } from "vitest";
import { IsoProjection } from "../src/index.js";

describe("IsoProjection", () => {
  const iso = new IsoProjection(64, 32);

  it("proyecta tiles a pantalla 2:1", () => {
    expect(iso.tileToScreen(0, 0)).toEqual({ x: 0, y: 0 });
    expect(iso.tileToScreen(1, 0)).toEqual({ x: 32, y: 16 });
    expect(iso.tileToScreen(0, 1)).toEqual({ x: -32, y: 16 });
  });

  it("screenToTile es la inversa de tileToScreen", () => {
    for (const [tx, ty] of [[3.25, 7.5], [0, 0], [12.9, 1.1]] as const) {
      const s = iso.tileToScreen(tx, ty);
      const t = iso.screenToTile(s.x, s.y);
      expect(t.x).toBeCloseTo(tx, 9);
      expect(t.y).toBeCloseTo(ty, 9);
    }
  });

  it("arriba en pantalla equivale a (-1,-1) en tiles", () => {
    const d = iso.screenDeltaToTile(0, -32);
    expect(d.x).toBeCloseTo(-1);
    expect(d.y).toBeCloseTo(-1);
  });
});
