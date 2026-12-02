import type { PlayerView } from "@aetherbound/server-core";
import { ServerError } from "../net/ServerConnection";
import type { GameClient } from "../services/GameClient";
import { el } from "./dom";
import { portraitImg, type Formatter } from "./format";

/** Elección de la criatura inicial (el servidor valida que sea una opción y que sea la primera vez). */
export class StarterScreen {
  readonly root = el("div", "starter hidden");

  constructor(
    private readonly client: GameClient,
    private readonly fmt: Formatter,
    private readonly portrait: (key: string) => Promise<string>,
  ) {}

  choose(player: PlayerView): Promise<void> {
    this.root.replaceChildren();
    this.root.classList.remove("hidden");
    const box = el("div", "starter-box");
    const error = el("div", "starter-error");
    box.append(el("h2", "", "Elige a tu primer compañero"), el("p", "muted", "Te acompañará durante toda la aventura."));
    const row = el("div", "starter-row");
    box.append(row, error);
    this.root.append(box);
    return new Promise((resolve) => {
      for (const s of player.starters) {
        const card = el("button", "starter-card");
        const badges = el("div", "badges");
        s.elements.forEach((e) => badges.append(this.fmt.elementBadge(e)));
        card.append(portraitImg(this.portrait(`creature:${s.speciesId}:normal`), "portrait big"), el("div", "detail-name", s.name), badges, el("p", "small", s.description));
        card.addEventListener("click", async () => {
          try {
            await this.client.chooseStarter(s.speciesId);
            this.root.classList.add("hidden");
            resolve();
          } catch (e) {
            error.textContent = e instanceof ServerError ? e.message : "Error de conexión";
          }
        });
        row.append(card);
      }
    });
  }
}
