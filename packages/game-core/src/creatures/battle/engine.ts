import type { Rng } from "../../random/rng.js";
import type { AbilityDef, CombatConfig, ElementDef, ElementRules, PassiveDef, PassiveEffect, StageKey, StatBlock, StatusKind, SynergyDef } from "../defs.js";
import { effectiveness } from "../elements.js";

/**
 * Motor de combate por turnos. Puro y determinista (todo el azar sale del Rng
 * recibido) y sin dependencias gráficas: lo ejecuta el servidor, las pruebas y
 * el simulador de balance. Todos los números vienen de CombatConfig (datos).
 */

/** Valores por defecto equivalentes a data/combat.json (útiles en pruebas y herramientas). */
export const DEFAULT_COMBAT_CONFIG: CombatConfig = {
  damage: { levelMultiplier: 0.4, levelBase: 2, divisor: 50, flat: 2, minimum: 1, varianceMin: 0.92, varianceMax: 1 },
  critical: { chance: 0.05, multiplier: 1.5 },
  stages: { min: -3, max: 3, turns: 3, statBase: 2, accuracyBase: 3 },
  ether: { max: 100, start: 40, regen: 15 },
  status: {
    burn: { dotFraction: 0.06, physicalMultiplier: 0.75 },
    paralysis: { skipChance: 0.25, speedMultiplier: 0.7 },
    poison: { stepFraction: 0.04 },
    sleep: { minTurns: 1, maxTurns: 3 },
  },
  flee: { base: 0.5, perAttempt: 0.25, min: 0.2 },
  resonance: { turns: 2 },
  maxTurns: 200,
};

export interface BattleData {
  readonly abilities: ReadonlyMap<string, AbilityDef>;
  readonly elements: ReadonlyMap<string, ElementDef>;
  readonly elementRules: ElementRules;
  readonly passives: ReadonlyMap<string, PassiveDef>;
  readonly synergies: readonly SynergyDef[];
  readonly config: CombatConfig;
}

export interface StatusState {
  readonly kind: StatusKind;
  /** Turnos restantes (sueño) o contador de daño (veneno). */
  turns: number;
}

export interface BattleCreature {
  readonly uid: string;
  readonly speciesId: string;
  readonly name: string;
  readonly level: number;
  readonly elements: readonly string[];
  readonly stats: StatBlock;
  hp: number;
  ether: number;
  readonly abilities: readonly string[];
  readonly passive: string | null;
  status: StatusState | null;
  stages: Partial<Record<StageKey, { value: number; turns: number }>>;
  participated: boolean;
}

export interface BattleSide {
  readonly creatures: BattleCreature[];
  active: number;
  /**
   * Resonancia que dejó la última habilidad de daño de este bando (para combos).
   * Dura `resonance.turns` turnos DESPUÉS del turno en que se crea (`fresh`),
   * así que se puede cambiar de criatura y aprovecharla.
   */
  resonance?: { element: string; turns: number; fresh?: boolean } | null;
}

export type BattleAction = { kind: "ability"; abilityId: string } | { kind: "switch"; index: number } | { kind: "none" };

export type SideIndex = 0 | 1;

export type BattleEvent =
  | { t: "switch"; side: SideIndex; index: number; name: string }
  | { t: "ability"; side: SideIndex; abilityId: string; name: string; element: string; category: string }
  | { t: "cantMove"; side: SideIndex; reason: "sleep" | "paralysis" | "noEther" }
  | { t: "miss"; side: SideIndex; evaded: boolean }
  | { t: "damage"; side: SideIndex; amount: number; hp: number; effectiveness: number; crit: boolean }
  | { t: "status"; side: SideIndex; status: StatusKind }
  | { t: "immune"; side: SideIndex; status: StatusKind }
  | { t: "statusEnd"; side: SideIndex; status: StatusKind }
  | { t: "statusDamage"; side: SideIndex; status: StatusKind; amount: number; hp: number }
  | { t: "stat"; side: SideIndex; stat: StageKey; stages: number; value: number }
  | { t: "heal"; side: SideIndex; amount: number; hp: number }
  | { t: "passive"; side: SideIndex; passiveId: string; name: string }
  | { t: "resonance"; side: SideIndex; element: string }
  | { t: "combo"; side: SideIndex; synergyId: string; name: string }
  | { t: "buffsCleared"; side: SideIndex }
  | { t: "faint"; side: SideIndex };

