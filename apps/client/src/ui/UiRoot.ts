import type { GameEventBus } from "../core/events";
import { el } from "./dom";
import { TIME_LABELS, WEATHER_LABELS } from "./format";

export interface DebugStats {
  fps: number;
  map: string;
  tile: string;
  visible: number;
  pending: number;
  corrections: number;
  latencyMs: number;
}

/**
 * Capa de interfaz HTML/CSS sobre el canvas. Solo escucha eventos del bus y
 * emite intenciones; no contiene reglas de juego. Las pantallas grandes
 * (combate, colección, inicial) se montan con `mount`.
 */
export class UiRoot {
  private readonly mapName = el("div", "hud-map");
  private readonly prompt = el("div", "prompt hidden");
  private readonly dialogue = el("div", "dialogue hidden");
  private readonly dialogueSpeaker = el("div", "dialogue-speaker");
  private readonly dialogueText = el("div", "dialogue-text");
  private readonly dialogueHint = el("div", "dialogue-hint");
  private readonly env = el("div", "hud-env");
  private readonly toasts = el("div", "toasts");
  private readonly fader = el("div", "fader black");
  private readonly debugPanel = el("pre", "debug hidden");
  private readonly disposers: (() => void)[] = [];

  constructor(
    private readonly root: HTMLElement,
    bus: GameEventBus,
    debugVisible = false,
  ) {
    this.debugPanel.classList.toggle("hidden", !debugVisible);
    const help = el("div", "hud-help", `WASD/flechas: mover · Shift: correr · E/Espacio: interactuar · C: colección · I: inventario · J: misiones · Rueda o +/−: zoom · F3: depuración${debugVisible ? " · N/K: hora/clima" : ""}`);
    this.dialogue.append(this.dialogueSpeaker, this.dialogueText, this.dialogueHint);

    root.append(this.mapName, this.env, help, this.prompt, this.dialogue, this.debugPanel, this.toasts, this.fader);

    this.disposers.push(
      bus.on("map:loaded", ({ displayName }) => this.showMapName(displayName)),
      bus.on("interaction:target", ({ targetId, verb, name }) => {
        this.prompt.textContent = targetId ? `E — ${verb} ${name}` : "";
        this.prompt.classList.toggle("hidden", !targetId);
      }),
      bus.on("dialogue:line", ({ speaker, text, index, total }) => {
        this.dialogueSpeaker.textContent = speaker;
        this.dialogueText.textContent = text;
        this.dialogueHint.textContent = index + 1 < total ? "E ▸ continuar" : "E ▸ cerrar";
        this.dialogue.classList.remove("hidden");
      }),
      bus.on("dialogue:closed", () => this.dialogue.classList.add("hidden")),
      bus.on("mode:changed", ({ mode }) => {
        if (mode !== "explore") this.prompt.classList.add("hidden");
      }),
      bus.on("environment:changed", (env) => {
        this.env.textContent = env.indoor ? `${TIME_LABELS[env.timeOfDay]} · Interior` : `${TIME_LABELS[env.timeOfDay]} · ${WEATHER_LABELS[env.weather]}`;
        this.env.dataset["time"] = env.timeOfDay;
      }),
      bus.on("toast", ({ text, kind }) => this.toast(text, kind ?? "info")),
      bus.on("debug:toggle", () => this.debugPanel.classList.toggle("hidden")),
    );
  }

  get debugVisible(): boolean {
    return !this.debugPanel.classList.contains("hidden");
  }

  setDebugStats(s: DebugStats): void {
    if (!this.debugVisible) return;
    this.debugPanel.textContent =
      `FPS ${s.fps.toFixed(0)}\nmapa ${s.map}\ntile ${s.tile}\nnodos visibles ${s.visible}\n` +
      `entradas pendientes ${s.pending}\ncorrecciones ${s.corrections}\nlatencia simulada ${s.latencyMs} ms`;
  }

  fade(toBlack: boolean): Promise<void> {
    this.fader.classList.toggle("black", toBlack);
    return new Promise((resolve) => setTimeout(resolve, 280));
  }

  /** Añade una pantalla (combate, colección…) a la capa de UI. */
  mount(node: HTMLElement): void {
    this.root.insertBefore(node, this.fader);
  }

  toast(text: string, kind: "info" | "error" | "success"): void {
    const t = el("div", `toast ${kind}`, text);
    this.toasts.append(t);
    setTimeout(() => t.classList.add("out"), 3200);
    setTimeout(() => t.remove(), 3700);
  }

  showError(message: string): void {
    const box = el("div", "error", message);
    this.root.append(box);
  }

  dispose(): void {
    this.disposers.forEach((d) => d());
    this.root.replaceChildren();
  }

  private showMapName(name: string): void {
    this.mapName.textContent = name;
    this.mapName.classList.remove("show");
    void this.mapName.offsetWidth; // reinicia la animación CSS
    this.mapName.classList.add("show");
  }
}
