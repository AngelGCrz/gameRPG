import type { IsoProjection } from "@aetherbound/game-core";
import { Container, Sprite, type Texture } from "pixi.js";
import type { TileTextures } from "../assets/AssetManager";
import type { MapData } from "../map/MapData";
import type { Rect } from "./Rect";

export interface GroundChunk {
  readonly node: Container;
  readonly bounds: Rect;
}

interface AnimatedTile {
  readonly frames: readonly Texture[];
  readonly ends: readonly number[]; // fin acumulado de cada frame (ms)
  readonly total: number;
  readonly sprites: Sprite[];
  current: number;
}

/**
 * Dibuja las capas de tiles en chunks (NxN tiles) para poder descartar fuera de
 * pantalla y anima los tiles definidos con animación en Tiled.
 */
export class GroundRenderer {
  readonly chunks: GroundChunk[] = [];
  private readonly animated = new Map<number, AnimatedTile>();

  constructor(
    map: MapData,
    iso: IsoProjection,
    textures: TileTextures,
    parent: Container,
    chunkSize: number,
  ) {
    for (const [gid, def] of map.tiles) {
      if (!def.animation) continue;
      const frames = def.animation.map((f) => textures.get(f.gid)).filter((t): t is Texture => !!t);
      let acc = 0;
      const ends = def.animation.map((f) => (acc += f.durationMs));
      if (frames.length === def.animation.length && acc > 0) this.animated.set(gid, { frames, ends, total: acc, sprites: [], current: 0 });
    }

    for (const layer of map.tileLayers) {
      if (!layer.visible || layer.collisionOnly) continue;
      const layerNode = new Container({ label: `layer:${layer.name}`, alpha: layer.opacity });
      parent.addChild(layerNode);
      for (let cy = 0; cy < map.height; cy += chunkSize) {
        for (let cx = 0; cx < map.width; cx += chunkSize) {
          const node = new Container({ label: `chunk:${cx},${cy}` });
          const x1 = Math.min(cx + chunkSize, map.width);
          const y1 = Math.min(cy + chunkSize, map.height);
          // Orden de pintado isométrico: por diagonales (i + j) crecientes.
          for (let sum = cx + cy; sum <= x1 + y1 - 2; sum++) {
            for (let i = cx; i < x1; i++) {
              const j = sum - i;
              if (j < cy || j >= y1) continue;
              const gid = layer.data[j * map.width + i] ?? 0;
              const texture = gid ? textures.get(gid) : undefined;
              if (!texture) continue;
              const top = iso.tileToScreen(i, j);
              // Los tiles más altos que tileheight (bloques) se alinean por la base, como en Tiled.
              const sprite = new Sprite({ texture, x: top.x - iso.halfWidth, y: top.y + iso.tileHeight - texture.height, roundPixels: true });
              node.addChild(sprite);
              this.animated.get(gid)?.sprites.push(sprite);
            }
          }
          if (node.children.length === 0) {
            node.destroy();
            continue;
          }
          layerNode.addChild(node);
          const left = iso.tileToScreen(cx, y1);
          const right = iso.tileToScreen(x1, cy);
          const top = iso.tileToScreen(cx, cy);
          const bottom = iso.tileToScreen(x1, y1);
          this.chunks.push({ node, bounds: { x: left.x, y: top.y - 64, width: right.x - left.x, height: bottom.y - top.y + 64 } });
        }
      }
    }
  }

  update(timeMs: number): void {
    for (const anim of this.animated.values()) {
      const t = timeMs % anim.total;
      let frame = anim.ends.findIndex((end) => t < end);
      if (frame < 0) frame = 0;
      if (frame === anim.current) continue;
      anim.current = frame;
      const texture = anim.frames[frame]!;
      for (const s of anim.sprites) s.texture = texture;
    }
  }
}
