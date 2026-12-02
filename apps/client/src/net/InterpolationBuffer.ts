/**
 * Búfer de interpolación para entidades remotas (otros jugadores, criaturas del
 * servidor). Se dibujan `delayMs` en el pasado, interpolando entre los dos
 * snapshots que rodean ese instante. Así el movimiento es suave aunque los
 * snapshots lleguen a 10 Hz y con jitter.
 */
export interface Positioned {
  readonly x: number;
  readonly y: number;
}

export class InterpolationBuffer<T extends Positioned> {
  private readonly samples: { t: number; value: T }[] = [];

  constructor(
    private readonly delayMs = 100,
    private readonly capacity = 32,
  ) {}

  push(timeMs: number, value: T): void {
    const last = this.samples[this.samples.length - 1];
    if (last && timeMs <= last.t) return; // fuera de orden: se descarta
    this.samples.push({ t: timeMs, value });
    if (this.samples.length > this.capacity) this.samples.shift();
  }

  /** Posición interpolada para el instante nowMs (se aplica el retraso internamente). */
  sample(nowMs: number): { x: number; y: number; value: T } | null {
    const t = nowMs - this.delayMs;
    const first = this.samples[0];
    if (!first) return null;
    if (t <= first.t) return { x: first.value.x, y: first.value.y, value: first.value };
    for (let i = this.samples.length - 1; i > 0; i--) {
      const a = this.samples[i - 1]!;
      const b = this.samples[i]!;
      if (t >= a.t) {
        const k = Math.min(1, (t - a.t) / (b.t - a.t));
        return { x: a.value.x + (b.value.x - a.value.x) * k, y: a.value.y + (b.value.y - a.value.y) * k, value: k < 0.5 ? a.value : b.value };
      }
    }
    const last = this.samples[this.samples.length - 1]!;
    return { x: last.value.x, y: last.value.y, value: last.value };
  }
}
