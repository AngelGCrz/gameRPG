/**
 * Bucle de simulación de paso fijo. La lógica corre a frecuencia constante
 * (igual que el servidor) y el render interpola con `alpha`.
 */
export class FixedStepLoop {
  private accumulator = 0;

  constructor(
    readonly stepSeconds: number,
    private readonly maxStepsPerFrame = 5,
  ) {}

  /** Avanza el tiempo y ejecuta los pasos necesarios. Devuelve alpha ∈ [0,1) para interpolar. */
  advance(frameSeconds: number, step: (dt: number) => void): number {
    this.accumulator += Math.min(frameSeconds, this.stepSeconds * this.maxStepsPerFrame);
    while (this.accumulator >= this.stepSeconds) {
      step(this.stepSeconds);
      this.accumulator -= this.stepSeconds;
    }
    return this.accumulator / this.stepSeconds;
  }

  reset(): void {
    this.accumulator = 0;
  }
}
