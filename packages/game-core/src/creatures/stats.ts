import { STAT_KEYS, type NatureDef, type PathDef, type StatBlock, type StatKey } from "./defs.js";

/**
 * Stats finales de un ejemplar. Nunca se guardan: se recalculan siempre desde
 * especie + nivel + potencial + naturaleza + senda (no hay stats "editables").
 *   HP   = ⌊(2·base·L/100 + L + 10) · (1 + 0,02·pot) · senda⌋
 *   otra = ⌊(2·base·L/100 + 5) · (1 + 0,02·pot) · naturaleza · senda⌋
 */
export function computeStats(base: StatBlock, level: number, potential: StatBlock, nature: NatureDef | undefined, path?: PathDef | null): StatBlock {
  const out = {} as Record<StatKey, number>;
  for (const key of STAT_KEYS) {
    const pot = 1 + 0.02 * (potential[key] ?? 0);
    const pathMod = path?.statModifiers[key] ?? 1;
    if (key === "hp") {
      out.hp = Math.floor(((2 * base.hp * level) / 100 + level + 10) * pot * pathMod);
    } else {
      const nat = nature?.up === key ? 1.1 : nature?.down === key ? 0.9 : 1;
      out[key] = Math.floor(((2 * base[key] * level) / 100 + 5) * pot * nat * pathMod);
    }
  }
  return out;
}

export const statTotal = (s: StatBlock): number => STAT_KEYS.reduce((sum, k) => sum + s[k], 0);
