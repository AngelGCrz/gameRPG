import type { TimeOfDay, Weather, WorldConditions } from "./defs.js";

export interface WorldContext {
  readonly timeOfDay: TimeOfDay;
  readonly weather: Weather;
}

/** ¿Se cumplen las condiciones de mundo? Una lista vacía o ausente no restringe. */
export function conditionsMet(conditions: WorldConditions | undefined, ctx: WorldContext): boolean {
  if (!conditions) return true;
  if (conditions.timeOfDay?.length && !conditions.timeOfDay.includes(ctx.timeOfDay)) return false;
  if (conditions.weather?.length && !conditions.weather.includes(ctx.weather)) return false;
  return true;
}
