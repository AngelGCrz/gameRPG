import { STAT_KEYS, evolutionBlockers, xpForLevel, type BattleCreature, type BattleSide, type CreatureInstance, type EvolutionBlocker, type StageKey, type StatBlock, type StatusKind, type WorldContext } from "@aetherbound/game-core";
import type { GameData } from "@aetherbound/game-data";
import { traitOf } from "./combat.js";
import { statsOf } from "./services/CreatureFactory.js";
import type { BattleRecord, PlayerRecord } from "./store/Store.js";

export interface AbilityView {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly element: string;
  readonly category: string;
  readonly power: number;
  readonly accuracy: number;
  readonly etherCost: number;
}

export interface EvolutionOptionView {
  readonly to: string;
  readonly toName: string;
  readonly ready: boolean;
  readonly missing: readonly EvolutionBlocker[];
  readonly requirement: string;
}

/** Vista completa de un ejemplar propio. Las stats se calculan aquí, en el servidor. */
export interface CreatureView {
  readonly id: string;
  readonly speciesId: string;
  readonly speciesName: string;
  readonly nickname: string | null;
  readonly displayName: string;
  readonly elements: readonly string[];
  readonly rarity: string;
  readonly level: number;
  readonly xp: number;
  readonly xpLevelStart: number;
  readonly xpNextLevel: number | null;
  readonly hp: number;
  readonly stats: StatBlock;
  readonly potential: StatBlock;
  readonly nature: { readonly id: string; readonly name: string; readonly up: string | null; readonly down: string | null };
  readonly learned: readonly AbilityView[];
  readonly equipped: readonly string[];
  readonly path: { readonly id: string; readonly name: string } | null;
  readonly availablePaths: readonly { readonly id: string; readonly name: string; readonly description: string }[];
  readonly canChoosePath: boolean;
  readonly evolutions: readonly EvolutionOptionView[];
  readonly bond: number;
  readonly passive: PassiveView | null;
  readonly variant: CreatureInstance["variant"];
  readonly specialRarity: CreatureInstance["specialRarity"];
  readonly caughtAt: string;
  readonly caughtLevel: number;
  readonly origin: CreatureInstance["origin"];
  readonly favorite: boolean;
  readonly location: "party" | "storage";
}

export interface PassiveView {
  readonly id: string;
  readonly name: string;
  readonly description: string;
}

export function passiveView(data: GameData, id: string | null): PassiveView | null {
  const p = id ? data.passives.get(id) : undefined;
  return p ? { id: p.id, name: p.name, description: p.description } : null;
}

export type StagesView = Readonly<Partial<Record<StageKey, number>>>;

const stagesOf = (c: BattleCreature): StagesView => Object.fromEntries(Object.entries(c.stages).filter(([, v]) => v && v.value !== 0).map(([k, v]) => [k, v!.value]));

export function abilityView(data: GameData, id: string): AbilityView {
  const a = data.abilities.get(id)!;
  return { id: a.id, name: a.name, description: a.description, element: a.element, category: a.category, power: a.power, accuracy: a.accuracy, etherCost: a.etherCost };
}

export function describeEvolution(data: GameData, evo: { minLevel?: number; item?: string; minBond?: number; conditions?: { timeOfDay?: readonly string[]; weather?: readonly string[] } }): string {
  const parts: string[] = [];
  if (evo.minLevel !== undefined) parts.push(`nivel ${evo.minLevel}`);
  if (evo.item) parts.push(`usar ${data.items.get(evo.item)?.name ?? evo.item}`);
  if (evo.minBond !== undefined) parts.push(`vínculo ${evo.minBond}`);
  const t: Record<string, string> = { dawn: "amanecer", day: "día", dusk: "atardecer", night: "noche" };
  const w: Record<string, string> = { clear: "despejado", rain: "lluvia", storm: "tormenta", fog: "niebla", snow: "nieve", heat: "calor", none: "interior" };
  if (evo.conditions?.timeOfDay?.length) parts.push(`de ${evo.conditions.timeOfDay.map((x) => t[x] ?? x).join("/")}`);
  if (evo.conditions?.weather?.length) parts.push(`con ${evo.conditions.weather.map((x) => w[x] ?? x).join("/")}`);
  return parts.join(", ");
}

