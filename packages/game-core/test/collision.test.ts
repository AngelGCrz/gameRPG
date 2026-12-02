import { describe, expect, it } from "vitest";
import { CollisionGrid, circleCollides, moveWithCollision } from "../src/index.js";

const grid = CollisionGrid.fromRows([
  "#######",
  "#.....#",
  "#..#..#",
  "#.....#",
  "#######",
]);

describe("colisión", () => {
  it("fuera de límites cuenta como bloqueado", () => {
    expect(grid.isBlocked(-1, 0)).toBe(true);
    expect(grid.isBlocked(7, 2)).toBe(true);
  });

  it("detecta solape círculo-tile", () => {
    expect(circleCollides(grid, 1.5, 1.5, 0.3)).toBe(false);
    expect(circleCollides(grid, 1.2, 1.5, 0.3)).toBe(true);
  });

  it("se detiene contra la pared sin atravesarla", () => {
    const end = moveWithCollision(grid, { x: 1.5, y: 1.5 }, { x: 10, y: 0 }, 0.3);
    expect(end.x).toBeLessThan(6 - 0.29);
    expect(end.x).toBeGreaterThan(6 - 0.32);
    expect(end.y).toBe(1.5);
  });

  it("desliza en diagonal contra una pared", () => {
    const end = moveWithCollision(grid, { x: 2.5, y: 1.5 }, { x: 1, y: -1 }, 0.3);
    expect(end.x).toBeCloseTo(3.5, 5);
    expect(end.y).toBeGreaterThan(1.29);
  });

  it("no atraviesa obstáculos con desplazamientos grandes", () => {
    const end = moveWithCollision(grid, { x: 1.5, y: 2.5 }, { x: 4, y: 0 }, 0.3);
    expect(end.x).toBeLessThan(3 - 0.29);
  });
});
