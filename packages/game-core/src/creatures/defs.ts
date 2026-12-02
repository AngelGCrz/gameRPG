/**
 * Tipos de definición (datos de diseño). Viven en game-core porque las reglas
 * los consumen; los valores concretos están en @aetherbound/game-data (JSON).
 * Diferencia clave: una *especie* (SpeciesDef) es inmutable y compartida;
 * un *ejemplar* (CreatureInstance) es de un jugador y cambia.
 */
export const STAT_KEYS = ["hp", "atk", "def", "pow", "res", "spd"] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type StatBlock = Readonly<Record<StatKey, number>>;
export type BattleStatKey = Exclude<StatKey, "hp">;
/** Claves con niveles de mejora en combate: stats más Precisión y Evasión. */
export type StageKey = BattleStatKey | "acc" | "eva";

export type TimeOfDay = "dawn" | "day" | "dusk" | "night";
export type Weather = "clear" | "rain" | "storm" | "fog" | "snow" | "heat" | "none";
export type StatusKind = "burn" | "paralysis" | "sleep" | "poison";

export interface ElementDef {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  /** Elementos contra los que este elemento es fuerte. */
  readonly strongAgainst: readonly string[];
}

export interface ElementRules {
  readonly strong: number;
  readonly weak: number;
  readonly max: number;
  readonly min: number;
  readonly affinity: number;
}

export interface RarityDef {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  /** Probabilidad base de captura (0–1). La rareza nunca afecta a las stats. */
  readonly catchBase: number;
  readonly sortOrder: number;
}

export interface NatureDef {
  readonly id: string;
  readonly name: string;
  readonly up: BattleStatKey | null;
  readonly down: BattleStatKey | null;
}

/** Condiciones de mundo reutilizadas por apariciones, evoluciones y objetos. */
export interface WorldConditions {
  readonly timeOfDay?: readonly TimeOfDay[];
  readonly weather?: readonly Weather[];
}

export type AbilityEffect =
  | { readonly type: "status"; readonly status: StatusKind; readonly chance: number }
  | { readonly type: "stat"; readonly target: "self" | "foe"; readonly stat: StageKey; readonly stages: number; readonly chance: number }
  | { readonly type: "heal"; readonly fraction: number };

export interface AbilityDef {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly element: string;
  readonly category: "physical" | "ether" | "status";
  readonly power: number;
  readonly accuracy: number;
  readonly etherCost: number;
  readonly priority: number;
  readonly effects: readonly AbilityEffect[];
}

export interface EvolutionDef {
  readonly to: string;
  readonly minLevel?: number;
  readonly item?: string;
  readonly minBond?: number;
  readonly conditions?: WorldConditions;
}

export interface SpeciesAppearance {
  readonly color: string;
  readonly accent: string;
  readonly size: number;
  readonly variants: Readonly<Record<string, { readonly color: string; readonly accent: string; readonly scale?: number }>>;
}

export interface SpeciesDef {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly elements: readonly string[];
  readonly rarity: string;
  readonly baseStats: StatBlock;
  readonly xpGroup: string;
  readonly baseXp: number;
  readonly learnset: readonly { readonly level: number; readonly ability: string }[];
  readonly evolutions: readonly EvolutionDef[];
  readonly paths: readonly string[];
  /** Habilidades pasivas posibles; cada ejemplar tiene una. */
  readonly passives: readonly string[];
  readonly habitats: readonly string[];
  readonly appearance: SpeciesAppearance;
  readonly overworld: { readonly behavior: "wander" | "curious" | "shy"; readonly speed: number };
}

export interface PathDef {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly statModifiers: Partial<Record<StatKey, number>>;
}

export type ItemDef =
  | { readonly id: string; readonly name: string; readonly description: string; readonly category: "seal"; readonly multiplier: number; readonly bonuses: readonly SealBonus[] }
  | { readonly id: string; readonly name: string; readonly description: string; readonly category: "heal"; readonly healFraction: number }
  | { readonly id: string; readonly name: string; readonly description: string; readonly category: "evolution" };

