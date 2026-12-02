import type { ActionQueue } from "../../core/ActionQueue";
import type { GameEventBus, GameModeStore } from "../../core/events";
import type { GameSystem } from "./GameSystem";

/** Flujo de diálogo (lógica). La UI solo pinta los eventos `dialogue:line` y `dialogue:closed`. */
export class DialogueSystem implements GameSystem {
  private active: { speaker: string; lines: readonly string[]; index: number; sourceId: string } | null = null;
  private readonly unsubscribe: () => void;

  constructor(
    private readonly bus: GameEventBus,
    private readonly mode: GameModeStore,
    private readonly actions: ActionQueue,
  ) {
    this.unsubscribe = bus.on("dialogue:open", ({ speaker, lines, sourceId }) => {
      this.active = { speaker, lines: lines.length ? lines : ["…"], index: 0, sourceId };
      this.mode.set("dialogue");
      this.emitLine();
    });
  }

  fixedUpdate(): void {
    if (!this.active || this.mode.mode !== "dialogue") return;
    if (this.actions.consume("cancel")) return this.close();
    if (!this.actions.consume("interact")) return;
    this.active.index++;
    if (this.active.index >= this.active.lines.length) this.close();
    else this.emitLine();
  }

  dispose(): void {
    this.unsubscribe();
  }

  private emitLine(): void {
    const a = this.active;
    if (!a) return;
    this.bus.emit("dialogue:line", { speaker: a.speaker, text: a.lines[a.index] ?? "", index: a.index, total: a.lines.length });
  }

  private close(): void {
    const sourceId = this.active?.sourceId ?? "";
    this.active = null;
    this.mode.set("explore");
    this.bus.emit("dialogue:closed", { sourceId });
  }
}
