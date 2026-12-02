import { stepMovement, type MoveInput, type MovementState } from "@aetherbound/game-core";
import type { GameModeStore } from "../../core/events";
import type { InputManager } from "../../input/InputManager";
import type { MovementAck, MovementAuthority } from "../../net/MovementAuthority";
import type { World } from "../World";
import type { GameSystem } from "./GameSystem";

/**
 * Movimiento del jugador local con predicción del lado del cliente:
 *  1. lee los ejes de entrada y crea un MoveInput con número de secuencia;
 *  2. lo aplica al instante (predicción) con game-core/stepMovement;
 *  3. lo envía a la autoridad y lo guarda como pendiente;
 *  4. al llegar la confirmación (ack), parte del estado autoritativo y reaplica
 *     las entradas pendientes (reconciliación).
 */
export class PlayerController implements GameSystem {
  private seq = 0;
  private pending: MoveInput[] = [];
  private readonly unsubscribe: () => void;
  /** Número de correcciones aplicadas (para depuración). */
  corrections = 0;

  constructor(
    private readonly world: World,
    private readonly input: InputManager,
    private readonly authority: MovementAuthority,
    private readonly mode: GameModeStore,
    private readonly stepSeconds: number,
  ) {
    this.unsubscribe = authority.onAck((ack) => this.reconcile(ack));
    authority.reset(this.currentState(), { grid: world.grid, iso: world.iso });
  }

  fixedUpdate(dt: number): void {
    const axes = this.mode.mode === "explore" ? this.input.axes() : { dx: 0, dy: 0, run: false } as const;
    const move: MoveInput = { seq: ++this.seq, dx: axes.dx, dy: axes.dy, run: axes.run };
    this.apply(stepMovement(this.currentState(), move, dt, this.world.grid, this.world.iso));
    this.pending.push(move);
    this.authority.submit(move);
  }

  get pendingInputs(): number {
    return this.pending.length;
  }

  dispose(): void {
    this.unsubscribe();
  }

  private reconcile(ack: MovementAck): void {
    this.pending = this.pending.filter((p) => p.seq > ack.seq);
    let state = ack.state;
    for (const p of this.pending) state = stepMovement(state, p, this.stepSeconds, this.world.grid, this.world.iso);
    const p = this.world.player;
    if (Math.abs(state.x - p.x) > 1e-4 || Math.abs(state.y - p.y) > 1e-4) {
      this.corrections++;
      this.apply(state);
    }
  }

  private currentState(): MovementState {
    const p = this.world.player;
    return { x: p.x, y: p.y, facing: p.facing, moving: p.moving };
  }

  private apply(state: MovementState): void {
    const p = this.world.player;
    p.x = state.x;
    p.y = state.y;
    p.facing = state.facing;
    p.moving = state.moving;
  }
}
