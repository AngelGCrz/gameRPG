import type { Axis } from "@aetherbound/game-core";
import type { ActionQueue } from "../core/ActionQueue";
import type { GameEventBus } from "../core/events";

export interface MoveAxes {
  readonly dx: Axis;
  readonly dy: Axis;
  readonly run: boolean;
}

const UP = ["KeyW", "ArrowUp"];
const DOWN = ["KeyS", "ArrowDown"];
const LEFT = ["KeyA", "ArrowLeft"];
const RIGHT = ["KeyD", "ArrowRight"];
const RUN = ["ShiftLeft", "ShiftRight"];
const INTERACT = ["KeyE", "Space", "Enter"];

/**
 * Traduce teclado y rueda en intenciones. No mueve nada: el PlayerController
 * lee los ejes y los convierte en MoveInput.
 */
export class InputManager {
  private readonly down = new Set<string>();
  /** Teclas pulsadas desde la última lectura: un toque más corto que un paso de simulación no se pierde. */
  private readonly tapped = new Set<string>();
  private readonly zoomListeners = new Set<(factor: number) => void>();
  private readonly disposers: (() => void)[] = [];

  constructor(
    private readonly bus: GameEventBus,
    private readonly actions: ActionQueue,
    canvas: HTMLCanvasElement,
  ) {
    this.listen(window, "keydown", (e) => this.onKeyDown(e as KeyboardEvent));
    this.listen(window, "keyup", (e) => this.down.delete((e as KeyboardEvent).code));
    this.listen(window, "blur", () => {
      this.down.clear();
      this.tapped.clear();
    });
    this.listen(canvas, "wheel", (e) => {
      const wheel = e as WheelEvent;
      wheel.preventDefault();
      this.emitZoom(wheel.deltaY < 0 ? 1 : -1);
    }, { passive: false });
  }

  axes(): MoveAxes {
    const pressed = (codes: string[]) => codes.some((c) => this.down.has(c) || this.tapped.has(c));
    const dx = ((pressed(RIGHT) ? 1 : 0) - (pressed(LEFT) ? 1 : 0)) as Axis;
    const dy = ((pressed(DOWN) ? 1 : 0) - (pressed(UP) ? 1 : 0)) as Axis;
    const run = pressed(RUN);
    this.tapped.clear();
    return { dx, dy, run };
  }

  /** factor > 0 acerca, < 0 aleja (en pasos). */
  onZoom(listener: (steps: number) => void): () => void {
    this.zoomListeners.add(listener);
    return () => this.zoomListeners.delete(listener);
  }

  dispose(): void {
    this.disposers.forEach((d) => d());
    this.zoomListeners.clear();
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (e.target instanceof HTMLElement && e.target.closest("button, input, textarea")) return;
    this.down.add(e.code);
    this.tapped.add(e.code);
    if ([...UP, ...DOWN, ...LEFT, ...RIGHT, "Space"].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    if (INTERACT.includes(e.code)) this.actions.push("interact");
    else if (e.code === "Escape") this.actions.push("cancel");
    else if (e.code === "KeyI") this.actions.push("inventory");
    else if (e.code === "KeyJ") this.actions.push("journal");
    else if (e.code === "KeyC" || e.code === "Tab") {
      e.preventDefault();
      this.actions.push("collection");
    }
    else if (e.code === "F3" || e.code === "Backquote") {
      e.preventDefault();
      this.bus.emit("debug:toggle", {});
    } else if (e.code === "Equal" || e.code === "NumpadAdd") this.emitZoom(1);
    else if (e.code === "Minus" || e.code === "NumpadSubtract") this.emitZoom(-1);
  }

  private emitZoom(steps: number): void {
    for (const l of this.zoomListeners) l(steps);
  }

  private listen(target: EventTarget, type: string, fn: (e: Event) => void, opts?: AddEventListenerOptions): void {
    target.addEventListener(type, fn, opts);
    this.disposers.push(() => target.removeEventListener(type, fn, opts));
  }
}
