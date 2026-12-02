import { conditionsMet, type WorldContext } from "@aetherbound/game-core";
import type { EncounterEntry, SpecialEncounter } from "@aetherbound/game-data";
import { GameError, assert } from "../errors.js";
import { requirePlayer, requireStarter, type ServerContext } from "../context.js";
import type { WildRecord } from "../store/Store.js";

export interface WildDescriptor {
  readonly wildId: string;
  readonly speciesId: string;
  readonly level: number;
  readonly variant: WildRecord["variant"];
  readonly expiresAt: number;
}

const WILD_TTL_MS = 10 * 60 * 1000;
const MAX_WILDS_PER_PLAYER = 40;

/**
 * Apariciones personales: el servidor decide especie, nivel, variante y datos
 * ocultos (potencial, naturaleza) según región, tabla, hora y clima.
 */
export class EncounterService {
  constructor(private readonly ctx: ServerContext) {}

  /** Elige qué aparece (sin efectos). Expuesto para pruebas y herramientas de balance. */
  roll(table: string, world: WorldContext): { species: string; level: number; variant: WildRecord["variant"] } | null {
    const { data, rng } = this.ctx;
    const t = data.encounters.tables[table];
    if (!t) throw new GameError("NOT_FOUND", `tabla de encuentros desconocida "${table}"`);
    const special = (t.special ?? []).filter((s: SpecialEncounter) => conditionsMet(s.conditions, world));
    for (const s of special) {
      if (rng.next() < s.chance) {
        const bonus = s.variant === "alpha" ? data.encounters.global.alphaLevelBonus : 0;
        return { species: s.species, level: Math.min(data.progression.levelCap, rng.int(s.levels[0], s.levels[1]) + bonus), variant: s.variant };
      }
    }
    const candidates = t.entries.filter((e: EncounterEntry) => conditionsMet(e.conditions, world));
    if (candidates.length === 0) return null;
    const total = candidates.reduce((sum, e) => sum + e.weight, 0);
    let pick = rng.next() * total;
    let chosen = candidates[candidates.length - 1]!;
    for (const e of candidates) {
      pick -= e.weight;
      if (pick < 0) {
        chosen = e;
        break;
      }
    }
    const variant = rng.next() < data.encounters.global.prismaChance ? "prisma" : "normal";
    return { species: chosen.species, level: rng.int(chosen.levels[0], chosen.levels[1]), variant };
  }

  spawn(playerId: string, region: string, table: string): WildDescriptor | null {
    const { store, factory, rng, now } = this.ctx;
    const p = requirePlayer(this.ctx, playerId);
    requireStarter(p);
    const world = this.ctx.env.context(region);
    // Limpieza de apariciones caducadas y límite por jugador (anti-abuso).
    const mine = store.wildsOf(p.id);
    for (const w of mine) if (w.expiresAt < now() && w.state === "free") store.deleteWild(w.id);
    assert(store.wildsOf(p.id).length < MAX_WILDS_PER_PLAYER, "INVALID_STATE", "demasiadas criaturas activas");
    const rolled = this.roll(table, world);
    if (!rolled) return null;
    const wild: WildRecord = {
      id: this.ctx.ids("wild"),
      ownerId: p.id,
      region,
      table,
      speciesId: rolled.species,
      level: rolled.level,
      potential: factory.rollPotential(rng, rolled.variant === "alpha"),
      natureId: factory.rollNature(rng),
      variant: rolled.variant,
      expiresAt: now() + WILD_TTL_MS,
      state: "free",
    };
    store.saveWild(wild);
    return { wildId: wild.id, speciesId: wild.speciesId, level: wild.level, variant: wild.variant, expiresAt: wild.expiresAt };
  }

  release(playerId: string, wildId: string): void {
    const w = this.ctx.store.getWild(wildId);
    if (w && w.ownerId === playerId && w.state === "free") this.ctx.store.deleteWild(wildId);
  }
}
