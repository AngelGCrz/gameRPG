import { STAT_KEYS, computeStats, initialMoves, xpForLevel, type CreatureInstance, type Rng, type StatBlock, type StatKey } from "@aetherbound/game-core";
import type { GameData } from "@aetherbound/game-data";
import { GameError } from "../errors.js";
import type { IdGenerator } from "../ids.js";

export interface CreateCreatureInput {
  readonly speciesId: string;
  readonly level: number;
  readonly ownerId: string;
  readonly origin: CreatureInstance["origin"];
  readonly variant?: CreatureInstance["variant"];
  readonly potential?: StatBlock;
  readonly natureId?: string;
  readonly hp?: number;
  readonly traitId?: string | null;
}

/** Única forma de crear ejemplares: garantiza datos coherentes con su especie. */
export class CreatureFactory {
  constructor(
    private readonly data: GameData,
    private readonly ids: IdGenerator,
    private readonly now: () => number,
  ) {}

  rollPotential(rng: Rng, alpha = false): StatBlock {
    const out = {} as Record<StatKey, number>;
    for (const k of STAT_KEYS) out[k] = rng.int(0, 5);
    if (alpha) {
      const { alphaMinPotential, alphaBoostedStats } = this.data.encounters.global;
      const keys = [...STAT_KEYS];
      for (let i = 0; i < alphaBoostedStats && keys.length; i++) {
        const k = keys.splice(rng.int(0, keys.length - 1), 1)[0]!;
        out[k] = Math.max(out[k], rng.int(alphaMinPotential, 5));
      }
    }
    return out;
  }

  rollNature(rng: Rng): string {
    return rng.pick([...this.data.natures.keys()]);
  }

  create(input: CreateCreatureInput, rng: Rng): CreatureInstance {
    const species = this.data.species.get(input.speciesId);
    if (!species) throw new GameError("NOT_FOUND", `especie desconocida "${input.speciesId}"`);
    const level = Math.max(1, Math.min(this.data.progression.levelCap, Math.floor(input.level)));
    const variant = input.variant ?? "normal";
    const potential = input.potential ?? this.rollPotential(rng, variant === "alpha");
    const natureId = input.natureId ?? this.rollNature(rng);
    const moves = initialMoves(species, level);
    const maxHp = computeStats(species.baseStats, level, potential, this.data.natures.get(natureId)).hp;
    return {
      id: this.ids("cr"),
      speciesId: species.id,
      ownerId: input.ownerId,
      nickname: null,
      level,
      xp: xpForLevel(level, species.xpGroup, this.data.progression),
      hp: Math.min(maxHp, input.hp ?? maxHp),
      potential,
      natureId,
      learned: moves.learned,
      equipped: moves.equipped,
      pathId: null,
      traitId: input.traitId ?? (species.passives.length ? rng.pick(species.passives) : null),
      bond: 0,
      variant,
      specialRarity: variant === "normal" ? "none" : variant,
      caughtAt: new Date(this.now()).toISOString(),
      caughtLevel: level,
      origin: input.origin,
      favorite: false,
    };
  }
}

/** Stats finales de un ejemplar (siempre calculadas, nunca almacenadas). */
export function statsOf(data: GameData, c: CreatureInstance): StatBlock {
  const species = data.species.get(c.speciesId)!;
  return computeStats(species.baseStats, c.level, c.potential, data.natures.get(c.natureId), c.pathId ? data.paths.get(c.pathId) : null);
}
