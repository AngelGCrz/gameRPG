import { Assets, Rectangle, Sprite, Texture, type Container, type Renderer } from "pixi.js";
import type { MapData } from "../map/MapData";
import type { SpeciesDef } from "@aetherbound/game-core";
import { drawPlaceholder } from "./PlaceholderArt";

/** Textura + punto de anclaje (apoyo en el suelo) normalizado. */
export interface SpriteDef {
  readonly texture: Texture;
  readonly anchorX: number;
  readonly anchorY: number;
}

/** Tabla gid → textura para los tiles de un mapa. */
export type TileTextures = ReadonlyMap<number, Texture>;

/**
 * Único punto de acceso a recursos gráficos.
 *  - Tilesets: imágenes cargadas con `Assets` y troceadas en texturas por gid.
 *  - Sprites: por clave ("tree:oak", "char:player:front"…). Si no hay arte registrado,
 *    se genera un marcador de posición con Graphics → renderer.generateTexture.
 */
export class AssetManager {
  private readonly sprites = new Map<string, SpriteDef>();
  private readonly generated = new Set<Texture>();
  private readonly portraits = new Map<string, Promise<string>>();
  private readonly registered = new Set<string>();
  private readonly tilesetUsers = new Map<string, number>();
  private species: ReadonlyMap<string, SpeciesDef> = new Map();

  constructor(
    private readonly renderer: Renderer,
    private readonly tileWidth: number,
    private readonly tileHeight: number,
  ) {}

  /** Datos de especie (apariencia) para generar el arte provisional de criaturas. */
  setSpecies(species: ReadonlyMap<string, SpeciesDef>): void {
    this.species = species;
  }

  /** Registra arte final para una clave (p. ej. desde un spritesheet). Tiene prioridad sobre el marcador. */
  registerSprite(key: string, def: SpriteDef): void {
    this.sprites.set(key, def);
    this.registered.add(key);
  }

  sprite(key: string): SpriteDef {
    const cached = this.sprites.get(key);
    if (cached) return cached;
    const graphics = drawPlaceholder(key, {
      halfTileW: this.tileWidth / 2,
      halfTileH: this.tileHeight / 2,
      species: (k) => this.species.get(k),
    });
    let def: SpriteDef;
    if (!graphics) {
      console.warn(`[assets] sin arte para "${key}"`);
      def = { texture: Texture.WHITE, anchorX: 0.5, anchorY: 1 };
    } else {
      const bounds = graphics.getLocalBounds();
      const texture = this.renderer.generateTexture({ target: graphics, resolution: 2, antialias: true });
      graphics.destroy();
      this.generated.add(texture);
      def = { texture, anchorX: -bounds.minX / bounds.width, anchorY: -bounds.minY / bounds.height };
    }
    this.sprites.set(key, def);
    return def;
  }

  async loadTileTextures(map: MapData): Promise<TileTextures> {
    const out = new Map<number, Texture>();
    for (const ts of map.tilesets) {
      const base = await Assets.load<Texture>(ts.imageUrl);
      base.source.scaleMode = "nearest";
      this.tilesetUsers.set(ts.imageUrl, (this.tilesetUsers.get(ts.imageUrl) ?? 0) + 1);
      for (let i = 0; i < ts.tileCount; i++) {
        const col = i % ts.columns;
        const row = Math.floor(i / ts.columns);
        const frame = new Rectangle(
          ts.margin + col * (ts.tileWidth + ts.spacing),
          ts.margin + row * (ts.tileHeight + ts.spacing),
          ts.tileWidth,
          ts.tileHeight,
        );
        out.set(ts.firstGid + i, new Texture({ source: base.source, frame }));
      }
    }
    return out;
  }

  /** Libera los tilesets de un mapa cuando ningún mapa cargado los usa. */
  async releaseTileTextures(map: MapData, textures: TileTextures): Promise<void> {
    for (const texture of textures.values()) texture.destroy(false);
    for (const ts of map.tilesets) {
      const users = (this.tilesetUsers.get(ts.imageUrl) ?? 1) - 1;
      this.tilesetUsers.set(ts.imageUrl, users);
      if (users <= 0) await Assets.unload(ts.imageUrl);
    }
  }

  /**
   * Imagen (data URL) para la interfaz HTML: retratos de colección y combate.
   * Se renderiza a alta resolución desde el dibujo original (o desde el arte
   * registrado), no ampliando la textura pequeña del mundo.
   */
  portrait(key: string, extract: (target: Container, resolution: number) => Promise<string>): Promise<string> {
    const cached = this.portraits.get(key);
    if (cached) return cached;
    const registered = this.registered.has(key) ? this.sprites.get(key) : undefined;
    const target: Container =
      (registered ? null : drawPlaceholder(key, { halfTileW: this.tileWidth / 2, halfTileH: this.tileHeight / 2, species: (k) => this.species.get(k) })) ??
      new Sprite(this.sprite(key).texture);
    const promise = extract(target, 4).finally(() => target.destroy());
    this.portraits.set(key, promise);
    return promise;
  }

  destroy(): void {
    for (const texture of this.generated) texture.destroy(true);
    this.generated.clear();
    this.sprites.clear();
  }
}
