/**
 * Rejilla de colisión estática en espacio de tiles. Fuera de los límites se
 * considera bloqueado. Se construye a partir del mapa (tiles no transitables +
 * huellas de objetos) y es idéntica en cliente y servidor.
 */
export class CollisionGrid {
  private readonly cells: Uint8Array;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.cells = new Uint8Array(width * height);
  }

  static fromRows(rows: readonly string[]): CollisionGrid {
    const height = rows.length;
    const width = rows[0]?.length ?? 0;
    const grid = new CollisionGrid(width, height);
    rows.forEach((row, y) => {
      for (let x = 0; x < width; x++) if (row[x] === "#") grid.setBlocked(x, y, true);
    });
    return grid;
  }

  inBounds(tx: number, ty: number): boolean {
    return tx >= 0 && ty >= 0 && tx < this.width && ty < this.height;
  }

  isBlocked(tx: number, ty: number): boolean {
    if (!this.inBounds(tx, ty)) return true;
    return this.cells[ty * this.width + tx] === 1;
  }

  setBlocked(tx: number, ty: number, blocked: boolean): void {
    if (!this.inBounds(tx, ty)) return;
    this.cells[ty * this.width + tx] = blocked ? 1 : 0;
  }

  /** Marca un rectángulo de tiles (huella de edificio, roca grande…). */
  blockRect(tx: number, ty: number, w: number, h: number): void {
    for (let y = ty; y < ty + h; y++) for (let x = tx; x < tx + w; x++) this.setBlocked(x, y, true);
  }
}
