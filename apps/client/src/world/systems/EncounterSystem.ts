import type { GameEventBus, GameModeStore } from "../../core/events";
import { ServerError } from "../../net/ServerConnection";
import type { GameClient } from "../../services/GameClient";
import type { World } from "../World";
import type { CreatureSystem } from "./CreatureSystem";
import type { GameSystem } from "./GameSystem";
import { distance, face } from "./steering";

const IMMUNITY_SECONDS = 2;

/**
 * Detecta el contacto con una criatura salvaje y pide el combate al servidor,
 * que valida propiedad, caducidad y estado del equipo. Si lo rechaza, se avisa
 * al jugador y se vuelve a explorar.
 */
export class EncounterSystem implements GameSystem {
  private current: string | null = null;
  private immuneUntil = 0;
  private readonly unsubscribe: () => void;

  constructor(
    private readonly world: World,
    private readonly creatures: CreatureSystem,
    private readonly client: GameClient,
    private readonly bus: GameEventBus,
    private readonly mode: GameModeStore,
  ) {
    this.unsubscribe = bus.on("battle:end", ({ creatureId }) => this.finish(creatureId));
  }

  fixedUpdate(): void {
    const { world } = this;
    if (this.mode.mode !== "explore" || world.time < this.immuneUntil) return;
    const p = world.player;
    for (const c of world.creatures.values()) {
      if (distance(p, c) > p.radius + c.radius + 0.1) continue;
      this.current = c.id;
      face(c, world, p.x, p.y);
      face(p, world, c.x, c.y);
      this.mode.set("battle");
      this.client
        .startBattle(c.id)
        .then((update) => this.bus.emit("battle:start", { creatureId: c.id, update }))
        .catch((error: unknown) => {
          const message = error instanceof ServerError ? error.message : "no se pudo iniciar el combate";
          this.bus.emit("toast", { text: message, kind: "error" });
          if (error instanceof ServerError && error.code === "WILD_UNAVAILABLE") this.creatures.despawn(c.id, false);
          this.finish(c.id);
        });
      return;
    }
  }

  dispose(): void {
    this.unsubscribe();
  }

  private finish(creatureId: string): void {
    if (this.current !== creatureId) return;
    this.creatures.despawn(creatureId, false);
    this.current = null;
    this.immuneUntil = this.world.time + IMMUNITY_SECONDS;
    this.mode.set("explore");
  }
}
