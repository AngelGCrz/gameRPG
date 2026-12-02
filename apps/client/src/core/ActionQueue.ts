export type Action = "interact" | "cancel" | "collection" | "inventory" | "journal";

/**
 * Acciones discretas del jugador (pulsaciones). Se consumen una sola vez, en el
 * paso fijo, por el primer sistema al que le correspondan según el modo de juego.
 * Evita que la misma pulsación abra un diálogo y avance su primera línea.
 */
export class ActionQueue {
  private readonly pending = new Set<Action>();

  push(action: Action): void {
    this.pending.add(action);
  }

  consume(action: Action): boolean {
    return this.pending.delete(action);
  }

  clear(): void {
    this.pending.clear();
  }
}
