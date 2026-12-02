import { el } from "../dom";

/**
 * Minijuego de Sintonía: anillos que se cierran sobre el sello. El jugador pulsa
 * Espacio / E / clic cuando cada anillo toca el círculo. Solo mide tiempos; la
 * puntuación y la probabilidad las calcula el servidor con esos tiempos.
 */
export class SyncMinigame {
  readonly root = el("div", "sync hidden");
  private readonly stage = el("div", "sync-stage");
  private readonly feedback = el("div", "sync-feedback");

  constructor() {
    const target = el("div", "sync-target");
    this.stage.append(target);
    this.root.append(el("div", "sync-title", "Sintonía"), this.stage, el("div", "sync-hint", "Pulsa ESPACIO (o haz clic) cuando cada anillo toque el sello"), this.feedback);
  }

  /** Ejecuta el minijuego y devuelve los tiempos de pulsación (ms desde el inicio). */
  run(pulsesMs: readonly number[]): Promise<number[]> {
    const RING_MS = 650; // duración del cierre de cada anillo
    const presses: number[] = [];
    const start = performance.now();
    const end = (pulsesMs[pulsesMs.length - 1] ?? 0) + 450;
    this.feedback.textContent = "";
    this.root.classList.remove("hidden");
    const rings = pulsesMs.map((t) => {
      const ring = el("div", "sync-ring");
      ring.style.animationDelay = `${t - RING_MS}ms`;
      ring.style.animationDuration = `${RING_MS}ms`;
      this.stage.append(ring);
      return { ring, t };
    });
    const press = () => {
      const now = performance.now() - start;
      presses.push(Math.round(now));
      const nearest = Math.min(...pulsesMs.map((t) => Math.abs(t - now)));
      this.feedback.textContent = nearest <= 80 ? "¡Perfecto!" : nearest <= 180 ? "Bien" : "Fallo";
      this.feedback.className = `sync-feedback ${nearest <= 80 ? "perfect" : nearest <= 180 ? "good" : "miss"}`;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || !["Space", "KeyE", "Enter"].includes(e.code)) return;
      e.preventDefault();
      e.stopPropagation();
      press();
    };
    window.addEventListener("keydown", onKey, true);
    this.stage.addEventListener("pointerdown", press);
    return new Promise((resolve) => {
      setTimeout(() => {
        window.removeEventListener("keydown", onKey, true);
        this.stage.removeEventListener("pointerdown", press);
        rings.forEach((r) => r.ring.remove());
        this.root.classList.add("hidden");
        resolve(presses.slice(0, 8));
      }, end);
    });
  }
}