// ------------------------------------------------------------------ utilidades

export const activeOf = (side: BattleSide): BattleCreature => {
  const c = side.creatures[side.active];
  if (!c) throw new Error("lado sin criatura activa");
  return c;
};

export const isDefeated = (side: BattleSide): boolean => side.creatures.every((c) => c.hp <= 0);
export const needsSwitch = (side: BattleSide): boolean => activeOf(side).hp <= 0 && !isDefeated(side);

/** Multiplicador de nivel de stat: (base+v)/base o base/(base−v). */
export const stageMultiplier = (v: number, base = 2): number => (v >= 0 ? (base + v) / base : base / (base - v));

const passiveOf = (c: BattleCreature, data: BattleData): PassiveEffect | null => (c.passive ? (data.passives.get(c.passive)?.effect ?? null) : null);

export function effectiveStat(c: BattleCreature, stat: Exclude<StageKey, "acc" | "eva">, config: CombatConfig): number {
  let value = c.stats[stat] * stageMultiplier(c.stages[stat]?.value ?? 0, config.stages.statBase);
  if (stat === "spd" && c.status?.kind === "paralysis") value *= config.status.paralysis.speedMultiplier;
  return value;
}

/** Probabilidad de acierto: precisión de la habilidad × nivel (Precisión del atacante − Evasión del defensor). */
export function hitChance(attacker: BattleCreature, defender: BattleCreature, ability: AbilityDef, config: CombatConfig): number {
  const { min, max, accuracyBase } = config.stages;
  const diff = Math.max(min, Math.min(max, (attacker.stages.acc?.value ?? 0) - (defender.stages.eva?.value ?? 0)));
  return Math.min(1, (ability.accuracy / 100) * stageMultiplier(diff, accuracyBase));
}

export function toBattleCreature(
  init: Omit<BattleCreature, "ether" | "status" | "stages" | "participated" | "passive"> & { status?: StatusState | null; passive?: string | null },
  config: CombatConfig,
): BattleCreature {
  return { ...init, passive: init.passive ?? null, ether: config.ether.start, status: init.status ?? null, stages: {}, participated: false };
}

export interface DamageResult {
  readonly amount: number;
  readonly eff: number;
  readonly crit: boolean;
  readonly passives: readonly { side: "attacker" | "defender"; id: string }[];
}

/**
 * Daño = ((nivel·levelMultiplier + levelBase) · poder · A/D) / divisor + flat
 *        × elemento × afinidad × crítico × varianza × pasivas × combo
 * A/D: Ataque/Defensa (físico) o Poder/Resistencia (Éter). Coeficientes en combat.json.
 */
export function computeDamage(attacker: BattleCreature, defender: BattleCreature, ability: AbilityDef, data: BattleData, rng: Rng, combo: SynergyDef | null = null): DamageResult {
  const cfg = data.config;
  const physical = ability.category === "physical";
  const triggered: { side: "attacker" | "defender"; id: string }[] = [];
  let a = effectiveStat(attacker, physical ? "atk" : "pow", cfg);
  if (physical && attacker.status?.kind === "burn") a *= cfg.status.burn.physicalMultiplier;
  const d = Math.max(1, effectiveStat(defender, physical ? "def" : "res", cfg) * (combo?.effect.defenseMultiplier ?? 1));
  const eff = effectiveness(ability.element, defender.elements, data.elements, data.elementRules);
  const affinity = attacker.elements.includes(ability.element) ? data.elementRules.affinity : 1;

  const atkPassive = passiveOf(attacker, data);
  const defPassive = passiveOf(defender, data);
  const critChance = cfg.critical.chance + (atkPassive?.type === "critBonus" ? atkPassive.amount : 0);
  const crit = rng.next() < critChance;
  const variance = cfg.damage.varianceMin + rng.next() * (cfg.damage.varianceMax - cfg.damage.varianceMin);

  let mod = 1;
  if (atkPassive?.type === "damageDealt" && matches(atkPassive, ability) && (atkPassive.hpBelow === undefined || attacker.hp / attacker.stats.hp < atkPassive.hpBelow)) {
    mod *= atkPassive.multiplier;
    triggered.push({ side: "attacker", id: attacker.passive! });
  }
  if (defPassive?.type === "damageTaken" && matches(defPassive, ability)) {
    mod *= defPassive.multiplier;
    triggered.push({ side: "defender", id: defender.passive! });
  }
  if (combo) {
    mod *= combo.effect.damageMultiplier ?? 1;
    if (atkPassive?.type === "comboBonus") {
      mod *= atkPassive.multiplier;
      triggered.push({ side: "attacker", id: attacker.passive! });
    }
  }
  const { levelMultiplier, levelBase, divisor, flat, minimum } = cfg.damage;
  const base = ((attacker.level * levelMultiplier + levelBase) * ability.power * (a / d)) / divisor + flat;
  const amount = Math.max(minimum, Math.floor(base * eff * affinity * (crit ? cfg.critical.multiplier : 1) * variance * mod));
  return { amount, eff, crit, passives: triggered };
}

