import type { Action, ActionQueue } from "../../core/ActionQueue";
import type { GameEventBus, GameEvents, GameModeStore } from "../../core/events";
import type { GameSystem } from "./GameSystem";

/** Menús que se abren desde la exploración: acción de teclado → evento de apertura / cierre. */
const MENUS: readonly { action: Action; open: keyof GameEvents; closed: keyof GameEvents }[] = [
  { action: "collection", open: "collection:open", closed: "collection:closed" },
  { action: "inventory", open: "inventory:open", closed: "inventory:closed" },
  { action: "journal", open: "journal:open", closed: "journal:closed" },
];

/**
 * Abre los menús (colección con C/Tab, inventario con I, diario con J) solo desde la
 * exploración y devuelve el control al cerrarlos. Un único sistema para todos
 * los menús: añadir uno nuevo es añadir una entrada a MENUS.
 */
export class MenuSystem implements GameSystem {
  private readonly disposers: (() => void)[];

  constructor(
    private readonly bus: GameEventBus,
    private readonly mode: GameModeStore,
    private readonly actions: ActionQueue,
  ) {
    this.disposers = MENUS.map((m) =>
      bus.on(m.closed, () => {
        if (this.mode.mode === "menu") this.mode.set("explore");
      }),
    );
  }

  fixedUpdate(): void {
    for (const m of MENUS) {
      if (!this.actions.consume(m.action) || this.mode.mode !== "explore") continue;
      this.mode.set("menu");
      this.bus.emit(m.open, {} as never);
      return;
    }
  }

  dispose(): void {
    this.disposers.forEach((d) => d());
  }
}
