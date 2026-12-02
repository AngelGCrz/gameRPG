import type { IsoProjection } from "@aetherbound/game-core";
import { Container, Graphics } from "pixi.js";
import type { World } from "../world/World";

/**
 * Visualiza datos invisibles del mapa (F3): tiles bloqueados, zonas de criaturas,
 * transiciones y el círculo de colisión del jugador. Útil para diseñar mapas.
 */
export class DebugOverlay extends Container {
  private readonly staticLayer = new Graphics();
  private readonly dynamicLayer = new Graphics();

  constructor(private readonly world: World) {
    super({ label: "debug" });
    this.addChild(this.staticLayer, this.dynamicLayer);
    this.drawStatic();
  }

  update(): void {
    if (!this.visible) return;
    const { iso, player } = this.world;
    const p = iso.tileToScreen(player.x, player.y);
    const k = Math.SQRT2 * player.radius;
    this.dynamicLayer.clear().ellipse(p.x, p.y, k * iso.halfWidth, k * iso.halfHeight).stroke({ width: 1.5, color: 0x00e5ff });
    for (const c of this.world.creatures.values()) {
      const s = iso.tileToScreen(c.x, c.y);
      const r = Math.SQRT2 * c.radius;
      this.dynamicLayer.ellipse(s.x, s.y, r * iso.halfWidth, r * iso.halfHeight).stroke({ width: 1, color: 0xff9800 });
    }
  }

  private drawStatic(): void {
    const { world } = this;
    const g = this.staticLayer;
    for (let y = 0; y < world.grid.height; y++) {
      for (let x = 0; x < world.grid.width; x++) {
        if (world.grid.isBlocked(x, y)) diamond(g, world.iso, x, y, 1, 1);
      }
    }
    g.fill({ color: 0xff1744, alpha: 0.28 });
    for (const z of world.content.zones) diamond(g, world.iso, z.x, z.y, z.width, z.height).stroke({ width: 2, color: 0x76ff03 });
    for (const t of world.content.transitions) diamond(g, world.iso, t.x, t.y, t.width, t.height).fill({ color: 0xffd600, alpha: 0.3 }).stroke({ width: 2, color: 0xffd600 });
  }
}

function diamond(g: Graphics, iso: IsoProjection, x: number, y: number, w: number, h: number): Graphics {
  const a = iso.tileToScreen(x, y);
  const b = iso.tileToScreen(x + w, y);
  const c = iso.tileToScreen(x + w, y + h);
  const d = iso.tileToScreen(x, y + h);
  return g.poly([a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y]);
}
