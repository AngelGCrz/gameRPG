import {
  STAT_KEYS,
  type AbilityDef,
  type CombatConfig,
  type ElementDef,
  type ElementRules,
  type ItemDef,
  type NatureDef,
  type PassiveDef,
  type PathDef,
  type ProgressionRules,
  type RarityDef,
  type SpeciesDef,
  type SynergyDef,
  type TimeOfDay,
  type Weather,
  type WorldConditions,
} from "@aetherbound/game-core";
import abilitiesJson from "../data/abilities.json";
import combatJson from "../data/combat.json";
import passivesJson from "../data/passives.json";
import pvpJson from "../data/pvp.json";
import rewardsJson from "../data/rewards.json";
import synergiesJson from "../data/synergies.json";
import elementsJson from "../data/elements.json";
import encountersJson from "../data/encounters.json";
import environmentJson from "../data/environment.json";
import itemsJson from "../data/items.json";
import naturesJson from "../data/natures.json";
import pathsJson from "../data/paths.json";
import progressionJson from "../data/progression.json";
import questsJson from "../data/quests.json";
import raritiesJson from "../data/rarities.json";
import speciesJson from "../data/species.json";

// ------------------------------------------------------------------ tipos de configuración

export interface EncounterEntry {
  readonly species: string;
  readonly weight: number;
  readonly levels: readonly [number, number];
  readonly conditions?: WorldConditions;
}

export interface SpecialEncounter {
  readonly species: string;
  /** Probabilidad (0–1) de que esta aparición especial sustituya a una normal. */
  readonly chance: number;
  readonly levels: readonly [number, number];
  readonly variant: "alpha" | "prisma";
  readonly conditions?: WorldConditions;
}

export interface EncounterTable {
  readonly entries: readonly EncounterEntry[];
  readonly special?: readonly SpecialEncounter[];
}

export interface EncounterConfig {
  readonly global: { readonly prismaChance: number; readonly alphaLevelBonus: number; readonly alphaMinPotential: number; readonly alphaBoostedStats: number };
  readonly tables: Readonly<Record<string, EncounterTable>>;
}

export interface RegionEnvironment {
  readonly indoor: boolean;
  readonly weatherSlotMinutes?: number;
  readonly weather?: Readonly<Partial<Record<Weather, number>>>;
}

export interface EnvironmentConfig {
  readonly dayLengthMinutes: number;
  readonly phases: readonly { readonly id: TimeOfDay; readonly minutes: number }[];
  readonly regions: Readonly<Record<string, RegionEnvironment>>;
}

export interface ProgressionConfig extends ProgressionRules {
  readonly partySize: number;
  readonly storageCapacity: number;
  readonly inventory: { readonly maxStack: number; readonly ledgerRetention: number };
  readonly capture: { readonly syncPulses: number; readonly syncMinGapMs: number; readonly syncMaxGapMs: number; readonly syncLeadMs: number };
  readonly newPlayer: { readonly starters: readonly string[]; readonly starterLevel: number; readonly items: Readonly<Record<string, number>> };
}

export interface RewardsConfig {
  readonly wild: {
    readonly shardsBase: number;
    readonly shardsPerLevel: number;
    readonly rarityShardMultiplier: Readonly<Record<string, number>>;
    readonly alphaShardMultiplier: number;
    readonly drops: readonly { readonly item: string; readonly chance: number }[];
  };
  readonly pvp: { readonly rankedWinGlory: number; readonly rankedLossGlory: number; readonly casualGlory: number };
}

export interface PvpFormat {
  readonly name: string;
  readonly ranked: boolean;
  /** Nivel normalizado (null = nivel real). */
  readonly level: number | null;
  /** Potencial al máximo para todos (decisión del GDD: el PvP no depende de la cría). */
  readonly maxPotential: boolean;
  readonly teamSize: number;
  /** Criaturas elegidas tras la vista previa de equipos ("elige 4 de 6"). */
  readonly picks: number;
  readonly bannedRarities: readonly string[];
}

export interface League {
  readonly id: string;
  readonly name: string;
  readonly minRating: number;
}

