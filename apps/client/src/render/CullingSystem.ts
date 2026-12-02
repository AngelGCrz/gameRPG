import type { Container } from "pixi.js";
import { intersects, type Rect } from "./Rect";

interface CullEntry {
  readonly node: Container;
  readonly bounds: Rect | (() => Rect);
}

/**
 * Culling explícito por rectángulo de vista: oculta (visible = false) lo que
 * queda fuera de la cámara. Con bounds precalculados para lo estático es más
 * barato que calcular los bounds globales de cada nodo en cada frame.
 */
export class CullingSystem {
  private entries: CullEntry[] = [];
  visibleCount = 0;

  add(node: Container, bounds: Rect | (() => Rect)): void {
    this.entries.push({ node, bounds });
  }

  remove(node: Container): void {
    this.entries = this.entries.filter((e) => e.node !== node);
  }

  clear(): void {
    this.entries = [];
  }

  update(view: Rect): void {
    let count = 0;
    for (const e of this.entries) {
      const b = typeof e.bounds === "function" ? e.bounds() : e.bounds;
      const visible = intersects(b, view);
      if (e.node.visible !== visible) e.node.visible = visible;
      if (visible) count++;
    }
    this.visibleCount = count;
  }
}
