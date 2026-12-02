import type { InventoryItemView, InventoryView } from "@aetherbound/server-core";
import type { GameEventBus } from "../core/events";
import { ServerError } from "../net/ServerConnection";
import type { GameClient } from "../services/GameClient";
import { el } from "./dom";
import { bar, portraitImg } from "./format";

type Filter = "all" | InventoryItemView["category"];
const FILTERS: readonly [Filter, string][] = [["all", "Todo"], ["seal", "Sellos"], ["heal", "Curación"], ["evolution", "Evolución"]];
const USAGE_HINT: Record<InventoryItemView["usage"], string> = {
  battle: "Se usa en combate (menú Capturar).",
  outside: "Úsalo sobre una criatura de tu equipo.",
  evolution: "Se usa desde Colección → ficha de la criatura → Evolución.",
};

/**
 * Inventario: objetos por categoría, monedas y uso de objetos fuera de combate.
 * Presentación pura: las cantidades y los efectos los decide el servidor.
 */
export class InventoryScreen {
  readonly root = el("div", "inventory panel hidden");
  private readonly currencies = el("div", "inv-currencies");
  private readonly tabs = el("div", "col-tabs");
  private readonly list = el("div", "inv-list");
  private readonly target = el("div", "inv-target hidden");
  private filter: Filter = "all";
  private data: InventoryView | null = null;

  constructor(
    private readonly bus: GameEventBus,
    private readonly client: GameClient,
    private readonly portrait: (key: string) => Promise<string>,
    private readonly region: () => string,
  ) {
    const header = el("div", "col-header");
    const close = el("button", "btn icon", "✕");
    close.title = "Cerrar (Esc)";
    close.addEventListener("click", () => this.close());
    header.append(el("div", "col-title", "Inventario"), this.tabs, this.currencies, close);
    this.root.append(header, this.list, this.target);
    bus.on("inventory:open", () => void this.open());
    window.addEventListener("keydown", (e) => {
      if (this.root.classList.contains("hidden")) return;
      if (e.code === "Escape" || e.code === "KeyI") {
        e.preventDefault();
        e.stopPropagation();
        if (!this.target.classList.contains("hidden")) this.target.classList.add("hidden");
        else this.close();
      }
    }, true);
  }

  private async open(): Promise<void> {
    this.root.classList.remove("hidden");
    this.target.classList.add("hidden");
    await this.reload();
  }

  private close(): void {
    this.root.classList.add("hidden");
    this.bus.emit("inventory:closed", {});
  }

  private async reload(): Promise<void> {
    try {
      this.data = await this.client.inventory();
      this.render();
    } catch (error) {
      this.toast(error);
    }
  }

  private render(): void {
    const d = this.data;
    if (!d) return;
    this.currencies.replaceChildren(el("span", "chip currency shards", `◆ ${d.shards} Esquirlas`), el("span", "chip currency glory", `✪ ${d.glory} Gloria`));
    this.tabs.replaceChildren();
    for (const [id, label] of FILTERS) {
      const count = id === "all" ? d.items.length : d.items.filter((i) => i.category === id).length;
      const b = el("button", `col-tab${this.filter === id ? " active" : ""}`, `${label} ${count}`);
      b.addEventListener("click", () => {
        this.filter = id;
        this.render();
      });
      this.tabs.append(b);
    }
    this.list.replaceChildren();
    const items = d.items.filter((i) => this.filter === "all" || i.category === this.filter);
    if (items.length === 0) this.list.append(el("div", "col-empty", "No tienes objetos de este tipo."));
    for (const item of items) {
      const row = el("div", `inv-item ${item.category}`);
      const info = el("div", "inv-info");
      const title = el("div", "inv-name", item.name);
      title.append(el("span", "inv-qty", ` × ${item.quantity}`));
      info.append(title, el("div", "inv-desc", item.description), el("div", "inv-hint", USAGE_HINT[item.usage]));
      row.append(el("div", `inv-icon ${item.category}`), info);
      if (item.usage === "outside") {
        const use = el("button", "btn small primary", "Usar");
        use.addEventListener("click", () => void this.chooseTarget(item));
        row.append(use);
      }
      this.list.append(row);
    }
  }

  /** Selector de criatura objetivo (solo el equipo activo). */
  private async chooseTarget(item: InventoryItemView): Promise<void> {
    try {
      const collection = await this.client.collection(this.region());
      this.target.replaceChildren(el("div", "inv-target-title", `¿Sobre quién usar ${item.name}?`));
      const grid = el("div", "inv-target-grid");
      for (const c of collection.party) {
        const b = el("button", "col-card");
        const full = c.hp >= c.stats.hp;
        b.disabled = full;
        const info = el("div", "col-card-info");
        info.append(el("div", "col-card-name", c.displayName), el("div", "col-card-sub", full ? "Vida al máximo" : `Vida ${c.hp} / ${c.stats.hp}`), bar("hp mini", c.hp / c.stats.hp));
        b.append(portraitImg(this.portrait(`creature:${c.speciesId}:${c.variant}`)), info);
        b.addEventListener("click", async () => {
          try {
            const r = await this.client.useItem(item.itemId, c.id);
            this.bus.emit("toast", { text: `${c.displayName} recupera ${r.healed} de vida (${r.hp}/${r.maxHp}).`, kind: "success" });
          } catch (error) {
            this.toast(error);
          }
          this.target.classList.add("hidden");
          await this.reload();
        });
        grid.append(b);
      }
      const cancel = el("button", "btn small", "Cancelar");
      cancel.addEventListener("click", () => this.target.classList.add("hidden"));
      this.target.append(grid, cancel);
      this.target.classList.remove("hidden");
    } catch (error) {
      this.toast(error);
    }
  }

  private toast(error: unknown): void {
    this.bus.emit("toast", { text: error instanceof ServerError ? error.message : "Error de conexión con el servidor.", kind: "error" });
  }
}
