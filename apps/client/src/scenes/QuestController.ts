import type { QuestLogView, QuestView } from "@aetherbound/server-core";
import type { GameEventBus, GameModeStore } from "../core/events";
import type { GameClient } from "../services/GameClient";

/**
 * Puente entre el juego y las misiones del servidor:
 *  - informa de conversaciones con NPC y visitas a regiones (hechos del cliente);
 *  - ofrece las misiones secundarias al terminar el diálogo con quien las da;
 *  - mantiene el registro actualizado tras cada acción relevante y avisa cuando
 *    una misión se completa (en línea, el servidor lo empujará por WebSocket).
 */
export class QuestController {
  private log: QuestLogView | null = null;
  private pendingOffers: readonly QuestView[] = [];
  private refreshing: Promise<void> | null = null;
  private readonly disposers: (() => void)[] = [];

  constructor(
    private readonly client: GameClient,
    private readonly bus: GameEventBus,
    private readonly mode: GameModeStore,
  ) {
    this.disposers.push(
      bus.on("npc:talked", ({ key }) => void this.talk(key)),
      bus.on("map:loaded", ({ region }) => void this.client.questVisit(region).then(() => this.refresh(), () => undefined)),
      bus.on("dialogue:closed", () => void this.afterDialogue()),
      bus.on("quest:offerClosed", () => {
        if (this.mode.mode === "menu") this.mode.set("explore");
        void this.refresh();
      }),
      bus.on("battle:end", () => void this.refresh()),
      bus.on("inventory:closed", () => void this.refresh()),
      bus.on("collection:closed", () => void this.refresh()),
      bus.on("journal:closed", () => void this.refresh()),
    );
  }

  /** Carga inicial (y tras reconectar). */
  start(): Promise<void> {
    return this.refresh();
  }

  dispose(): void {
    this.disposers.forEach((d) => d());
  }

  private async talk(npc: string): Promise<void> {
    try {
      const { offers } = await this.client.questTalk(npc);
      this.pendingOffers = offers;
      await this.refresh();
    } catch {
      /* NPC sin misiones registradas: nada que hacer */
    }
  }

  private async afterDialogue(): Promise<void> {
    if (this.pendingOffers.length === 0) return;
    const offers = this.pendingOffers;
    this.pendingOffers = [];
    if (this.mode.mode !== "explore") return;
    this.mode.set("menu");
    this.bus.emit("quest:offer", { offers });
  }

  refresh(): Promise<void> {
    // Evita peticiones solapadas: una a la vez, y la última gana.
    this.refreshing ??= this.client
      .questLog()
      .then((log) => {
        const before = new Map(this.log?.quests.map((q) => [q.id, q.status]) ?? []);
        for (const q of log.quests) {
          const prev = before.get(q.id);
          if (this.log && prev !== "completed" && q.status === "completed") this.bus.emit("toast", { text: `¡Misión completada: ${q.title}! Reclama la recompensa en el diario (J).`, kind: "success" });
          if (this.log && !prev && q.status === "active" && q.type === "main") this.bus.emit("toast", { text: `Nueva misión principal: ${q.title}.`, kind: "info" });
        }
        this.log = log;
        this.bus.emit("quests:updated", log);
      })
      .catch(() => undefined)
      .finally(() => (this.refreshing = null));
    return this.refreshing;
  }
}
