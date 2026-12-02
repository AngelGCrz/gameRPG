import { Container } from "pixi.js";

/**
 * Capas fijas del mundo. `root` es lo que mueve la cámara.
 *  - ground: suelo por chunks (render group: transformaciones en GPU, casi estático);
 *  - entities: todo lo que tiene altura (árboles, edificios, actores), ordenado por profundidad;
 *  - overlay: marcadores y depuración, siempre encima.
 */
export class RenderLayers {
  readonly root = new Container({ label: "world" });
  readonly ground = new Container({ label: "ground", isRenderGroup: true });
  readonly entities = new Container({ label: "entities", sortableChildren: true });
  readonly overlay = new Container({ label: "overlay" });

  constructor(stage: Container) {
    this.root.addChild(this.ground, this.entities, this.overlay);
    stage.addChild(this.root);
  }

  /** Vacía las capas al cambiar de mapa (las texturas compartidas no se destruyen aquí). */
  clear(): void {
    for (const layer of [this.ground, this.entities, this.overlay]) {
      for (const child of layer.removeChildren()) child.destroy({ children: true });
    }
  }
}
