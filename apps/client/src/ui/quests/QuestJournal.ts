import type { QuestLogView, QuestView } from "@aetherbound/server-core";
import type { GameEventBus } from "../../core/events";
import { ServerError } from "../../net/ServerConnection";
import type { GameClient } from "../../services/GameClient";
import { el } from "../dom";
import { TYPE_LABELS, questDetails } from "./QuestViews";

type Tab = "active" | "available" | "done";

/** Diario de misiones (J): activas, disponibles y completadas, con aceptar y reclamar. */
export class QuestJournal {
  readonly root = el("div", "journal panel hidden");
  private readonly tabs = el("div", "col-tabs");
  private readonly list = el("div", "journal-list");
  private tab: Tab = "active";
  private log: QuestLogView | null = null;

  constructor(
    private readonly bus: GameEventBus,
    private readonly client: GameClient,
  ) {
    const header = el("div", "col-header");
    const close = el("button", "btn icon", "✕");
    close.title = "Cerrar (Esc)";
    close.addEventListener("click", () => this.close());
    header.append(el("div", "col-title", "Diario de misiones"), this.tabs, close);
    this.root.append(header, this.list);
    bus.on("journal:open", () => void this.open());
    bus.on("quests:updated", (log) => {
      this.log = log;
      if (!this.root.classList.contains("hidden")) this.render();
    });
    window.addEventListener("keydown", (e) => {
      if (this.root.classList.contains("hidden")) return;
      if (e.code === "Escape" || e.code === "KeyJ") {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      }
    }, true);
  }

  private async open(): Promise<void> {
    this.root.classList.remove("hidden");
    await this.reload();
  }

  private close(): void {
    this.root.classList.add("hidden");
    this.bus.emit("journal:closed", {});
  }

  private async reload(): Promise<void> {
    try {
      this.log = await this.client.questLog();
      this.render();
    } catch (e) {
      this.toast(e);
    }
  }

  private render(): void {
    const log = this.log;
    if (!log) return;
    const groups: Record<Tab, QuestView[]> = {
      active: log.quests.filter((q) => q.status === "active" || q.status === "completed"),
      available: log.quests.filter((q) => q.status === "available"),
      done: log.quests.filter((q) => q.status === "claimed"),
    };
    this.tabs.replaceChildren();
    for (const [id, label] of [["active", "Activas"], ["available", "Disponibles"], ["done", "Completadas"]] as const) {
      const b = el("button", `col-tab${this.tab === id ? " active" : ""}`, `${label} ${groups[id].length}`);
      b.addEventListener("click", () => {
        this.tab = id;
        this.render();
      });
      this.tabs.append(b);
    }
    this.list.replaceChildren();
    const quests = groups[this.tab].sort((a, b) => (b.status === "completed" ? 1 : 0) - (a.status === "completed" ? 1 : 0) || ["main", "side", "daily", "weekly"].indexOf(a.type) - ["main", "side", "daily", "weekly"].indexOf(b.type));
    if (quests.length === 0) {
      this.list.append(el("div", "col-empty", this.tab === "available" ? "Habla con los habitantes de Vael para descubrir nuevas misiones." : "No hay misiones aquí."));
    }
    for (const q of quests) {
      const card = el("div", `quest-card ${q.type} ${q.status}`);
      const head = el("div", "quest-head");
      head.append(el("span", `quest-type ${q.type}`, TYPE_LABELS[q.type]), el("strong", "", q.title));
      if (q.giverName) head.append(el("span", "muted small", ` · ${q.giverName}`));
      card.append(head, el("p", "quest-desc", q.description), questDetails(q));
      if (q.type === "daily" || q.type === "weekly") {
        const at = q.type === "daily" ? log.dailyResetsAt : log.weeklyResetsAt;
        card.append(el("div", "muted small", `Se renueva: ${new Date(at).toLocaleString("es", { weekday: "long", hour: "2-digit", minute: "2-digit" })}`));
      }
      if (q.status === "completed") card.append(this.action("Reclamar recompensa", async () => {
        const r = await this.client.claimQuest(q.id);
        this.bus.emit("toast", { text: `Recompensa: ${r.rewards.map((x) => `${x.name} × ${x.quantity}`).join(", ")}.`, kind: "success" });
      }));
      if (q.status === "available") card.append(this.action("Aceptar misión", async () => {
        await this.client.acceptQuest(q.id);
        this.bus.emit("toast", { text: `Misión aceptada: ${q.title}.`, kind: "success" });
      }));
      this.list.append(card);
    }
  }

  private action(label: string, run: () => Promise<void>): HTMLElement {
    const b = el("button", "btn small primary", label);
    b.addEventListener("click", async () => {
      b.disabled = true;
      try {
        await run();
      } catch (e) {
        this.toast(e);
      }
      await this.reload();
    });
    return b;
  }

  private toast(e: unknown): void {
    this.bus.emit("toast", { text: e instanceof ServerError ? e.message : "Error de conexión con el servidor.", kind: "error" });
  }
}