function matches(p: { category?: "physical" | "ether"; element?: string }, ability: AbilityDef): boolean {
  return (!p.category || p.category === ability.category) && (!p.element || p.element === ability.element);
}

// ------------------------------------------------------------------ ciclo de combate

/** Efectos al empezar el combate (pasivas de entrada de las dos criaturas iniciales). */
export function battleStart(sides: [BattleSide, BattleSide], data: BattleData): BattleEvent[] {
  const events: BattleEvent[] = [];
  for (const s of [0, 1] as const) {
    sides[s].resonance ??= null;
    activeOf(sides[s]).participated = s === 0 ? true : activeOf(sides[s]).participated;
    switchInEffects(sides, s, data, events);
  }
  return events;
}

/**
 * Resuelve un turno completo y muta los lados. La validación de las acciones
 * (habilidad equipada, Éter, cambio legal) es responsabilidad del servidor.
 */
export function resolveTurn(sides: [BattleSide, BattleSide], actions: [BattleAction, BattleAction], data: BattleData, rng: Rng): BattleEvent[] {
  const events: BattleEvent[] = [];
  for (const side of turnOrder(sides, actions, data, rng)) {
    const action = actions[side];
    if (action.kind === "switch") {
      doSwitch(sides, side, action.index, data, events);
      continue;
    }
    const actor = activeOf(sides[side]);
    if (action.kind !== "ability" || actor.hp <= 0) continue;
    const foeSide = (1 - side) as SideIndex;
    if (activeOf(sides[foeSide]).hp <= 0) continue;
    useAbility(sides, side, action.abilityId, data, rng, events);
  }
  endOfTurn(sides, data, events);
  return events;
}

/** Cambio forzado tras un debilitamiento (sin consumir turno del rival). */
export function forcedSwitch(sides: [BattleSide, BattleSide], side: SideIndex, index: number, data: BattleData): BattleEvent[] {
  const events: BattleEvent[] = [];
  doSwitch(sides, side, index, data, events);
  return events;
}

/** Orden de actuación: cambios primero, luego prioridad de la habilidad, luego Velocidad efectiva; empate al azar. */
export function turnOrder(sides: [BattleSide, BattleSide], actions: [BattleAction, BattleAction], data: BattleData, rng: Rng): SideIndex[] {
  const key = (s: SideIndex): [number, number] => {
    const a = actions[s];
    if (a.kind === "switch") return [10, 0];
    const priority = a.kind === "ability" ? (data.abilities.get(a.abilityId)?.priority ?? 0) : -10;
    return [priority, effectiveStat(activeOf(sides[s]), "spd", data.config)];
  };
  const [p0, s0] = key(0);
  const [p1, s1] = key(1);
  if (p0 !== p1) return p0 > p1 ? [0, 1] : [1, 0];
  if (s0 !== s1) return s0 > s1 ? [0, 1] : [1, 0];
  return rng.next() < 0.5 ? [0, 1] : [1, 0];
}

function doSwitch(sides: [BattleSide, BattleSide], side: SideIndex, index: number, data: BattleData, events: BattleEvent[]): void {
  const s = sides[side];
  const outgoing = activeOf(s);
  outgoing.stages = {}; // las mejoras no se conservan al retirarse
  s.active = index;
  const incoming = activeOf(s);
  incoming.participated = true;
  events.push({ t: "switch", side, index, name: incoming.name });
  switchInEffects(sides, side, data, events);
}

