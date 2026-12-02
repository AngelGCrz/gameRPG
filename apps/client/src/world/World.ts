import { CollisionGrid, IsoProjection, Rng } from "@aetherbound/game-core";
import type { MapContent } from "../map/MapContent";
import type { MapData } from "../map/MapData";
import { buildCollisionGrid } from "./collisionBuilder";
import { CreatureActor, NpcActor, PlayerActor } from "./Entity";

/**
 * Estado del mapa actual: datos, colisión y actores. No sabe nada de render ni de
 * entrada; los sistemas lo leen y modifican, las vistas lo reflejan.
 */
export class World {
  readonly iso: IsoProjection;
  readonly grid: CollisionGrid;
  readonly npcs = new Map<string, NpcActor>();
  readonly creatures = new Map<string, CreatureActor>();
  readonly rng: Rng;
  /** Tiempo de simulación acumulado (s). */
  time = 0;

  constructor(
    readonly map: MapData,
    readonly content: MapContent,
    readonly player: PlayerActor,
    seed: number,
  ) {
    this.iso = new IsoProjection(map.tileWidth, map.tileHeight);
    this.grid = buildCollisionGrid(map, content);
    this.rng = new Rng(seed);
    for (const def of content.npcs) this.npcs.set(def.id, new NpcActor(def));
  }

  isWalkableArea(x: number, y: number, radius: number): boolean {
    for (const [dx, dy] of [[-radius, -radius], [radius, -radius], [-radius, radius], [radius, radius]] as const) {
      if (this.grid.isBlocked(Math.floor(x + dx), Math.floor(y + dy))) return false;
    }
    return true;
  }
}
