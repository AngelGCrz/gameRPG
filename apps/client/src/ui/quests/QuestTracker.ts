import type { QuestLogView } from "@aetherbound/server-core";
import type { GameEventBus } from "../../core/events";
import { el } from "../dom";

const MAX_TRACKED = 3;

/** Seguimiento en el HUD: misiones activas (principales primero) con su siguiente objetivo. */
export class QuestTracker {
  readonly root = el("div", "quest-tracker hidden");

  constructor(bus: GameEventBus) {
    bus.on("quests:updated", (log) => this.render(log));
    bus.on("mode:changed", ({ mode }) => this.root.classList.toggle("dimmed", mode !== "explore"));
  }

  private render(log: QuestLogView): void {
    const order = { main: 0, side: 1, daily: 2, weekly: 3 } as const;
    const tracked = log.quests
      .filter((q) => q.status === "active" || q.status === "completed")
      .sort((a, b) => (a.status === "completed" ? -1 : 0) - (b.status === "completed" ? -1 : 0) || order[a.type] - order[b.type])
      .slice(0, MAX_TRACKED);
    this.root.replaceChildren();
    this.root.classList.toggle("hidden", tracked.length === 0);
    for (const q of tracked) {
      const item = el("div", `tracked ${q.type}${q.status === "completed" ? " ready" : ""}`);
      item.append(el("div", "tracked-title", q.title));
      const next = q.objectives.find((o) => !o.done);
      item.append(el("div", "tracked-objective", q.status === "completed" ? "Completada · reclámala en el diario (J)" : next ? `${next.text}${next.count > 1 ? ` (${next.progress}/${next.count})` : ""}` : ""));
      this.root.append(item);
    }
  }
}
