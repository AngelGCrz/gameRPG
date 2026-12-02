import type { ElementDef, ElementRules } from "./defs.js";

/**
 * Multiplicador elemental de un ataque contra un defensor de 1–2 elementos.
 * Ventaja ×strong; si el elemento defensor es fuerte contra el atacante, ×weak.
 * El producto se limita a [min, max] (sin inmunidades, tope ×2 del GDD).
 */
export function effectiveness(attack: string, defender: readonly string[], elements: ReadonlyMap<string, ElementDef>, rules: ElementRules): number {
  const atk = elements.get(attack);
  let m = 1;
  for (const d of defender) {
    if (atk?.strongAgainst.includes(d)) m *= rules.strong;
    else if (elements.get(d)?.strongAgainst.includes(attack)) m *= rules.weak;
  }
  return Math.min(rules.max, Math.max(rules.min, m));
}
