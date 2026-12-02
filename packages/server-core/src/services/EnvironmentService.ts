import type { TimeOfDay, Weather, WorldContext } from "@aetherbound/game-core";
import type { EnvironmentConfig } from "@aetherbound/game-data";
import { GameError } from "../errors.js";

export interface EnvironmentView extends WorldContext {
  readonly region: string;
  readonly indoor: boolean;
  readonly minutesIntoDay: number;
  readonly nextPhaseInMinutes: number;
}

/**
 * Hora del día y clima. Derivados del reloj del servidor de forma determinista:
 * todos los jugadores de una región ven lo mismo, y no hay estado que guardar.
 */
export class EnvironmentService {
  private override: Partial<WorldContext> = {};

  constructor(
    private readonly config: EnvironmentConfig,
    private readonly now: () => number,
  ) {}

  context(region: string): EnvironmentView {
    const r = this.config.regions[region];
    if (!r) throw new GameError("NOT_FOUND", `región desconocida "${region}"`);
    const minutes = (this.now() / 60000) % this.config.dayLengthMinutes;
    let acc = 0;
    let timeOfDay: TimeOfDay = this.config.phases[0]!.id;
    let next = 0;
    for (const phase of this.config.phases) {
      if (minutes < acc + phase.minutes) {
        timeOfDay = phase.id;
        next = acc + phase.minutes - minutes;
        break;
      }
      acc += phase.minutes;
    }
    const weather = r.indoor ? "none" : this.weatherFor(region, r.weatherSlotMinutes ?? 30, r.weather ?? { clear: 1 });
    return {
      region,
      indoor: r.indoor,
      timeOfDay: this.override.timeOfDay ?? timeOfDay,
      weather: r.indoor ? "none" : (this.override.weather ?? weather),
      minutesIntoDay: minutes,
      nextPhaseInMinutes: next,
    };
  }

  /** Solo para desarrollo y pruebas (el GameServer lo protege con allowDebug). */
  setOverride(override: Partial<WorldContext>): void {
    this.override = { ...override };
  }

  private weatherFor(region: string, slotMinutes: number, table: Readonly<Partial<Record<Weather, number>>>): Weather {
    const slot = Math.floor(this.now() / 60000 / slotMinutes);
    let h = 2166136261;
    for (const ch of `${region}:${slot}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    const entries = Object.entries(table) as [Weather, number][];
    const total = entries.reduce((s, [, w]) => s + w, 0);
    let roll = ((h >>> 0) / 4294967296) * total;
    for (const [w, weight] of entries) {
      roll -= weight;
      if (roll < 0) return w;
    }
    return entries[0]?.[0] ?? "clear";
  }
}