export function creatureView(data: GameData, c: CreatureInstance, player: PlayerRecord, ctx: WorldContext): CreatureView {
  const species = data.species.get(c.speciesId)!;
  const nature = data.natures.get(c.natureId)!;
  const prog = data.progression;
  const heldItems = new Set(Object.entries(player.items).filter(([, n]) => n > 0).map(([id]) => id));
  const evolutions = species.evolutions.map((evo) => {
    const missing = evolutionBlockers(c, evo, { ...ctx, heldItems });
    return { to: evo.to, toName: data.species.get(evo.to)?.name ?? evo.to, ready: missing.length === 0, missing, requirement: describeEvolution(data, evo) };
  });
  // Varias rutas al mismo destino: se muestra una sola (la lista o la más cercana).
  const byTarget = new Map<string, EvolutionOptionView>();
  for (const e of evolutions) {
    const prev = byTarget.get(e.to);
    if (!prev || (e.ready && !prev.ready) || (!prev.ready && e.missing.length < prev.missing.length)) byTarget.set(e.to, e);
  }
  return {
    id: c.id,
    speciesId: c.speciesId,
    speciesName: species.name,
    nickname: c.nickname,
    displayName: c.nickname ?? species.name,
    elements: species.elements,
    rarity: species.rarity,
    level: c.level,
    xp: c.xp,
    xpLevelStart: xpForLevel(c.level, species.xpGroup, prog),
    xpNextLevel: c.level >= prog.levelCap ? null : xpForLevel(c.level + 1, species.xpGroup, prog),
    hp: c.hp,
    stats: statsOf(data, c),
    potential: c.potential,
    nature: { id: nature.id, name: nature.name, up: nature.up, down: nature.down },
    learned: c.learned.map((id) => abilityView(data, id)),
    equipped: c.equipped,
    path: c.pathId ? { id: c.pathId, name: data.paths.get(c.pathId)!.name } : null,
    availablePaths: species.paths.map((id) => {
      const p = data.paths.get(id)!;
      return { id: p.id, name: p.name, description: p.description };
    }),
    canChoosePath: c.level >= prog.pathUnlockLevel && species.paths.length > 0,
    evolutions: [...byTarget.values()],
    bond: c.bond,
    passive: passiveView(data, traitOf(data, c)),
    variant: c.variant,
    specialRarity: c.specialRarity,
    caughtAt: c.caughtAt,
    caughtLevel: c.caughtLevel,
    origin: c.origin,
    favorite: c.favorite,
    location: player.party.includes(c.id) ? "party" : "storage",
  };
}

export interface BattleCreatureView {
  readonly uid: string;
  readonly speciesId: string;
  readonly name: string;
  readonly level: number;
  readonly elements: readonly string[];
  readonly hp: number;
  readonly maxHp: number;
  readonly ether: number;
  readonly status: StatusKind | null;
  readonly abilities: readonly AbilityView[];
  readonly variant: CreatureInstance["variant"];
  readonly stages: StagesView;
  readonly passive: PassiveView | null;
}

/** Lo que ve el jugador de la criatura salvaje: sin potencial, naturaleza ni habilidades. */
export interface WildBattleView {
  readonly speciesId: string;
  readonly name: string;
  readonly level: number;
  readonly elements: readonly string[];
  readonly rarity: string;
  readonly hpRatio: number;
  readonly status: StatusKind | null;
  readonly variant: CreatureInstance["variant"];
  readonly caughtBefore: boolean;
  readonly stages: StagesView;
  /** null hasta que la pasiva se activa en combate. */
  readonly passive: PassiveView | null;
}

export interface BattleView {
  readonly id: string;
  readonly turn: number;
  readonly status: BattleRecord["status"];
  readonly outcome: BattleRecord["outcome"];
  readonly party: readonly BattleCreatureView[];
  readonly activeIndex: number;
  readonly wild: WildBattleView;
  readonly items: Readonly<Record<string, number>>;
  readonly challenge: { readonly attemptId: string; readonly sealId: string; readonly pulsesMs: readonly number[] } | null;
  /** Resonancia activa de cada bando (para anunciar posibles combos). */
  readonly resonance: { readonly player: string | null; readonly wild: string | null };
}

export function battleView(data: GameData, b: BattleRecord, player: PlayerRecord, variants: { party: Map<string, CreatureInstance["variant"]>; wild: CreatureInstance["variant"] }): BattleView {
  const [mine, theirs] = b.sides as [BattleSide, BattleSide];
  const wild = theirs.creatures[0]!;
  const usable = Object.fromEntries(
    Object.entries(player.items).filter(([id, n]) => n > 0 && ["seal", "heal"].includes(data.items.get(id)?.category ?? "")),
  );
  return {
    id: b.id,
    turn: b.turn,
    status: b.status,
    outcome: b.outcome,
    activeIndex: mine.active,
    party: mine.creatures.map((c) => ({
      uid: c.uid, speciesId: c.speciesId, name: c.name, level: c.level, elements: c.elements, hp: c.hp, maxHp: c.stats.hp,
      ether: c.ether, status: c.status?.kind ?? null, abilities: c.abilities.map((id) => abilityView(data, id)), variant: variants.party.get(c.uid) ?? "normal",
      stages: stagesOf(c), passive: passiveView(data, c.passive),
    })),
    wild: {
      speciesId: wild.speciesId, name: wild.name, level: wild.level, elements: wild.elements, rarity: data.species.get(wild.speciesId)!.rarity,
      hpRatio: wild.hp / wild.stats.hp, status: wild.status?.kind ?? null, variant: variants.wild, caughtBefore: !!player.codex.caught[wild.speciesId],
      stages: stagesOf(wild), passive: b.wildPassiveRevealed ? passiveView(data, wild.passive) : null,
    },
    items: usable,
    challenge: b.challenge ? { attemptId: b.challenge.attemptId, sealId: b.challenge.sealId, pulsesMs: b.challenge.pulsesMs } : null,
    resonance: { player: mine.resonance?.element ?? null, wild: theirs.resonance?.element ?? null },
  };
}

export const statKeys = STAT_KEYS;
