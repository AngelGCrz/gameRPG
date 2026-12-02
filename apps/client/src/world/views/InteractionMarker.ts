import { Graphics } from "pixi.js";

/** Indicador que flota sobre el objeto con el que se puede interactuar. */
export class InteractionMarker extends Graphics {
  private clock = 0;

  constructor() {
    super();
    this.poly([-7, -10, 7, -10, 0, 0]).fill(0xfff3b0).stroke({ width: 2, color: 0x1d1d28 });
    this.visible = false;
  }

  showAt(x: number, y: number, height: number, dtSeconds: number): void {
    this.clock += dtSeconds;
    this.visible = true;
    this.position.set(x, y - height - 14 - Math.abs(Math.sin(this.clock * 4)) * 5);
  }

  hide(): void {
    this.visible = false;
  }
}
