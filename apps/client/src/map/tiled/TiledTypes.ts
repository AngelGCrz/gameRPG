/** Subconjunto del formato JSON de Tiled 1.10 que usa el juego. */
export interface TiledProperty {
  name: string;
  type: "string" | "int" | "float" | "bool" | "color" | "file" | "object" | "class";
  value: unknown;
}

export interface TiledTileLayer {
  type: "tilelayer";
  id: number;
  name: string;
  width: number;
  height: number;
  data: number[];
  visible: boolean;
  opacity: number;
  properties?: TiledProperty[];
}

export interface TiledObject {
  id: number;
  name: string;
  type?: string;
  class?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  point?: boolean;
  visible: boolean;
  properties?: TiledProperty[];
}

export interface TiledObjectGroup {
  type: "objectgroup";
  id: number;
  name: string;
  objects: TiledObject[];
  visible: boolean;
  properties?: TiledProperty[];
}

export interface TiledGroupLayer {
  type: "group";
  id: number;
  name: string;
  layers: TiledLayer[];
}

export type TiledLayer = TiledTileLayer | TiledObjectGroup | TiledGroupLayer | { type: "imagelayer"; name: string };

export interface TiledTile {
  id: number;
  properties?: TiledProperty[];
  animation?: { tileid: number; duration: number }[];
}

export interface TiledTileset {
  firstgid: number;
  name: string;
  source?: string;
  image: string;
  imagewidth: number;
  imageheight: number;
  tilewidth: number;
  tileheight: number;
  tilecount: number;
  columns: number;
  margin: number;
  spacing: number;
  tiles?: TiledTile[];
}

export interface TiledMap {
  type: "map";
  orientation: string;
  infinite: boolean;
  width: number;
  height: number;
  tilewidth: number;
  tileheight: number;
  layers: TiledLayer[];
  tilesets: TiledTileset[];
  properties?: TiledProperty[];
}
