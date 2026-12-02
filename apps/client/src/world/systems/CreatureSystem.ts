import type { GameData } from "@aetherbound/game-data";
import type { GameModeStore } from "../../core/events";
import type { CreatureZoneDef } from "../../map/MapContent";
import type { GameClient } from "../../services/GameClient";
import { CreatureActor } from "../Entity";
import type { World } from "../World";
import type { GameSystem } from "./GameSystem";
import { distance, walkToward } from "./steering";

const MIN_SPAWN_DISTANCE = 4; // tiles respecto al jugador
const CURIOUS_RANGE = 4;
const SHY_RANGE = 3.5;

interface ZoneState {
  readonly def: CreatureZoneDef;
  nextSpawnAt: number;
  pending: boolean;
}

/**
 * Criaturas salvajes por zona. QUÉ aparece (especie, nivel, variante, datos
 * ocultos) lo decide el servidor según región, hora y clima; el cliente elige
 * dónde colocarla dentro de la zona y anima su comportamiento visual.
 */
export class CreatureSystem implements GameSystem {
  private readonly zones: ZoneState[];
  private disposed = false;

  constructor(
    private readonly world: World,
    private readonly data: GameData,
    private readonly client: GameClient,
    private readonly mode: GameModeStore,
  ) {
    this.zones = world.content.zones.filter((z) => z.table).map((def) => ({ def, nextSpawnAt: 0.5, pending: false }));
  }

  fixedUpdate(dt: number): void {
    for (const zone of this.zones) this.trySpawn(zone);
    if (this.mode.mode !== "explore") {
      for (const c of this.world.creatures.values()) c.moving = false;
      return;
    }
    for (const c of this.world.creatures.values()) this.behave(c, dt);
  }

  /** Retira una criatura del mundo (tras el combate o al salir del mapa). */
  despawn(id: string, notifyServer: boolean): void {
    const creature = this.world.creatures.get(id);
    if (!creature) return;
    this.world.creatures.delete(id);
    if (notifyServer) void this.client.release(id).catch(() => undefined);
    const zone = this.zones.find((z) => z.def.id === creature.zoneId);
    if (zone) zone.nextSpawnAt = Math.max(zone.nextSpawnAt, this.world.time + zone.def.respawnSeconds);
  }

  dispose(): void {
    this.disposed = true;
    for (const id of [...this.world.creatures.keys()]) this.despawn(id, true);
  }

  private trySpawn(zone: ZoneState): void {
    const { world } = this;
    if (zone.pending || world.time < zone.nextSpawnAt) return;
    const alive = [...world.creatures.values()].filter((c) => c.zoneId === zone.def.id).length;
    if (alive >= zone.def.max) return;
    const spot = this.findSpot(zone.def);
    if (!spot) {
      zone.nextSpawnAt = world.time + 1;
      return;
    }
    zone.pending = true;
    this.client
      .spawn(world.map.region, zone.def.table)
      .then((wild) => {
        if (this.disposed) {
          if (wild) void this.client.release(wild.wildId).catch(() => undefined);
          return;
        }
        const species = wild ? this.data.species.get(wild.speciesId) : undefined;
        if (wild && species) world.creatures.set(wild.wildId, new CreatureActor(wild.wildId, species, wild.level, wild.variant, zone.def.id, spot.x, spot.y));
        zone.nextSpawnAt = world.time + (wild ? 1.5 : 10); // nada que aparezca con esta hora/clima: reintentar más tarde
      })
      .catch((error: unknown) => {
        console.warn("[criaturas] no se pudo generar aparición", error);
        zone.nextSpawnAt = world.time + 10;
      })
      .finally(() => (zone.pending = false));
  }

  private findSpot(zone: CreatureZoneDef): { x: number; y: number } | null {
    const { world } = this;
    for (let attempt = 0; attempt < 12; attempt++) {
      const x = zone.x + world.rng.range(0.5, zone.width - 0.5);
      const y = zone.y + world.rng.range(0.5, zone.height - 0.5);
      if (world.isWalkableArea(x, y, 0.35) && distance({ x, y }, world.player) >= MIN_SPAWN_DISTANCE) return { x, y };
    }
    return null;
  }

  private behave(c: CreatureActor, dt: number): void {
    const { world } = this;
    const zone = this.zones.find((z) => z.def.id === c.zoneId)?.def;
    if (!zone) return;
    const player = world.player;
    const d = distance(c, player);
    const { behavior, speed } = c.species.overworld;
    const clampX = (x: number) => Math.min(zone.x + zone.width - 0.4, Math.max(zone.x + 0.4, x));
    const clampY = (y: number) => Math.min(zone.y + zone.height - 0.4, Math.max(zone.y + 0.4, y));

    if (behavior === "shy" && d < SHY_RANGE) {
      const k = 2 / Math.max(d, 0.01);
      walkToward(c, world, clampX(c.x + (c.x - player.x) * k), clampY(c.y + (c.y - player.y) * k), speed, dt);
      c.phase = { kind: "idle", until: world.time + 0.5 };
      return;
    }
    if (behavior === "curious" && d < CURIOUS_RANGE && d > 0.9) {
      walkToward(c, world, player.x, player.y, speed * 0.6, dt);
      return;
    }
    const phase = c.phase;
    if (phase.kind === "idle") {
      c.moving = false;
      if (world.time >= phase.until) c.phase = { kind: "walk", tx: clampX(c.x + world.rng.range(-3, 3)), ty: clampY(c.y + world.rng.range(-3, 3)) };
      return;
    }
    const before = { x: c.x, y: c.y };
    const left = walkToward(c, world, phase.tx, phase.ty, speed * 0.5, dt);
    if (left < 0.05 || distance(before, c) < 1e-4) c.phase = { kind: "idle", until: world.time + world.rng.range(1, 3.5) };
  }
}
