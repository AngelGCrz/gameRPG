/** Un sistema de juego: lógica que corre en cada paso fijo de simulación. */
export interface GameSystem {
  fixedUpdate(dt: number): void;
  dispose?(): void;
}
