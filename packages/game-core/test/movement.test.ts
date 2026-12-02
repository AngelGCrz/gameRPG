import { describe, expect, it } from "vitest";
import { CollisionGrid, IsoProjection, stepMovement, type MoveInput, type MovementState } from "../src/index.js";

const iso = new IsoProjection(64, 32);
const open = new CollisionGrid(50, 50);
const start: MovementState = { x: 25, y: 25, facing: "S", moving: false };

function run(inputs: MoveInput[], dt = 1 / 60): MovementState {
  return inputs.reduce((s, input) => stepMovement(s, input, dt, open, iso), start);
}

describe("stepMovement", () => {
  it("es determinista", () => {
    const inputs: MoveInput[] = Array.from({ length: 120 }, (_, i) => ({
      seq: i, dx: (i % 3) - 1, dy: ((i >> 2) % 3) - 1, run: i % 5 === 0,
    }) as MoveInput);
    expect(run(inputs)).toEqual(run(inputs));
  });

  it("mantiene la misma velocidad en pantalla en las 8 direcciones", () => {
    const speeds = ([[0, -1], [1, -1], [1, 0], [1, 1]] as const).map(([dx, dy]) => {
      const s = stepMovement(start, { seq: 0, dx, dy, run: false }, 1, open, iso);
      const a = iso.tileToScreen(start.x, start.y);
      const b = iso.tileToScreen(s.x, s.y);
      return Math.hypot(b.x - a.x, b.y - a.y);
    });
    for (const v of speeds) expect(v).toBeCloseTo(150, 6);
  });

  it("actualiza la orientación y el estado de movimiento", () => {
    const moved = stepMovement(start, { seq: 1, dx: -1, dy: -1, run: false }, 1 / 60, open, iso);
    expect(moved.facing).toBe("NW");
    expect(moved.moving).toBe(true);
    const stopped = stepMovement(moved, { seq: 2, dx: 0, dy: 0, run: false }, 1 / 60, open, iso);
    expect(stopped.moving).toBe(false);
    expect(stopped.facing).toBe("NW");
  });
});
