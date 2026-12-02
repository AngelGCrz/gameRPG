import type { GameEventBus, GameModeStore } from "../../core/events";
import type { World } from "../World";
import type { GameSystem } from "./GameSystem";

/** Detecta la entrada del jugador en una zona de transición y solicita el cambio de mapa. */
export class TransitionSystem implements GameSystem {
  constructor(
    private readonly world: World,
    private readonly bus: GameEventBus,
    private readonly mode: GameModeStore,
  ) {}

  fixedUpdate(): void {
    if (this.mode.mode !== "explore") return;
    const { x, y } = this.world.player;
    for (const t of this.world.content.transitions) {
      if (!t.targetMap) continue;
      if (x >= t.x && x < t.x + t.width && y >= t.y && y < t.y + t.height) {
        this.mode.set("transition");
        this.bus.emit("map:transition", { targetMap: t.targetMap, targetSpawn: t.targetSpawn });
        return;
      }
    }
  }
}