function switchInEffects(sides: [BattleSide, BattleSide], side: SideIndex, data: BattleData, events: BattleEvent[]): void {
  const c = activeOf(sides[side]);
  const p = passiveOf(c, data);
  if (p?.type !== "onSwitchIn") return;
  const targetSide = p.target === "self" ? side : ((1 - side) as SideIndex);
  const target = activeOf(sides[targetSide]);
  if (target.hp <= 0) return;
  events.push({ t: "passive", side, passiveId: c.passive!, name: data.passives.get(c.passive!)!.name });
  changeStage(target, targetSide, p.stat, p.stages, data.config, events);
}

function changeStage(target: BattleCreature, side: SideIndex, stat: StageKey, stages: number, cfg: CombatConfig, events: BattleEvent[]): void {
  const current = target.stages[stat]?.value ?? 0;
  const value = Math.max(cfg.stages.min, Math.min(cfg.stages.max, current + stages));
  target.stages[stat] = { value, turns: cfg.stages.turns };
  events.push({ t: "stat", side, stat, stages, value });
}

function inflictStatus(target: BattleCreature, side: SideIndex, status: StatusKind, data: BattleData, rng: Rng, events: BattleEvent[]): void {
  if (target.hp <= 0 || target.status) return;
  const p = passiveOf(target, data);
  if (p?.type === "statusImmunity" && p.status === status) {
    events.push({ t: "passive", side, passiveId: target.passive!, name: data.passives.get(target.passive!)!.name });
    events.push({ t: "immune", side, status });
    return;
  }
  const { minTurns, maxTurns } = data.config.status.sleep;
  target.status = { kind: status, turns: status === "sleep" ? rng.int(minTurns, maxTurns) : status === "poison" ? 1 : 0 };
  events.push({ t: "status", side, status });
}

function useAbility(sides: [BattleSide, BattleSide], side: SideIndex, abilityId: string, data: BattleData, rng: Rng, events: BattleEvent[]): void {
  const cfg = data.config;
  const actor = activeOf(sides[side]);
  const foeSide = (1 - side) as SideIndex;
  const foe = activeOf(sides[foeSide]);
  const ability = data.abilities.get(abilityId);
  if (!ability) return;

  if (actor.status?.kind === "sleep") {
    if (actor.status.turns > 0) {
      actor.status.turns--;
      events.push({ t: "cantMove", side, reason: "sleep" });
      return;
    }
    events.push({ t: "statusEnd", side, status: "sleep" });
    actor.status = null;
  }
  if (actor.status?.kind === "paralysis" && rng.next() < cfg.status.paralysis.skipChance) {
    events.push({ t: "cantMove", side, reason: "paralysis" });
    return;
  }
  if (actor.ether < ability.etherCost) {
    events.push({ t: "cantMove", side, reason: "noEther" });
    return;
  }
  actor.ether -= ability.etherCost;
  actor.participated = true;
  events.push({ t: "ability", side, abilityId, name: ability.name, element: ability.element, category: ability.category });

  // Las habilidades de estado sobre uno mismo no pueden fallar ni ser evadidas.
  const targetsFoe = ability.category !== "status" || ability.effects.some((e) => e.type === "status" || (e.type === "stat" && e.target === "foe"));
  if (targetsFoe && rng.next() >= hitChance(actor, foe, ability, cfg)) {
    events.push({ t: "miss", side, evaded: (foe.stages.eva?.value ?? 0) > 0 });
    return;
  }

  const sideState = sides[side];
  const damaging = ability.category !== "status" && ability.power > 0;
  let combo: SynergyDef | null = null;
  if (damaging && sideState.resonance && sideState.resonance.element !== ability.element) {
    combo = data.synergies.find((s) => s.first === sideState.resonance!.element && s.second === ability.element) ?? null;
  }
  if (combo) {
    events.push({ t: "combo", side, synergyId: combo.id, name: combo.name });
    sideState.resonance = null;
  }

  if (damaging) {
    const { amount, eff, crit, passives } = computeDamage(actor, foe, ability, data, rng, combo);
    for (const p of passives) {
      const owner = p.side === "attacker" ? side : foeSide;
      events.push({ t: "passive", side: owner, passiveId: p.id, name: data.passives.get(p.id)!.name });
    }
    foe.hp = Math.max(0, foe.hp - amount);
    events.push({ t: "damage", side: foeSide, amount, hp: foe.hp, effectiveness: eff, crit });
    if (foe.hp === 0) events.push({ t: "faint", side: foeSide });
    // Pasiva de contacto del defensor contra ataques físicos.
    const defPassive = passiveOf(foe, data);
    if (ability.category === "physical" && defPassive?.type === "contactStatus" && !actor.status && rng.next() < defPassive.chance) {
      events.push({ t: "passive", side: foeSide, passiveId: foe.passive!, name: data.passives.get(foe.passive!)!.name });
      inflictStatus(actor, side, defPassive.status, data, rng, events);
    }
    if (!combo) {
      sideState.resonance = { element: ability.element, turns: cfg.resonance.turns, fresh: true };
      events.push({ t: "resonance", side, element: ability.element });
    }
  }

  if (combo) {
    const e = combo.effect;
    if (e.status && foe.hp > 0 && rng.next() < e.status.chance) inflictStatus(foe, foeSide, e.status.status, data, rng, events);
    if (e.healFraction) heal(actor, side, e.healFraction, events);
    if (e.foeStat && foe.hp > 0) changeStage(foe, foeSide, e.foeStat.stat, e.foeStat.stages, cfg, events);
    if (e.clearFoeBuffs && foe.hp > 0) {
      for (const [k, v] of Object.entries(foe.stages)) if (v && v.value > 0) delete foe.stages[k as StageKey];
      events.push({ t: "buffsCleared", side: foeSide });
    }
  }

  for (const effect of ability.effects) {
    if (effect.type === "heal") {
      heal(actor, side, effect.fraction, events);
      continue;
    }
    if (rng.next() >= effect.chance) continue;
    if (effect.type === "status") inflictStatus(foe, foeSide, effect.status, data, rng, events);
    else {
      const target = effect.target === "self" ? actor : foe;
      if (target.hp > 0) changeStage(target, effect.target === "self" ? side : foeSide, effect.stat, effect.stages, cfg, events);
    }
  }
}

