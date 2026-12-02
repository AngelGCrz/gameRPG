import { stepMovement, type MoveInput, type MovementState } from "@aetherbound/game-core";
import type { MovementAck, MovementAuthority, MovementContext } from "./MovementAuthority";

interface InFlight<T> {
  readonly at: number;
  readonly value: T;
}

/**
 * Servidor simulado en el cliente. Ejecuta EXACTAMENTE la misma función
 * (game-core/stepMovement) que ejecutará el servidor real, con latencia
 * configurable para ejercitar la predicción y la reconciliación.
 */
export class LocalAuthority implements MovementAuthority {
  private state: MovementState | null = null;
  private context: MovementContext | null = null;
  private clock = 0;
  private readonly inbound: InFlight<MoveInput>[] = [];
  private readonly outbound: InFlight<MovementAck>[] = [];
  private readonly listeners = new Set<(ack: MovementAck) => void>();

  constructor(
    private readonly stepSeconds: number,
    private readonly latencyMs = 0,
  ) {}

  submit(input: MoveInput): void {
    this.inbound.push({ at: this.clock + this.latencyMs / 2000, value: input });
  }

  update(dtSeconds: number): void {
    this.clock += dtSeconds;
    while (this.inbound.length && this.inbound[0]!.at <= this.clock) {
      const input = this.inbound.shift()!.value;
      if (!this.state || !this.context) continue;
      this.state = stepMovement(this.state, input, this.stepSeconds, this.context.grid, this.context.iso);
      this.outbound.push({ at: this.clock + this.latencyMs / 2000, value: { seq: input.seq, state: this.state } });
    }
    while (this.outbound.length && this.outbound[0]!.at <= this.clock) {
      const ack = this.outbound.shift()!.value;
      for (const listener of this.listeners) listener(ack);
    }
  }

  onAck(listener: (ack: MovementAck) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  reset(state: MovementState, context: MovementContext): void {
    this.state = state;
    this.context = context;
    this.inbound.length = 0;
    this.outbound.length = 0;
  }
}