export interface PvpConfig {
  readonly formats: Readonly<Record<string, PvpFormat>>;
  readonly turn: { readonly seconds: number; readonly reserveSeconds: number; readonly previewSeconds: number };
  readonly matchmaking: { readonly baseWindow: number; readonly windowGrowthPerSecond: number; readonly maxWindow: number };
  readonly glicko: { readonly initialRating: number; readonly initialRd: number; readonly initialVolatility: number; readonly tau: number };
  readonly leagues: readonly League[];
  readonly topLeague: League & { readonly size: number };
  readonly seasons: readonly { readonly id: string; readonly name: string; readonly start: string; readonly end: string }[];
  readonly seasonReset: { readonly keepFraction: number; readonly minRd: number };
  readonly seasonRewards: Readonly<Record<string, { readonly glory: number; readonly title: string | null }>>;
  readonly tournament: { readonly winPoints: number; readonly lossPoints: number; readonly byePoints: number; readonly rewards: readonly { readonly place: number; readonly glory: number }[] };
}

export type QuestObjective =
  | { readonly type: "capture"; readonly count: number; readonly species?: readonly string[]; readonly elements?: readonly string[]; readonly conditions?: WorldConditions }
  | { readonly type: "defeat"; readonly count: number; readonly species?: readonly string[]; readonly elements?: readonly string[]; readonly region?: string }
  | { readonly type: "talk"; readonly npc: string }
  | { readonly type: "visit"; readonly region: string }
  | { readonly type: "evolve"; readonly count: number; readonly species?: readonly string[] }
  | { readonly type: "useItem"; readonly item: string; readonly count: number };

export interface QuestDef {
  readonly id: string;
  readonly type: "main" | "side" | "daily" | "weekly";
  readonly title: string;
  readonly description: string;
  /** NPC que la ofrece (clave de `npcs`). Las secundarias aparecen tras hablar con él. */
  readonly giver?: string;
  /** Misiones que deben estar completadas antes. */
  readonly requires?: readonly string[];
  readonly objectives: readonly QuestObjective[];
  readonly rewards: { readonly items?: Readonly<Record<string, number>>; readonly shards?: number };
}

export interface QuestConfig {
  /** Cuántas diarias/semanales de la reserva recibe cada jugador por periodo. */
  readonly dailyCount: number;
  readonly weeklyCount: number;
  /** NPC que participan en misiones: clave estable (propiedad `key` en Tiled) → nombre y región. */
  readonly npcs: Readonly<Record<string, { readonly name: string; readonly region: string }>>;
  readonly quests: readonly QuestDef[];
}

export interface RawGameData {
  readonly elements: { readonly rules: ElementRules; readonly elements: readonly ElementDef[] };
  readonly rarities: readonly RarityDef[];
  readonly natures: readonly NatureDef[];
  readonly abilities: readonly AbilityDef[];
  readonly species: readonly SpeciesDef[];
  readonly paths: readonly PathDef[];
  readonly items: readonly ItemDef[];
  readonly progression: ProgressionConfig;
  readonly encounters: EncounterConfig;
  readonly environment: EnvironmentConfig;
  readonly combat: CombatConfig;
  readonly passives: readonly PassiveDef[];
  readonly synergies: readonly SynergyDef[];
  readonly rewards: RewardsConfig;
  readonly pvp: PvpConfig;
  readonly quests: QuestConfig;
}

/** Registro inmutable e indexado de todos los datos de diseño, ya validados. */
export interface GameData {
  readonly elements: ReadonlyMap<string, ElementDef>;
  readonly elementRules: ElementRules;
  readonly rarities: ReadonlyMap<string, RarityDef>;
  readonly natures: ReadonlyMap<string, NatureDef>;
  readonly abilities: ReadonlyMap<string, AbilityDef>;
  readonly species: ReadonlyMap<string, SpeciesDef>;
  readonly paths: ReadonlyMap<string, PathDef>;
  readonly items: ReadonlyMap<string, ItemDef>;
  readonly progression: ProgressionConfig;
  readonly encounters: EncounterConfig;
  readonly environment: EnvironmentConfig;
  readonly combat: CombatConfig;
  readonly passives: ReadonlyMap<string, PassiveDef>;
  readonly synergies: readonly SynergyDef[];
  readonly rewards: RewardsConfig;
  readonly pvp: PvpConfig;
  readonly quests: QuestConfig;
  readonly questsById: ReadonlyMap<string, QuestDef>;
  /** Especie previa de cada especie evolucionada (para el Códice y la cadena evolutiva). */
  readonly preEvolution: ReadonlyMap<string, string>;
}

