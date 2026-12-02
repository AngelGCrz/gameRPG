import type { Vec2 } from "@aetherbound/game-core";
import type { Container } from "pixi.js";
import { CONFIG } from "../core/config";
import type { Rect } from "../render/Rect";

export interface ScreenSize {
  readonly width: number;
  readonly height: number;
}

/**
 * Cámara 2D: sigue a un objetivo con suavizado exponencial (independiente del
 * framerate), zoom suave, límites del mapa y adaptación a la resolución.
 * Trabaja en píxeles de mundo (espacio de pantalla isométrico antes de cámara).
 */
export class Camera {
  x = 0;
  y = 0;
  zoom = 1;
  private userZoom = 1;
  private targetUserZoom = 1;
  private bounds: Rect | null = null;
  private target: (() => Vec2) | null = null;

  constructor(
    private readonly root: Container,
    private readonly screen: () => ScreenSize,
  ) {}

  follow(target: () => Vec2): void {
    this.target = target;
  }

  setBounds(bounds: Rect): void {
    this.bounds = bounds;
  }

  zoomSteps(steps: number): void {
    const { min, max, step } = CONFIG.zoom;
    this.targetUserZoom = Math.min(max, Math.max(min, this.targetUserZoom * step ** steps));
  }

  /** Coloca la cámara en el objetivo sin suavizado (al cargar un mapa). */
  snap(): void {
    if (this.target) {
      const t = this.target();
      this.x = t.x;
      this.y = t.y;
    }
    this.userZoom = this.targetUserZoom;
    this.apply();
  }

  update(dtSeconds: number): void {
    const { followSharpness, zoomSharpness } = CONFIG.camera;
    this.userZoom += (this.targetUserZoom - this.userZoom) * (1 - Math.exp(-zoomSharpness * dtSeconds));
    if (this.target) {
      const t = this.target();
      const k = 1 - Math.exp(-followSharpness * dtSeconds);
      this.x += (t.x - this.x) * k;
      this.y += (t.y - this.y) * k;
    }
    this.apply();
  }

  /** Rectángulo visible en píxeles de mundo, con margen opcional. */
  viewRect(margin = 0): Rect {
    const { width, height } = this.screen();
    const hw = width / 2 / this.zoom + margin;
    const hh = height / 2 / this.zoom + margin;
    return { x: this.x - hw, y: this.y - hh, width: hw * 2, height: hh * 2 };
  }

  private apply(): void {
    const { width, height } = this.screen();
    // Zoom base proporcional a la altura de la ventana: misma porción de mundo en 720p y 4K.
    const base = Math.min(3, Math.max(0.75, height / CONFIG.zoom.referenceHeight));
    this.zoom = base * this.userZoom;
    this.clampToBounds(width, height);
    this.root.scale.set(this.zoom);
    // Posición entera en pantalla para evitar costuras entre tiles.
    this.root.position.set(Math.round(width / 2 - this.x * this.zoom), Math.round(height / 2 - this.y * this.zoom));
  }

  private clampToBounds(width: number, height: number): void {
    const b = this.bounds;
    if (!b) return;
    const hw = width / 2 / this.zoom;
    const hh = height / 2 / this.zoom;
    this.x = b.width <= hw * 2 ? b.x + b.width / 2 : Math.min(b.x + b.width - hw, Math.max(b.x + hw, this.x));
    this.y = b.height <= hh * 2 ? b.y + b.height / 2 : Math.min(b.y + b.height - hh, Math.max(b.y + hh, this.y));
  }
}
