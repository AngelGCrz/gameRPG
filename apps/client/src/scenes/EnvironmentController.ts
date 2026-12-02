import type { TimeOfDay, Weather } from "@aetherbound/game-core";
import type { EnvironmentView } from "@aetherbound/server-core";
import type { Container } from "pixi.js";
import type { GameEventBus } from "../core/events";
import type { GameClient } from "../services/GameClient";

const TINTS: Record<TimeOfDay, number> = { dawn: 0xffe2d0, day: 0xffffff, dusk: 0xffc49a, night: 0x8f9bd0 };
const WEATHER_TINT: Partial<Record<Weather, number>> = { rain: 0xc8d2e0, storm: 0xa8b0c8, fog: 0xdde3e8 };
const REFRESH_MS = 20_000;

/**
 * Consulta al servidor la hora del día y el clima de la región actual y los
 * refleja en el mundo (tinte) y en la interfaz (evento environment:changed).
 */
export class EnvironmentController {
  private region: string | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  current: EnvironmentView | null = null;

  constructor(
    private readonly client: GameClient,
    private readonly bus: GameEventBus,
    private readonly worldRoot: Container,
  ) {}

  setRegion(region: string): void {
    this.region = region;
    void this.refresh();
    if (!this.timer) this.timer = setInterval(() => void this.refresh(), REFRESH_MS);
  }

  async refresh(): Promise<void> {
    if (!this.region) return;
    try {
      const env = await this.client.environment(this.region);
      this.current = env;
      this.worldRoot.tint = env.indoor ? 0xffffff : multiply(TINTS[env.timeOfDay], WEATHER_TINT[env.weather] ?? 0xffffff);
      this.bus.emit("environment:changed", env);
    } catch (error) {
      console.warn("[entorno] no disponible", error);
    }
  }

  /** Solo con ?debug: avanza la hora o el clima en el servidor para probar apariciones y evoluciones. */
  async cycle(kind: "time" | "weather"): Promise<void> {
    const times: TimeOfDay[] = ["dawn", "day", "dusk", "night"];
    const weathers: Weather[] = ["clear", "rain", "storm", "fog"];
    const env = this.current;
    if (!env) return;
    if (kind === "time") await this.client.debugEnvironment({ timeOfDay: times[(times.indexOf(env.timeOfDay) + 1) % times.length]!, weather: env.weather === "none" ? "clear" : env.weather });
    else await this.client.debugEnvironment({ timeOfDay: env.timeOfDay, weather: weathers[(weathers.indexOf(env.weather) + 1) % weathers.length]! });
    await this.refresh();
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
  }
}

function multiply(a: number, b: number): number {
  const ch = (c: number, s: number) => Math.round((((c >> s) & 0xff) * ((b >> s) & 0xff)) / 255) << s;
  return ch(a, 16) | ch(a, 8) | ch(a, 0);
}
