import type { Rng } from "../../random/rng.js";
import { effectiveness } from "../elements.js";
import { activeOf, hitChance, type BattleAction, type BattleCreature, type BattleData, type BattleSide } from "./engine.js";

/** Estrategia de decisión para un bando (criaturas salvajes, simulador, turnos agotados en PvP). */
export type BattleAi = (self: BattleSide, foe: BattleSide, data: BattleData, rng: Rng) => BattleAction;

/** Valor esperado aproximado de una habilidad contra el rival activo. */
export function abilityScore(self: BattleCreature, foe: BattleCreature, abilityId: string, data: BattleData): number {
  const a = data.abilities.get(abilityId);
  if (!a || a.etherCost > self.ether) return -1;
  const hit = hitChance(self, foe, a, data.config);
  if (a.category === "status") {
    const inflicts = a.effects.some((e) => e.type === "status");
    const heals = a.effects.some((e) => e.type === "heal");
    const buffs = a.effects.some((e) => e.type === "stat");
    if (inflicts) return foe.status ? 1 : 40 * hit;
    if (heals) return self.hp < self.stats.hp * 0.5 ? 60 : 3;
    return buffs ? 20 * hit : 1;
  }
  const affinity = self.elements.includes(a.element) ? data.elementRules.affinity : 1;
  return a.power * effectiveness(a.element, foe.elements, data.elements, data.elementRules) * affinity * hit;
}

/** IA ponderada: elige al azar con peso proporcional al valor esperado (criaturas salvajes). */
export const weightedAi: BattleAi = (selfSide, foeSide, data, rng) => {
  const self = activeOf(selfSide);
  const foe = activeOf(foeSide);
  const options = self.abilities.map((id) => ({ id, w: abilityScore(self, foe, id, data) })).filter((o) => o.w >= 0);
  if (options.length === 0) return { kind: "none" };
  const total = options.reduce((s, o) => s + Math.max(1, o.w), 0);
  let roll = rng.next() * total;
  for (const o of options) {
    roll -= Math.max(1, o.w);
    if (roll <= 0) return { kind: "ability", abilityId: o.id };
  }
  return { kind: "ability", abilityId: options[options.length - 1]!.id };
};

/**
 * IA voraz: la mejor habilidad por valor esperado y, si el emparejamiento es
 * muy malo, cambia a una criatura con ventaja clara. Pensada para simular
 * jugadores competentes en el balance.
 */
export const greedyAi: BattleAi = (selfSide, foeSide, data) => {
  const self = activeOf(selfSide);
  const foe = activeOf(foeSide);
  const best = (c: BattleCreature) => Math.max(-1, ...c.abilities.map((id) => abilityScore(c, foe, id, data)));
  const current = best(self);
  const bench = selfSide.creatures
    .map((c, index) => ({ c, index, score: best(c) }))
    .filter((x) => x.index !== selfSide.active && x.c.hp > x.c.stats.hp * 0.5);
  const better = bench.sort((a, b) => b.score - a.score)[0];
  if (better && better.score > current * 2 && current < 50) return { kind: "switch", index: better.index };
  let pick: string | null = null;
  let top = -1;
  for (const id of self.abilities) {
    const s = abilityScore(self, foe, id, data);
    if (s > top) [top, pick] = [s, id];
  }
  return pick ? { kind: "ability", abilityId: pick } : { kind: "none" };
};

/** IA aleatoria: cualquier habilidad pagable (línea base para el balance). */
export const randomAi: BattleAi = (selfSide, _foe, data, rng) => {
  const self = activeOf(selfSide);
  const usable = self.abilities.filter((id) => (data.abilities.get(id)?.etherCost ?? 999) <= self.ether);
  return usable.length ? { kind: "ability", abilityId: rng.pick(usable) } : { kind: "none" };
};

/** Primera criatura sana distinta de la activa (cambio forzado por defecto). */
export function firstHealthy(side: BattleSide): number {
  return side.creatures.findIndex((c, i) => i !== side.active && c.hp > 0);
}
