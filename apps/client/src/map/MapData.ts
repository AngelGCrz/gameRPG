/** Modelo de mapa del juego, independiente del editor (Tiled) y de PixiJS. */
export type PropValue = string | number | boolean;
export type Props = Readonly<Record<string, PropValue>>;

export interface TilesetDef {
  readonly firstGid: number;
  readonly name: string;
  readonly imageUrl: string;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly columns: number;
  readonly tileCount: number;
  readonly margin: number;
  readonly spacing: number;
}

export interface TileAnimationFrame {
  readonly gid: number;
  readonly durationMs: number;
}

export interface TileDef {
  readonly gid: number;
  readonly walkable: boolean;
  readonly terrain: string | null;
  readonly animation: readonly TileAnimationFrame[] | null;
}

export interface TileLayerData {
  readonly name: string;
  /** gid por celda (0 = vacío), fila a fila. */
  readonly data: Uint32Array;
  readonly visible: boolean;
  readonly opacity: number;
  /** Capa de solo colisión: todo tile no vacío bloquea y no se dibuja. */
  readonly collisionOnly: boolean;
}

/** Objeto genérico del mapa en coordenadas de tile. */
export interface MapObject {
  readonly id: number;
  readonly name: string;
  readonly type: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly isPoint: boolean;
  readonly props: Props;
}

export interface MapData {
  readonly key: string;
  readonly displayName: string;
  readonly music: string | null;
  /** Región de entorno (hora/clima) en el servidor. */
  readonly region: string;
  readonly width: number;
  readonly height: number;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly tilesets: readonly TilesetDef[];
  readonly tiles: ReadonlyMap<number, TileDef>;
  readonly tileLayers: readonly TileLayerData[];
  readonly objects: readonly MapObject[];
}

export const GID_MASK = 0x1fffffff; // Tiled guarda flags de volteo en los 3 bits altos
