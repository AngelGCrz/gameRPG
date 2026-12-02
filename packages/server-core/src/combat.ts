import { STAT_KEYS, computeStats, toBattleCreature, type BattleCreature, type BattleData, type CreatureInstance, type StatBlock } from "@aetherbound/game-core";
import type { GameData } from "@aetherbound/game-data";

/** Datos que necesita el motor, sacados del registro de juego (todo configurable en JSON). */
export function battleDataOf(data: GameData): BattleData {
  return { abilities: data.abilities, elements: data.elements, elementRules: data.elementRules, passives: data.passives, synergies: data.synergies, config: data.combat };
}

/** Pasiva efectiva de un ejemplar (las partidas antiguas sin traitId usan la primera de su especie). */
export function traitOf(data: GameData, c: CreatureInstance): string | null {
  const species = data.species.get(c.speciesId)!;
  return c.traitId && species.passives.includes(c.traitId) ? c.traitId : (species.passives[0] ?? null);
}

export interface Normalization {
  /** Nivel forzado (PvP clasificatorio: 50). */
  readonly level?: number | null;
  /** Potencial máximo en todas las stats. */
  readonly maxPotential?: boolean;
}

const MAX_POTENTIAL: StatBlock = Object.fromEntries(STAT_KEYS.map((k) => [k, 5])) as unknown as StatBlock;

/** Convierte un ejemplar en criatura de combate. Con normalización, la vida empieza llena. */
export function toBattle(data: GameData, c: CreatureInstance, norm: Normalization = {}): BattleCreature {
  const species = data.species.get(c.speciesId)!;
  const level = norm.level ?? c.level;
  const potential = norm.maxPotential ? MAX_POTENTIAL : c.potential;
  const stats = computeStats(species.baseStats, level, potential, data.natures.get(c.natureId), c.pathId ? data.paths.get(c.pathId) : null);
  const normalized = norm.level != null || norm.maxPotential;
  return toBattleCreature(
    { uid: c.id, speciesId: c.speciesId, name: c.nickname ?? species.name, level, elements: species.elements, stats, hp: normalized ? stats.hp : Math.min(c.hp, stats.hp), abilities: c.equipped, passive: traitOf(data, c) },
    data.combat,
  );
}