export interface SealBonus extends WorldConditions {
  readonly targetElements?: readonly string[];
  readonly multiplier: number;
}

export interface XpGroupDef {
  readonly id: string;
  /** xp(L) = round(factor × L³) */
  readonly factor: number;
}

export interface ProgressionRules {
  readonly levelCap: number;
  readonly pathUnlockLevel: number;
  readonly maxBond: number;
  readonly benchXpShare: number;
  readonly xpGroups: readonly XpGroupDef[];
}

/** Un ejemplar concreto (dato del jugador, persistido en servidor). */
export interface CreatureInstance {
  readonly id: string;
  /** Mutable solo por evolución (validada en servidor). */
  speciesId: string;
  readonly ownerId: string;
  nickname: string | null;
  level: number;
  xp: number;
  hp: number;
  /** Potencial 0–5 por stat (la "genética" del GDD). */
  readonly potential: StatBlock;
  readonly natureId: string;
  /** Repertorio aprendido completo y las 4 equipadas. */
  learned: string[];
  equipped: string[];
  pathId: string | null;
  /** Habilidad pasiva del ejemplar (una de las de su especie). */
  traitId?: string | null;
  bond: number;
  readonly variant: "normal" | "prisma" | "alpha";
  readonly specialRarity: "none" | "prisma" | "alpha";
  readonly caughtAt: string;
  readonly caughtLevel: number;
  readonly origin: "wild" | "starter" | "gift";
  favorite: boolean;
}

// ------------------------------------------------------------------ combate

export type PassiveEffect =
  | { readonly type: "damageTaken"; readonly category?: "physical" | "ether"; readonly element?: string; readonly multiplier: number }
  | { readonly type: "damageDealt"; readonly category?: "physical" | "ether"; readonly element?: string; readonly hpBelow?: number; readonly multiplier: number }
  | { readonly type: "contactStatus"; readonly status: StatusKind; readonly chance: number }
  | { readonly type: "statusImmunity"; readonly status: StatusKind }
  | { readonly type: "endOfTurnHeal"; readonly fraction: number }
  | { readonly type: "onSwitchIn"; readonly target: "self" | "foe"; readonly stat: StageKey; readonly stages: number }
  | { readonly type: "etherRegen"; readonly amount: number }
  | { readonly type: "critBonus"; readonly amount: number }
  | { readonly type: "comboBonus"; readonly multiplier: number };

export interface PassiveDef {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly effect: PassiveEffect;
}

/** Combo de Resonancia: una habilidad de `second` tras una de `first` del mismo bando. */
export interface SynergyDef {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly first: string;
  readonly second: string;
  readonly effect: {
    readonly damageMultiplier?: number;
    readonly defenseMultiplier?: number;
    readonly status?: { readonly status: StatusKind; readonly chance: number };
    readonly healFraction?: number;
    readonly clearFoeBuffs?: boolean;
    readonly foeStat?: { readonly stat: StageKey; readonly stages: number };
  };
}

/** Todos los números de balance del combate (data/combat.json). Nada de esto está fijado en código ni en la UI. */
export interface CombatConfig {
  readonly damage: { readonly levelMultiplier: number; readonly levelBase: number; readonly divisor: number; readonly flat: number; readonly minimum: number; readonly varianceMin: number; readonly varianceMax: number };
  readonly critical: { readonly chance: number; readonly multiplier: number };
  readonly stages: { readonly min: number; readonly max: number; readonly turns: number; readonly statBase: number; readonly accuracyBase: number };
  readonly ether: { readonly max: number; readonly start: number; readonly regen: number };
  readonly status: {
    readonly burn: { readonly dotFraction: number; readonly physicalMultiplier: number };
    readonly paralysis: { readonly skipChance: number; readonly speedMultiplier: number };
    readonly poison: { readonly stepFraction: number };
    readonly sleep: { readonly minTurns: number; readonly maxTurns: number };
  };
  readonly flee: { readonly base: number; readonly perAttempt: number; readonly min: number };
  readonly resonance: { readonly turns: number };
  readonly maxTurns: number;
}
