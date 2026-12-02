import { facingFromAxes, moveWithCollision, type Axis, type Direction8 } from "@aetherbound/game-core";
import type { Actor } from "../Entity";
import type { World } from "../World";

/** Orientación de 8 direcciones a partir de un vector en pantalla. */
export function facingFromScreen(sx: number, sy: number, fallback: Direction8): Direction8 {
  const len = Math.hypot(sx, sy);
  if (len < 1e-6) return fallback;
  const ax = (Math.abs(sx) > 0.38 * len ? Math.sign(sx) : 0) as Axis;
  const ay = (Math.abs(sy) > 0.38 * len ? Math.sign(sy) : 0) as Axis;
  return facingFromAxes(ax, ay, fallback);
}

/** Hace que un actor mire hacia un punto (en tiles). */
export function face(actor: Actor, world: World, tx: number, ty: number): void {
  const a = world.iso.tileToScreen(actor.x, actor.y);
  const b = world.iso.tileToScreen(tx, ty);
  actor.facing = facingFromScreen(b.x - a.x, b.y - a.y, actor.facing);
}

/**
 * Mueve un actor hacia un objetivo (tiles) a `speedPx` píxeles de pantalla por
 * segundo, con colisión. Devuelve la distancia restante (tiles).
 */
export function walkToward(actor: Actor, world: World, tx: number, ty: number, speedPx: number, dt: number): number {
  const dx = tx - actor.x;
  const dy = ty - actor.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-3) {
    actor.moving = false;
    return 0;
  }
  const s = world.iso.tileToScreen(dx / dist, dy / dist);
  const pxPerTile = Math.hypot(s.x - 0, s.y - 0) || 1;
  const step = Math.min(dist, (speedPx * dt) / pxPerTile);
  const next = moveWithCollision(world.grid, actor, { x: (dx / dist) * step, y: (dy / dist) * step }, actor.radius);
  actor.moving = next.x !== actor.x || next.y !== actor.y;
  actor.x = next.x;
  actor.y = next.y;
  if (actor.moving) actor.facing = facingFromScreen(s.x, s.y, actor.facing);
  return Math.hypot(tx - actor.x, ty - actor.y);
}

export const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
