import type { CollisionGrid } from "../collision/CollisionGrid.js";
import { moveWithCollision } from "../collision/moveWithCollision.js";
import type { IsoProjection } from "../iso/IsoProjection.js";

export type Direction8 = "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW";
export type Axis = -1 | 0 | 1;

/**
 * Intención de movimiento en ESPACIO DE PANTALLA (arriba = hacia arriba en el
 * monitor). Es lo único que el cliente envía al servidor: nunca posiciones.
 */
export interface MoveInput {
  readonly seq: number;
  readonly dx: Axis;
  readonly dy: Axis;
  readonly run: boolean;
}

export interface MovementState {
  readonly x: number; // tiles
  readonly y: number; // tiles
  readonly facing: Direction8;
  readonly moving: boolean;
}

export interface MovementConfig {
  /** Velocidad en píxeles de pantalla por segundo (constante visual en las 8 direcciones). */
  readonly walkSpeed: number;
  readonly runMultiplier: number;
  /** Radio del cuerpo en tiles. */
  readonly radius: number;
}

export const DEFAULT_MOVEMENT: MovementConfig = { walkSpeed: 150, runMultiplier: 1.7, radius: 0.28 };

const FACINGS: Record<string, Direction8> = {
  "0,-1": "N", "1,-1": "NE", "1,0": "E", "1,1": "SE",
  "0,1": "S", "-1,1": "SW", "-1,0": "W", "-1,-1": "NW",
};

export function facingFromAxes(dx: Axis, dy: Axis, fallback: Direction8): Direction8 {
  return FACINGS[`${dx},${dy}`] ?? fallback;
}

/** Vector unitario en pantalla para una dirección (útil para interacción "delante de mí"). */
export function facingToScreenVector(facing: Direction8): { x: number; y: number } {
  const entry = Object.entries(FACINGS).find(([, f]) => f === facing);
  const [dx, dy] = (entry?.[0] ?? "0,1").split(",").map(Number) as [number, number];
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

/**
 * Paso de simulación de movimiento. Puro y determinista: el cliente lo usa para
 * predecir y el servidor para validar, con el mismo resultado.
 */
export function stepMovement(
  state: MovementState,
  input: MoveInput,
  dtSeconds: number,
  grid: CollisionGrid,
  iso: IsoProjection,
  config: MovementConfig = DEFAULT_MOVEMENT,
): MovementState {
  if (input.dx === 0 && input.dy === 0) {
    return state.moving ? { ...state, moving: false } : state;
  }
  const len = Math.hypot(input.dx, input.dy);
  const speed = config.walkSpeed * (input.run ? config.runMultiplier : 1) * dtSeconds;
  const screenDx = (input.dx / len) * speed;
  const screenDy = (input.dy / len) * speed;
  const tileDelta = iso.screenDeltaToTile(screenDx, screenDy);
  const next = moveWithCollision(grid, state, tileDelta, config.radius);
  return {
    x: next.x,
    y: next.y,
    facing: facingFromAxes(input.dx, input.dy, state.facing),
    moving: next.x !== state.x || next.y !== state.y,
  };
}
