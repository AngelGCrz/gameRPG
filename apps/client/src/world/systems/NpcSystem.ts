import type { World } from "../World";
import type { GameSystem } from "./GameSystem";
import { distance, face, walkToward } from "./steering";

const NPC_SPEED = 60; // px/s
const PERSONAL_SPACE = 1.3; // tiles

/** Comportamiento básico de NPC: deambular alrededor de su posición inicial y atender al jugador. */
export class NpcSystem implements GameSystem {
  constructor(private readonly world: World) {}

  fixedUpdate(dt: number): void {
    const { world } = this;
    const player = world.player;
    for (const npc of world.npcs.values()) {
      const near = distance(npc, player) < PERSONAL_SPACE;
      if (npc.talking || (near && npc.def.wanderRadius > 0)) {
        npc.moving = false;
        face(npc, world, player.x, player.y);
        npc.phase = { kind: "idle", until: world.time + 1.5 };
        continue;
      }
      if (npc.def.wanderRadius <= 0) {
        npc.moving = false;
        if (distance(npc, player) < 3) face(npc, world, player.x, player.y);
        continue;
      }
      const phase = npc.phase;
      if (phase.kind === "idle") {
        npc.moving = false;
        if (world.time < phase.until) continue;
        const r = npc.def.wanderRadius;
        const tx = npc.def.x + world.rng.range(-r, r);
        const ty = npc.def.y + world.rng.range(-r, r);
        npc.phase = world.isWalkableArea(tx, ty, npc.radius) ? { kind: "walk", tx, ty } : { kind: "idle", until: world.time + 1 };
      } else {
        const before = { x: npc.x, y: npc.y };
        const left = walkToward(npc, world, phase.tx, phase.ty, NPC_SPEED, dt);
        const stuck = distance(before, npc) < 1e-4;
        if (left < 0.05 || stuck) {
          npc.moving = false;
          npc.phase = { kind: "idle", until: world.time + world.rng.range(1.5, 4) };
        }
      }
    }
  }
}
