import type { Rng } from "../../random/rng.js";
import type { BattleAi } from "./ai.js";
import { firstHealthy } from "./ai.js";
import { battleStart, forcedSwitch, isDefeated, needsSwitch, resolveTurn, type BattleData, type BattleEvent, type BattleSide } from "./engine.js";

export interface SimulationResult {
  readonly winner: 0 | 1 | null;
  readonly turns: number;
  readonly events: readonly BattleEvent[];
}

/**
 * Combate completo sin intervención humana: lo usan el simulador de balance y
 * las pruebas. Muta los lados recibidos (pásale copias si los reutilizas).
 */
export function simulateBattle(sides: [BattleSide, BattleSide], data: BattleData, rng: Rng, ai: readonly [BattleAi, BattleAi]): SimulationResult {
  const events: BattleEvent[] = [...battleStart(sides, data)];
  let turns = 0;
  while (turns < data.config.maxTurns) {
    if (isDefeated(sides[0]) || isDefeated(sides[1])) break;
    for (const s of [0, 1] as const) if (needsSwitch(sides[s])) events.push(...forcedSwitch(sides, s, firstHealthy(sides[s]), data));
    turns++;
    events.push(...resolveTurn(sides, [ai[0](sides[0], sides[1], data, rng), ai[1](sides[1], sides[0], data, rng)], data, rng));
  }
  const d0 = isDefeated(sides[0]);
  const d1 = isDefeated(sides[1]);
  return { winner: d0 === d1 ? null : d1 ? 0 : 1, turns, events };
}
