import { conditionsMet, type WorldContext } from "./conditions.js";
import type { CreatureInstance, EvolutionDef, ProgressionRules, SpeciesDef } from "./defs.js";

export function xpForLevel(level: number, group: string, rules: ProgressionRules): number {
  const factor = rules.xpGroups.find((g) => g.id === group)?.factor ?? 1;
  return level <= 1 ? 0 : Math.round(factor * level ** 3);
}

export function levelForXp(xp: number, group: string, rules: ProgressionRules): number {
  let level = 1;
  while (level < rules.levelCap && xp >= xpForLevel(level + 1, group, rules)) level++;
  return level;
}

/** XP que da derrotar a una criatura: baseXp × nivel / 5 (× 1,5 contra entrenadores). */
export function xpYield(defeated: SpeciesDef, defeatedLevel: number, trainer = false): number {
  return Math.max(1, Math.floor(((defeated.baseXp * defeatedLevel) / 5) * (trainer ? 1.5 : 1)));
}

/** Habilidades que la especie aprende exactamente en `level`. */
export function abilitiesLearnedAt(species: SpeciesDef, level: number): string[] {
  return species.learnset.filter((l) => l.level === level).map((l) => l.ability);
}

/** Repertorio de una criatura nueva de nivel `level` y las 4 equipadas (las más recientes). */
export function initialMoves(species: SpeciesDef, level: number): { learned: string[]; equipped: string[] } {
  const learned = [...new Set(species.learnset.filter((l) => l.level <= level).map((l) => l.ability))];
  return { learned, equipped: learned.slice(-4) };
}

export interface EvolutionCheckContext extends WorldContext {
  readonly heldItems: ReadonlySet<string>;
}

export type EvolutionBlocker = "level" | "item" | "bond" | "conditions";

/** Comprueba un camino evolutivo y devuelve lo que falta (lista vacía = puede evolucionar). */
export function evolutionBlockers(creature: CreatureInstance, evo: EvolutionDef, ctx: EvolutionCheckContext): EvolutionBlocker[] {
  const missing: EvolutionBlocker[] = [];
  if (evo.minLevel !== undefined && creature.level < evo.minLevel) missing.push("level");
  if (evo.item !== undefined && !ctx.heldItems.has(evo.item)) missing.push("item");
  if (evo.minBond !== undefined && creature.bond < evo.minBond) missing.push("bond");
  if (!conditionsMet(evo.conditions, ctx)) missing.push("conditions");
  return missing;
}
