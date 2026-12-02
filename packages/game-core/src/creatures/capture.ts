import { conditionsMet, type WorldContext } from "./conditions.js";
import type { ItemDef, StatusKind } from "./defs.js";

export const STATUS_CAPTURE_BONUS: Readonly<Record<StatusKind, number>> = { sleep: 2, paralysis: 1.5, burn: 1.5, poison: 1.5 };
export const MAX_CAPTURE_CHANCE = 0.98;

export interface CaptureInput {
  readonly catchBase: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly status: StatusKind | null;
  readonly sealMultiplier: number;
  /** Multiplicador del minijuego de Sintonía, 0,8–1,5. */
  readonly syncMultiplier: number;
  /** Intentos fallidos previos sobre esta especie (cada uno +5 %, máx. +25 %). */
  readonly failedAttempts: number;
}

/** P = base × (1,5 − vida%) × estado × sello × sintonía × (1 + bonus por intentos), en [0, 0,98]. */
export function captureChance(i: CaptureInput): number {
  const hpRatio = i.maxHp > 0 ? Math.min(1, Math.max(0, i.hp / i.maxHp)) : 1;
  const statusMult = i.status ? STATUS_CAPTURE_BONUS[i.status] : 1;
  const pity = 1 + Math.min(0.25, 0.05 * Math.max(0, i.failedAttempts));
  const p = i.catchBase * (1.5 - hpRatio) * statusMult * i.sealMultiplier * i.syncMultiplier * pity;
  return Math.min(MAX_CAPTURE_CHANCE, Math.max(0, p));
}

/** Multiplicador efectivo de un sello según el objetivo y el mundo (bonos de datos). */
export function sealMultiplier(seal: ItemDef, targetElements: readonly string[], ctx: WorldContext): number {
  if (seal.category !== "seal") return 0;
  let best = seal.multiplier;
  for (const bonus of seal.bonuses) {
    const elementOk = !bonus.targetElements?.length || bonus.targetElements.some((e) => targetElements.includes(e));
    if (elementOk && conditionsMet(bonus, ctx)) best = Math.max(best, bonus.multiplier);
  }
  return best;
}

/** Puntúa la Sintonía: error ≤ 80 ms = perfecto, ≤ 180 ms = bueno. Devuelve 0,8–1,5. */
export function syncMultiplier(targetsMs: readonly number[], pressesMs: readonly number[]): number {
  if (targetsMs.length === 0) return 1;
  let score = 0;
  for (const target of targetsMs) {
    const best = Math.min(...pressesMs.map((p) => Math.abs(p - target)), Number.POSITIVE_INFINITY);
    score += best <= 80 ? 1 : best <= 180 ? 0.6 : 0;
  }
  return 0.8 + 0.7 * (score / targetsMs.length);
}

/**
 * Resuelve la captura con 3 comprobaciones (las "sacudidas" del sello).
 * Cada una supera con p^(1/3), así la probabilidad total es p y la animación
 * puede mostrar cuántas sacudidas aguantó.
 */
export function rollCapture(chance: number, random: () => number): { success: boolean; shakes: number } {
  const perShake = Math.cbrt(chance);
  let shakes = 0;
  while (shakes < 3 && random() < perShake) shakes++;
  return { success: shakes === 3, shakes };
}
