import type { IsoProjection } from "@aetherbound/game-core";
import { Container, Sprite, Text } from "pixi.js";
import type { AssetManager, SpriteDef } from "../../assets/AssetManager";
import type { Rect } from "../../render/Rect";
import type { Actor } from "../Entity";

const BACK_FACINGS = new Set(["N", "NE", "NW"]);
const WEST_FACINGS = new Set(["W", "SW", "NW"]);

export interface ActorLook {
  readonly front: string;
  readonly back?: string;
  readonly label?: string;
  readonly shadowScale?: number;
}

/**
 * Vista de un actor: sombra + cuerpo + etiqueta opcional. Lee el estado del Actor
 * y nunca lo modifica. La animación es procedural (rebote al andar, respiración)
 * hasta disponer de spritesheets; ver `setClips` en la documentación de integración.
 */
export class ActorView extends Container {
  private readonly shadow: Sprite;
  private readonly body: Sprite;
  private readonly front: SpriteDef;
  private readonly back: SpriteDef;
  private readonly nameTag: Text | null;
  private clock = Math.random() * 10;
  private walkBlend = 0;

  constructor(assets: AssetManager, look: ActorLook) {
    super();
    this.front = assets.sprite(look.front);
    this.back = look.back ? assets.sprite(look.back) : this.front;
    const shadow = assets.sprite("shadow");
    this.shadow = new Sprite({ texture: shadow.texture, anchor: { x: shadow.anchorX, y: shadow.anchorY } });
    this.shadow.scale.set(look.shadowScale ?? 1);
    this.body = new Sprite({ texture: this.front.texture, anchor: { x: this.front.anchorX, y: this.front.anchorY } });
    this.addChild(this.shadow, this.body);
    this.nameTag = look.label
      ? new Text({ text: look.label, resolution: 2, anchor: { x: 0.5, y: 1 }, y: -this.front.texture.height - 6, style: { fontFamily: "system-ui, sans-serif", fontSize: 11, fontWeight: "600", fill: 0xffffff, stroke: { color: 0x1d1d28, width: 3 } } })
      : null;
    if (this.nameTag) this.addChild(this.nameTag);
  }

  /** Sincroniza con el estado del actor. alpha interpola entre el paso anterior y el actual. */
  sync(actor: Actor, alpha: number, iso: IsoProjection, dtSeconds: number): void {
    const x = actor.prevX + (actor.x - actor.prevX) * alpha;
    const y = actor.prevY + (actor.y - actor.prevY) * alpha;
    const screen = iso.tileToScreen(x, y);
    this.position.set(screen.x, screen.y);
    this.zIndex = iso.depthOf(x, y);

    const def = BACK_FACINGS.has(actor.facing) ? this.back : this.front;
    if (this.body.texture !== def.texture) {
      this.body.texture = def.texture;
      this.body.anchor.set(def.anchorX, def.anchorY);
    }
    const flip = WEST_FACINGS.has(actor.facing) ? -1 : 1;

    this.clock += dtSeconds;
    this.walkBlend += ((actor.moving ? 1 : 0) - this.walkBlend) * Math.min(1, dtSeconds * 12);
    const bob = Math.abs(Math.sin(this.clock * 11)) * 3 * this.walkBlend;
    const breathe = Math.sin(this.clock * 2.2) * 0.025 * (1 - this.walkBlend);
    this.body.y = -bob;
    this.body.scale.set(flip * (1 - breathe * 0.5), 1 + breathe);
    this.shadow.scale.x = (1 - bob * 0.04) * Math.abs(this.shadow.scale.y);
  }

  /** Bounds aproximados en píxeles de mundo para el culling. */
  worldBounds(): Rect {
    const w = this.front.texture.width;
    const h = this.front.texture.height + 24;
    return { x: this.x - w / 2, y: this.y - h, width: w, height: h + 10 };
  }
}
