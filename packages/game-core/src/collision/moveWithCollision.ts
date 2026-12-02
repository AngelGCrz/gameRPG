import type { Vec2 } from "../math/vec2.js";
import type { CollisionGrid } from "./CollisionGrid.js";

/** ¿Un círculo (centro x,y y radio r, en tiles) se solapa con algún tile bloqueado? */
export function circleCollides(grid: CollisionGrid, x: number, y: number, r: number): boolean {
  const minX = Math.floor(x - r);
  const maxX = Math.floor(x + r);
  const minY = Math.floor(y - r);
  const maxY = Math.floor(y + r);
  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      if (!grid.isBlocked(tx, ty)) continue;
      const cx = Math.max(tx, Math.min(x, tx + 1));
      const cy = Math.max(ty, Math.min(y, ty + 1));
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy < r * r) return true;
    }
  }
  return false;
}

const MAX_SUBSTEP = 0.25; // tiles; menor que el radio mínimo para no atravesar paredes
const BISECT_ITERATIONS = 6;

/**
 * Mueve un círculo por la rejilla resolviendo cada eje por separado, lo que
 * produce deslizamiento contra paredes. Determinista: mismo input → mismo output.
 */
export function moveWithCollision(grid: CollisionGrid, from: Vec2, delta: Vec2, radius: number): Vec2 {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(delta.x), Math.abs(delta.y)) / MAX_SUBSTEP));
  let x = from.x;
  let y = from.y;
  const sx = delta.x / steps;
  const sy = delta.y / steps;
  for (let i = 0; i < steps; i++) {
    x = resolveAxis(grid, x, y, sx, radius, "x");
    y = resolveAxis(grid, x, y, sy, radius, "y");
  }
  return { x, y };
}

function resolveAxis(grid: CollisionGrid, x: number, y: number, d: number, r: number, axis: "x" | "y"): number {
  if (d === 0) return axis === "x" ? x : y;
  const origin = axis === "x" ? x : y;
  const test = (v: number) => (axis === "x" ? circleCollides(grid, v, y, r) : circleCollides(grid, x, v, r));
  if (!test(origin + d)) return origin + d;
  // Bisección: máximo avance sin colisión.
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < BISECT_ITERATIONS; i++) {
    const mid = (lo + hi) / 2;
    if (test(origin + d * mid)) hi = mid;
    else lo = mid;
  }
  return origin + d * lo;
}