export class GameDataError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Datos de juego inválidos (${problems.length}):\n- ${problems.join("\n- ")}`);
    this.name = "GameDataError";
  }
}

// ------------------------------------------------------------------ construcción + validación

const TIMES: readonly TimeOfDay[] = ["dawn", "day", "dusk", "night"];
const WEATHERS: readonly Weather[] = ["clear", "rain", "storm", "fog", "snow", "heat", "none"];

function indexById<T extends { id: string }>(list: readonly T[], label: string, problems: string[]): Map<string, T> {
  const map = new Map<string, T>();
  for (const item of list) {
    if (!item.id || typeof item.id !== "string") problems.push(`${label}: elemento sin id`);
    else if (map.has(item.id)) problems.push(`${label}: id duplicado "${item.id}"`);
    else map.set(item.id, item);
  }
  return map;
}

/**
 * Construye y valida el registro. Recoge TODOS los problemas antes de fallar,
 * para que quien edita los JSON vea la lista completa de errores de una vez.
 */
export function buildGameData(raw: RawGameData): GameData {
  const p: string[] = [];
  const elements = indexById(raw.elements.elements, "elements", p);
  const rarities = indexById(raw.rarities, "rarities", p);
  const natures = indexById(raw.natures, "natures", p);
  const abilities = indexById(raw.abilities, "abilities", p);
  const species = indexById(raw.species, "species", p);
  const paths = indexById(raw.paths, "paths", p);
  const items = indexById(raw.items, "items", p);
  const passives = indexById(raw.passives, "passives", p);
  const synergies = indexById(raw.synergies, "synergies", p);
  const STAGES = ["atk", "def", "pow", "res", "spd", "acc", "eva"];
  const STATUSES = ["burn", "paralysis", "sleep", "poison"];
  const prog = raw.progression;
  const xpGroups = new Set(prog.xpGroups.map((g) => g.id));

  const checkConditions = (where: string, c: WorldConditions | undefined) => {
    c?.timeOfDay?.forEach((t) => TIMES.includes(t) || p.push(`${where}: franja horaria desconocida "${t}"`));
    c?.weather?.forEach((w) => WEATHERS.includes(w) || p.push(`${where}: clima desconocido "${w}"`));
  };

  for (const e of elements.values()) e.strongAgainst.forEach((t) => elements.has(t) || p.push(`elemento ${e.id}: fuerte contra "${t}" no existe`));
  for (const n of natures.values()) {
    for (const s of [n.up, n.down]) if (s !== null && ((s as string) === "hp" || !STAT_KEYS.includes(s))) p.push(`naturaleza ${n.id}: stat inválida "${s}"`);
  }
  for (const a of abilities.values()) {
    const w = `habilidad ${a.id}`;
    if (!elements.has(a.element)) p.push(`${w}: elemento "${a.element}" no existe`);
    if (a.accuracy <= 0 || a.accuracy > 100) p.push(`${w}: precisión fuera de 1–100`);
    if (a.etherCost < 0 || a.etherCost > raw.combat.ether.max) p.push(`${w}: coste de Éter fuera de rango`);
    for (const ef of a.effects) {
      if (ef.type === "stat" && !STAGES.includes(ef.stat)) p.push(`${w}: stat de efecto inválida "${ef.stat}"`);
      if (ef.type === "status" && !STATUSES.includes(ef.status)) p.push(`${w}: estado inválido "${ef.status}"`);
    }
    if (a.category !== "status" && a.power <= 0) p.push(`${w}: una habilidad de daño necesita poder > 0`);
    for (const ef of a.effects) if (ef.type !== "heal" && (ef.chance < 0 || ef.chance > 1)) p.push(`${w}: probabilidad de efecto fuera de 0–1`);
  }
  for (const path of paths.values()) {
    for (const [k, v] of Object.entries(path.statModifiers)) if (!STAT_KEYS.includes(k as never) || !(v! > 0)) p.push(`senda ${path.id}: modificador inválido ${k}`);
  }
  for (const it of items.values()) if (it.category === "seal") it.bonuses.forEach((b, i) => checkConditions(`objeto ${it.id} bono ${i}`, b));

  const preEvolution = new Map<string, string>();
  for (const s of species.values()) {
    const w = `especie ${s.id}`;
    if (!s.name) p.push(`${w}: falta el nombre`);
    if (s.elements.length < 1 || s.elements.length > 2) p.push(`${w}: debe tener 1 o 2 elementos`);
    s.elements.forEach((e) => elements.has(e) || p.push(`${w}: elemento "${e}" no existe`));
    if (!rarities.has(s.rarity)) p.push(`${w}: rareza "${s.rarity}" no existe`);
    if (!xpGroups.has(s.xpGroup)) p.push(`${w}: grupo de XP "${s.xpGroup}" no existe`);
    for (const k of STAT_KEYS) if (!(s.baseStats[k] > 0)) p.push(`${w}: stat base "${k}" inválida`);
    if (!s.learnset.some((l) => l.level <= 1)) p.push(`${w}: necesita al menos una habilidad de nivel 1`);
    for (const l of s.learnset) {
      if (!abilities.has(l.ability)) p.push(`${w}: habilidad "${l.ability}" no existe`);
      if (l.level < 1 || l.level > prog.levelCap) p.push(`${w}: nivel de aprendizaje ${l.level} fuera de rango`);
    }
    s.paths.forEach((x) => paths.has(x) || p.push(`${w}: senda "${x}" no existe`));
    if (!s.passives?.length) p.push(`${w}: necesita al menos una habilidad pasiva`);
    s.passives?.forEach((x) => passives.has(x) || p.push(`${w}: pasiva "${x}" no existe`));
    for (const evo of s.evolutions) {
      if (!species.has(evo.to)) p.push(`${w}: evoluciona a "${evo.to}", que no existe`);
      if (evo.to === s.id) p.push(`${w}: no puede evolucionar a sí misma`);
      if (evo.item !== undefined && items.get(evo.item)?.category !== "evolution") p.push(`${w}: objeto evolutivo "${evo.item}" no existe o no es evolutivo`);
      if (evo.minLevel === undefined && evo.item === undefined && evo.minBond === undefined) p.push(`${w}: evolución a ${evo.to} sin requisito de nivel, objeto o vínculo`);
      checkConditions(`${w} → ${evo.to}`, evo.conditions);
      if (preEvolution.has(evo.to) && preEvolution.get(evo.to) !== s.id) p.push(`especie ${evo.to}: tiene más de una especie previa`);
      preEvolution.set(evo.to, s.id);
    }
  }

  for (const [id, table] of Object.entries(raw.encounters.tables)) {
    const w = `tabla de encuentros ${id}`;
    if (table.entries.length === 0) p.push(`${w}: sin entradas`);
    for (const e of [...table.entries, ...(table.special ?? [])]) {
      if (!species.has(e.species)) p.push(`${w}: especie "${e.species}" no existe`);
      const [lo, hi] = e.levels;
      if (!(lo >= 1 && hi >= lo && hi <= prog.levelCap)) p.push(`${w}: niveles [${lo}, ${hi}] inválidos`);
      checkConditions(`${w} (${e.species})`, e.conditions);
    }
    table.entries.forEach((e) => e.weight > 0 || p.push(`${w}: peso de ${e.species} debe ser > 0`));
    table.special?.forEach((e) => (e.chance > 0 && e.chance <= 1) || p.push(`${w}: chance de ${e.species} fuera de (0, 1]`));
  }

  const env = raw.environment;
  env.phases.forEach((ph) => TIMES.includes(ph.id) || p.push(`entorno: fase desconocida "${ph.id}"`));
  if (env.phases.reduce((s, ph) => s + ph.minutes, 0) !== env.dayLengthMinutes) p.push("entorno: la suma de las fases no coincide con dayLengthMinutes");
  for (const [id, r] of Object.entries(env.regions)) {
    if (!r.indoor && (!r.weather || Object.keys(r.weather).length === 0)) p.push(`entorno: la región exterior "${id}" necesita tabla de clima`);
    Object.keys(r.weather ?? {}).forEach((w) => WEATHERS.includes(w as Weather) || p.push(`entorno ${id}: clima desconocido "${w}"`));
  }

  for (const ps of passives.values()) {
    const e = ps.effect;
    if ((e.type === "contactStatus" || e.type === "statusImmunity") && !STATUSES.includes(e.status)) p.push(`pasiva ${ps.id}: estado inválido`);
    if (e.type === "onSwitchIn" && !STAGES.includes(e.stat)) p.push(`pasiva ${ps.id}: stat inválida`);
    if ((e.type === "damageDealt" || e.type === "damageTaken") && e.element && !elements.has(e.element)) p.push(`pasiva ${ps.id}: elemento "${e.element}" no existe`);
  }
  for (const sy of synergies.values()) {
    if (!elements.has(sy.first) || !elements.has(sy.second)) p.push(`sinergia ${sy.id}: elementos inexistentes`);
    if (sy.first === sy.second) p.push(`sinergia ${sy.id}: los dos elementos deben ser distintos`);
    if (sy.effect.status && !STATUSES.includes(sy.effect.status.status)) p.push(`sinergia ${sy.id}: estado inválido`);
    if (sy.effect.foeStat && !STAGES.includes(sy.effect.foeStat.stat)) p.push(`sinergia ${sy.id}: stat inválida`);
  }
  const pairs = new Set<string>();
  for (const sy of synergies.values()) {
    const key = `${sy.first}>${sy.second}`;
    if (pairs.has(key)) p.push(`sinergia ${sy.id}: par ${key} duplicado`);
    pairs.add(key);
  }
  const c = raw.combat;
  if (c.damage.divisor <= 0 || c.damage.varianceMin > c.damage.varianceMax) p.push("combate: fórmula de daño inválida (divisor > 0, varianceMin ≤ varianceMax)");
  if (c.critical.chance < 0 || c.critical.chance > 1) p.push("combate: probabilidad de crítico fuera de 0–1");
  if (c.stages.min >= 0 || c.stages.max <= 0) p.push("combate: los niveles de mejora deben incluir valores negativos y positivos");
  if (c.ether.start > c.ether.max) p.push("combate: el Éter inicial supera el máximo");
  raw.rewards.wild.drops.forEach((d) => items.has(d.item) || p.push(`recompensas: objeto "${d.item}" no existe`));
  for (const [id, f] of Object.entries(raw.pvp.formats)) {
    if (f.picks < 1 || f.picks > f.teamSize || f.teamSize > prog.partySize) p.push(`pvp ${id}: picks/teamSize inválidos`);
    f.bannedRarities.forEach((r) => rarities.has(r) || p.push(`pvp ${id}: rareza vetada "${r}" no existe`));
  }
  const leagueIds = [...raw.pvp.leagues.map((l) => l.id), raw.pvp.topLeague.id];
  leagueIds.forEach((l) => raw.pvp.seasonRewards[l] || p.push(`pvp: falta la recompensa de temporada de la liga "${l}"`));
  for (const [i, se] of raw.pvp.seasons.entries()) {
    if (!(Date.parse(se.end) > Date.parse(se.start))) p.push(`pvp: la temporada ${se.id} termina antes de empezar`);
    const next = raw.pvp.seasons[i + 1];
    if (next && Date.parse(next.start) < Date.parse(se.end)) p.push(`pvp: las temporadas ${se.id} y ${next.id} se solapan`);
  }

  if (!(prog.inventory.maxStack >= 1)) p.push("progresión: inventory.maxStack debe ser ≥ 1");
  for (const [id, n] of Object.entries(prog.newPlayer.items)) if (n > prog.inventory.maxStack) p.push(`progresión: el objeto inicial "${id}" supera maxStack`);
  const questsById = indexById(raw.quests.quests, "quests", p);
  const regions = new Set(Object.keys(raw.environment.regions));
  for (const [key, npc] of Object.entries(raw.quests.npcs)) if (!regions.has(npc.region)) p.push(`misiones: el NPC "${key}" está en una región inexistente`);
  for (const q of questsById.values()) {
    const w = `misión ${q.id}`;
    if (!q.title || q.objectives.length === 0) p.push(`${w}: necesita título y al menos un objetivo`);
    if (q.giver && !raw.quests.npcs[q.giver]) p.push(`${w}: NPC "${q.giver}" no registrado en quests.npcs`);
    if ((q.type === "daily" || q.type === "weekly") && (q.requires?.length || q.giver)) p.push(`${w}: las diarias/semanales no tienen requisitos ni NPC`);
    for (const r of q.requires ?? []) {
      const req = questsById.get(r);
      if (!req) p.push(`${w}: requiere "${r}", que no existe`);
      else if (req.type === "daily" || req.type === "weekly") p.push(`${w}: no puede requerir una misión periódica`);
    }
    for (const o of q.objectives) {
      if ("count" in o && !(Number.isInteger(o.count) && o.count >= 1)) p.push(`${w}: cantidad de objetivo inválida`);
      if ("species" in o) o.species?.forEach((sp) => species.has(sp) || p.push(`${w}: especie "${sp}" no existe`));
      if ("elements" in o) o.elements?.forEach((e) => elements.has(e) || p.push(`${w}: elemento "${e}" no existe`));
      if (o.type === "capture") checkConditions(w, o.conditions);
      if ((o.type === "defeat" && o.region && !regions.has(o.region)) || (o.type === "visit" && !regions.has(o.region))) p.push(`${w}: región inexistente`);
      if (o.type === "talk" && !raw.quests.npcs[o.npc]) p.push(`${w}: NPC "${o.npc}" no registrado`);
      if (o.type === "useItem" && !items.has(o.item)) p.push(`${w}: objeto "${o.item}" no existe`);
    }
    for (const [item, n] of Object.entries(q.rewards.items ?? {})) if (!items.has(item) || !(n >= 1)) p.push(`${w}: recompensa "${item}" inválida`);
    if ((q.rewards.shards ?? 0) < 0) p.push(`${w}: recompensa de Esquirlas negativa`);
  }
  // Ciclos de requisitos.
  const visiting = new Set<string>();
  const done = new Set<string>();
  const visit = (id: string): void => {
    if (done.has(id)) return;
    if (visiting.has(id)) {
      p.push(`misiones: ciclo de requisitos en "${id}"`);
      return;
    }
    visiting.add(id);
    questsById.get(id)?.requires?.forEach(visit);
    visiting.delete(id);
    done.add(id);
  };
  questsById.forEach((_, id) => visit(id));
  for (const t of ["daily", "weekly"] as const) {
    const pool = [...questsById.values()].filter((q) => q.type === t).length;
    const want = t === "daily" ? raw.quests.dailyCount : raw.quests.weeklyCount;
    if (pool < want) p.push(`misiones: la reserva de ${t} (${pool}) es menor que las que se asignan (${want})`);
  }

  prog.newPlayer.starters.forEach((s) => species.has(s) || p.push(`progresión: inicial "${s}" no existe`));
  Object.keys(prog.newPlayer.items).forEach((i) => items.has(i) || p.push(`progresión: objeto inicial "${i}" no existe`));

  if (p.length) throw new GameDataError(p);
  return {
    elements, elementRules: raw.elements.rules, rarities, natures, abilities, species, paths, items,
    progression: prog, encounters: raw.encounters, environment: env, preEvolution,
    combat: raw.combat, passives, synergies: [...synergies.values()], rewards: raw.rewards, pvp: raw.pvp,
    quests: raw.quests, questsById,
  };
}

/** Los archivos de /data tal cual (para herramientas o para enviarlos al cliente). */
export const rawGameData = {
  elements: elementsJson,
  rarities: raritiesJson,
  natures: naturesJson,
  abilities: abilitiesJson,
  species: speciesJson,
  paths: pathsJson,
  items: itemsJson,
  progression: progressionJson,
  encounters: encountersJson,
  environment: environmentJson,
  combat: combatJson,
  passives: passivesJson,
  synergies: synergiesJson,
  rewards: rewardsJson,
  pvp: pvpJson,
  quests: questsJson,
} as unknown as RawGameData;

let cached: GameData | null = null;

/** Datos por defecto del repositorio, validados una sola vez. */
export function defaultGameData(): GameData {
  return (cached ??= buildGameData(rawGameData));
}