function heal(c: BattleCreature, side: SideIndex, fraction: number, events: BattleEvent[]): void {
  const amount = Math.min(c.stats.hp - c.hp, Math.floor(c.stats.hp * fraction));
  if (amount <= 0 || c.hp <= 0) return;
  c.hp += amount;
  events.push({ t: "heal", side, amount, hp: c.hp });
}

function endOfTurn(sides: [BattleSide, BattleSide], data: BattleData, events: BattleEvent[]): void {
  const cfg = data.config;
  for (const side of [0, 1] as const) {
    const s = sides[side];
    if (s.resonance) {
      if (s.resonance.fresh) s.resonance.fresh = false;
      else if (--s.resonance.turns <= 0) s.resonance = null;
    }
    const c = activeOf(s);
    if (c.hp <= 0) continue;
    if (c.status?.kind === "burn" || c.status?.kind === "poison") {
      const fraction = c.status.kind === "burn" ? cfg.status.burn.dotFraction : cfg.status.poison.stepFraction * c.status.turns;
      const amount = Math.max(1, Math.floor(c.stats.hp * fraction));
      c.hp = Math.max(0, c.hp - amount);
      if (c.status.kind === "poison") c.status.turns++;
      events.push({ t: "statusDamage", side, status: c.status.kind, amount, hp: c.hp });
      if (c.hp === 0) {
        events.push({ t: "faint", side });
        continue;
      }
    }
    const p = passiveOf(c, data);
    if (p?.type === "endOfTurnHeal" && c.hp < c.stats.hp) {
      events.push({ t: "passive", side, passiveId: c.passive!, name: data.passives.get(c.passive!)!.name });
      heal(c, side, p.fraction, events);
    }
    c.ether = Math.min(cfg.ether.max, c.ether + cfg.ether.regen + (p?.type === "etherRegen" ? p.amount : 0));
    for (const [stat, stage] of Object.entries(c.stages)) {
      if (!stage) continue;
      stage.turns--;
      if (stage.turns <= 0) delete c.stages[stat as StageKey];
    }
  }
}
