import type { CollisionGrid, IsoProjection, MoveInput, MovementState } from "@aetherbound/game-core";

/** Confirmación del servidor: estado autoritativo tras procesar la entrada `seq`. */
export interface MovementAck {
  readonly seq: number;
  readonly state: MovementState;
}

export interface MovementContext {
  readonly grid: CollisionGrid;
  readonly iso: IsoProjection;
}

/**
 * Contrato con quien tiene la autoridad del movimiento. Hoy: LocalAuthority
 * (simula el servidor en el navegador). Mañana: SocketAuthority, que envía
 * `move.input` por WebSocket y recibe `world.snapshot` con ackSeq.
 * El PlayerController no cambia al pasar de uno a otro.
 */
export interface MovementAuthority {
  submit(input: MoveInput): void;
  /** Avanza el reloj interno (solo relevante en la autoridad local). */
  update(dtSeconds: number): void;
  onAck(listener: (ack: MovementAck) => void): () => void;
  /** Cambio de mapa o teletransporte decidido por el servidor. */
  reset(state: MovementState, context: MovementContext): void;
}
