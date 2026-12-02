import type { QuestView } from "@aetherbound/server-core";
import type { GameEventBus } from "../../core/events";
import { ServerError } from "../../net/ServerConnection";
import type { GameClient } from "../../services/GameClient";
import { el } from "../dom";
import { questDetails } from "./QuestViews";

/** Oferta de misión secundaria al terminar de hablar con el NPC que la da. */
export class QuestOfferScreen {
  readonly root = el("div", "quest-offer hidden");
  private queue: QuestView[] = [];

  constructor(
    private readonly bus: GameEventBus,
    private readonly client: GameClient,
  ) {
    bus.on("quest:offer", ({ offers }) => {
      this.queue = [...offers];
      this.next();
    });
  }

  private next(): void {
    const q = this.queue.shift();
    if (!q) {
      this.root.classList.add("hidden");
      this.bus.emit("quest:offerClosed", {});
      return;
    }
    this.root.replaceChildren();
    const box = el("div", "quest-offer-box");
    box.append(el("div", "quest-offer-giver", `${q.giverName ?? "Alguien"} te ofrece una misión`), el("h3", "", q.title), el("p", "", q.description), questDetails(q));
    const actions = el("div", "detail-actions");
    const accept = el("button", "btn primary", "Aceptar");
    const later = el("button", "btn", "Ahora no");
    accept.addEventListener("click", async () => {
      try {
        await this.client.acceptQuest(q.id);
        this.bus.emit("toast", { text: `Misión aceptada: ${q.title}.`, kind: "success" });
      } catch (e) {
        this.bus.emit("toast", { text: e instanceof ServerError ? e.message : "Error de conexión", kind: "error" });
      }
      this.next();
    });
    later.addEventListener("click", () => {
      this.bus.emit("toast", { text: "Podrás aceptarla más tarde desde el diario (J).", kind: "info" });
      this.next();
    });
    actions.append(accept, later);
    box.append(actions);
    this.root.append(box);
    this.root.classList.remove("hidden");
    accept.focus();
  }
}
