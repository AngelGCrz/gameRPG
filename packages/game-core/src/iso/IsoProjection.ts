import type { Vec2 } from "../math/vec2.js";

/**
 * Conversión entre espacio de tiles (cartesiano, unidades de tile) y espacio de
 * pantalla isométrico 2:1 (píxeles del mundo, antes de cámara).
 *
 * La simulación (movimiento, colisión, servidor) trabaja SIEMPRE en espacio de
 * tiles. Solo el render convierte a pantalla.
 *
 * El tile (i, j) ocupa [i, i+1) × [j, j+1); su esquina superior en pantalla es
 * tileToScreen(i, j) y su centro tileToScreen(i + 0.5, j + 0.5).
 */
export class IsoProjection {
  readonly halfWidth: number;
  readonly halfHeight: number;

  constructor(
    readonly tileWidth: number,
    readonly tileHeight: number,
  ) {
    this.halfWidth = tileWidth / 2;
    this.halfHeight = tileHeight / 2;
  }

  tileToScreen(tx: number, ty: number): Vec2 {
    return { x: (tx - ty) * this.halfWidth, y: (tx + ty) * this.halfHeight };
  }

  screenToTile(sx: number, sy: number): Vec2 {
    return {
      x: sx / this.tileWidth + sy / this.tileHeight,
      y: sy / this.tileHeight - sx / this.tileWidth,
    };
  }

  /** Convierte un desplazamiento en píxeles de pantalla a desplazamiento en tiles. */
  screenDeltaToTile(dx: number, dy: number): Vec2 {
    return {
      x: dx / this.tileWidth + dy / this.tileHeight,
      y: dy / this.tileHeight - dx / this.tileWidth,
    };
  }

  /** Profundidad para Y-sorting: mayor = más cerca de la cámara. */
  depthOf(tx: number, ty: number): number {
    return tx + ty;
  }

  /** Rectángulo en pantalla que contiene un mapa de width × height tiles. */
  mapScreenBounds(width: number, height: number): { x: number; y: number; width: number; height: number } {
    const left = -height * this.halfWidth;
    const right = width * this.halfWidth;
    return { x: left, y: 0, width: right - left, height: (width + height) * this.halfHeight };
  }
}
