import type { BattleUpdate, EnvironmentView, QuestLogView, QuestView } from "@aetherbound/server-core";
import { EventBus } from "./EventBus";

export type GameMode = "loading" | "explore" | "dialogue" | "battle" | "menu" | "transition";

export type GameEvents = {
  "mode:changed": { mode: GameMode; previous: GameMode };
  "map:loaded": { key: string; displayName: string; region: string };
  "map:transition": { targetMap: string; targetSpawn: string };
  "interaction:target": { targetId: string | null; verb: string; name: string };
  "dialogue:open": { speaker: string; lines: readonly string[]; sourceId: string };
  "dialogue:line": { speaker: string; text: string; index: number; total: number };
  "dialogue:closed": { sourceId: string };
  "battle:start": { creatureId: string; update: BattleUpdate };
  "battle:end": { creatureId: string; outcome: string };
  "collection:open": Record<string, never>;
  "collection:closed": Record<string, never>;
  "inventory:open": Record<string, never>;
  "inventory:closed": Record<string, never>;
  "journal:open": Record<string, never>;
  "journal:closed": Record<string, never>;
  "npc:talked": { key: string };
  "quests:updated": QuestLogView;
  "quest:offer": { offers: readonly QuestView[] };
  "quest:offerClosed": Record<string, never>;
  "environment:changed": EnvironmentView;
  "toast": { text: string; kind?: "info" | "error" | "success" };
  "debug:toggle": Record<string, never>;
};

export type GameEventBus = EventBus<GameEvents>;

export const createEventBus = (): GameEventBus => new EventBus<GameEvents>();

/** Estado de modo de juego: quién tiene el control (exploración, diálogo, encuentro…). */
export class GameModeStore {
  private current: GameMode = "loading";

  constructor(private readonly bus: GameEventBus) {}

  get mode(): GameMode {
    return this.current;
  }

  set(mode: GameMode): void {
    if (mode === this.current) return;
    const previous = this.current;
    this.current = mode;
    this.bus.emit("mode:changed", { mode, previous });
  }
}
