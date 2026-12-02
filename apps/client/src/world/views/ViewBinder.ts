import { Sprite } from "pixi.js";
import type { AssetManager } from "../../assets/AssetManager";
import type { GameEventBus } from "../../core/events";
import type { CullingSystem } from "../../render/CullingSystem";
import type { RenderLayers } from "../../render/RenderLayers";
import type { Actor } from "../Entity";
import type { World } from "../World";
import { ActorView } from "./ActorView";
import { InteractionMarker } from "./InteractionMarker";

/**
 * Puente entre el modelo (World) y PixiJS. Crea las vistas de objetos estáticos
 * y actores, y en cada frame refleja el estado con interpolación. No contiene
 * reglas de juego.
 */
export class ViewBinder {
  private readonly actorViews = new Map<string, ActorView>();
  private readonly creatureIds = new Set<string>();
  private readonly marker = new InteractionMarker();
  private targetId: string | null = null;
  private readonly unsubscribe: () => void;

  constructor(
    private readonly world: World,
    private readonly layers: RenderLayers,
    private readonly assets: AssetManager,
    private readonly culling: CullingSystem,
    bus: GameEventBus,
  ) {
    this.buildStatic();
    this.addActor(world.player, { front: "char:player:front", back: "char:player:back" });
    for (const npc of world.npcs.values()) {
      this.addActor(npc, { front: `char:${npc.def.look}:front`, back: `char:${npc.def.look}:back`, label: npc.def.displayName });
    }
    layers.overlay.addChild(this.marker);
    this.unsubscribe = bus.on("interaction:target", ({ targetId }) => (this.targetId = targetId));
  }

  sync(alpha: number, dtSeconds: number): void {
    const { world } = this;
    // Altas y bajas de criaturas (diff barato: hay pocas).
    for (const [id, creature] of world.creatures) {
      if (this.creatureIds.has(id)) continue;
      this.addActor(creature, { front: `creature:${creature.species.id}:${creature.variant}`, shadowScale: creature.species.appearance.size * (creature.variant === "alpha" ? 1.3 : 1), label: `${creature.variant === "alpha" ? "★ " : ""}Nv. ${creature.level}` });
      this.creatureIds.add(id);
    }
    for (const id of this.creatureIds) {
      const view = this.actorViews.get(id);
      if (view && !world.creatures.has(id)) this.removeActor(id, view);
    }
    for (const [id, view] of this.actorViews) {
      const actor = this.actorOf(id);
      if (actor) view.sync(actor, alpha, world.iso, dtSeconds);
    }
    this.syncMarker(dtSeconds);
  }

  destroy(): void {
    this.unsubscribe();
    this.actorViews.clear();
  }

  private buildStatic(): void {
    const { world, assets, layers, culling } = this;
    const place = (key: string, tx: number, ty: number, depth: number) => {
      const def = assets.sprite(key);
      const screen = world.iso.tileToScreen(tx, ty);
      const sprite = new Sprite({ texture: def.texture, anchor: { x: def.anchorX, y: def.anchorY }, x: screen.x, y: screen.y, zIndex: depth });
      layers.entities.addChild(sprite);
      const w = def.texture.width;
      const h = def.texture.height;
      culling.add(sprite, { x: screen.x - def.anchorX * w, y: screen.y - def.anchorY * h, width: w, height: h });
    };
    for (const d of world.content.decor) {
      const depth = d.isPoint ? d.x + d.y : d.x + d.width / 2 + d.y + d.height / 2;
      place(d.spriteKey, d.x, d.y, depth);
    }
    for (const it of world.content.interactives) place(it.kind, it.x, it.y, it.x + it.y);
  }

  private addActor(actor: Actor, look: ConstructorParameters<typeof ActorView>[1]): void {
    const view = new ActorView(this.assets, look);
    view.sync(actor, 1, this.world.iso, 0);
    this.layers.entities.addChild(view);
    this.actorViews.set(actor.id, view);
    this.culling.add(view, () => view.worldBounds());
  }

  private removeActor(id: string, view: ActorView): void {
    this.culling.remove(view);
    view.destroy({ children: true });
    this.actorViews.delete(id);
    this.creatureIds.delete(id);
  }

  private actorOf(id: string): Actor | undefined {
    const { world } = this;
    if (id === world.player.id) return world.player;
    return world.npcs.get(id) ?? world.creatures.get(id);
  }

  private syncMarker(dtSeconds: number): void {
    if (!this.targetId) return this.marker.hide();
    const view = this.actorViews.get(this.targetId);
    if (view) return this.marker.showAt(view.x, view.y, 56, dtSeconds);
    const it = this.world.content.interactives.find((i) => i.id === this.targetId);
    if (!it) return this.marker.hide();
    const s = this.world.iso.tileToScreen(it.x, it.y);
    this.marker.showAt(s.x, s.y, 50, dtSeconds);
  }
}
