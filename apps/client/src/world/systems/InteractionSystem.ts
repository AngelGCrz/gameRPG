import { facingToScreenVector } from "@aetherbound/game-core";
import type { ActionQueue } from "../../core/ActionQueue";
import { CONFIG } from "../../core/config";
import type { GameEventBus, GameModeStore } from "../../core/events";
import type { GameClient } from "../../services/GameClient";
import type { World } from "../World";
import type { GameSystem } from "./GameSystem";
import { distance, face } from "./steering";

interface Candidate {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly verb: string;
  readonly name: string;
  readonly open: () => void;
}

/** Detecta el objeto interactuable más cercano delante del jugador y abre su interacción. */
export class InteractionSystem implements GameSystem {
  private targetId: string | null = null;
  private readonly unsubscribe: () => void;

  constructor(
    private readonly world: World,
    private readonly bus: GameEventBus,
    private readonly mode: GameModeStore,
    private readonly actions: ActionQueue,
    private readonly client: GameClient,
  ) {
    this.unsubscribe = bus.on("dialogue:closed", ({ sourceId }) => {
      const npc = world.npcs.get(sourceId);
      if (npc) npc.talking = false;
    });
  }

  fixedUpdate(): void {
    const target = this.mode.mode === "explore" ? this.findTarget() : null;
    if ((target?.id ?? null) !== this.targetId) {
      this.targetId = target?.id ?? null;
      this.bus.emit("interaction:target", { targetId: this.targetId, verb: target?.verb ?? "", name: target?.name ?? "" });
    }
    if (target && this.mode.mode === "explore" && this.actions.consume("interact")) target.open();
  }

  dispose(): void {
    this.unsubscribe();
  }

  private candidates(): Candidate[] {
    const { world, bus } = this;
    const list: Candidate[] = [];
    for (const npc of world.npcs.values()) {
      list.push({
        id: npc.id, x: npc.x, y: npc.y, verb: "Hablar con", name: npc.def.displayName,
        open: () => {
          npc.talking = true;
          face(world.player, world, npc.x, npc.y);
          bus.emit("dialogue:open", { speaker: npc.def.displayName, lines: npc.def.dialogue, sourceId: npc.id });
          bus.emit("npc:talked", { key: npc.def.key });
        },
      });
    }
    for (const it of world.content.interactives) {
      list.push({
        id: it.id, x: it.x, y: it.y,
        verb: it.kind === "sign" ? "Leer" : "Tocar", name: it.name,
        open: () => {
          bus.emit("dialogue:open", { speaker: it.name, lines: it.text.split("\n"), sourceId: it.id });
          if (it.kind === "resonance_stone") {
            // La curación la valida y aplica el servidor (en línea, también comprobará la posición).
            void this.client.healParty().then(
              () => bus.emit("toast", { text: "Tu equipo se ha recuperado por completo.", kind: "success" }),
              () => bus.emit("toast", { text: "La piedra no responde ahora mismo.", kind: "error" }),
            );
          }
        },
      });
    }
    return list;
  }

  private findTarget(): Candidate | null {
    const { world } = this;
    const p = world.player;
    const f = facingToScreenVector(p.facing);
    let best: Candidate | null = null;
    let bestScore = Number.POSITIVE_INFINITY;
    for (const c of this.candidates()) {
      const d = distance(p, c);
      if (d > CONFIG.interactRange) continue;
      const a = world.iso.tileToScreen(p.x, p.y);
      const b = world.iso.tileToScreen(c.x, c.y);
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const dot = ((b.x - a.x) * f.x + (b.y - a.y) * f.y) / len;
      if (dot < 0.2 && d > 0.8) continue; // detrás del jugador
      const score = d - dot * 0.5;
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }
}
