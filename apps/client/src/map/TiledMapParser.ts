import { GID_MASK, type MapData, type MapObject, type Props, type PropValue, type TileDef, type TileLayerData, type TilesetDef } from "./MapData";
import type { TiledLayer, TiledMap, TiledObject, TiledProperty, TiledTileset } from "./tiled/TiledTypes";

export class MapFormatError extends Error {
  constructor(mapKey: string, message: string) {
    super(`[mapa ${mapKey}] ${message}`);
    this.name = "MapFormatError";
  }
}

/**
 * Convierte un mapa exportado por Tiled (JSON, orientación isométrica) al modelo
 * del juego. Puro: no toca PixiJS ni la red, así que se prueba en Node.
 */
export function parseTiledMap(key: string, raw: unknown, baseUrl: string): MapData {
  const map = raw as TiledMap;
  const fail = (msg: string): never => {
    throw new MapFormatError(key, msg);
  };

  if (!map || map.type !== "map") fail("no es un mapa de Tiled (falta type: \"map\")");
  if (map.orientation !== "isometric") fail(`orientación "${map.orientation}" no soportada; usa "isometric"`);
  if (map.infinite) fail("los mapas infinitos no están soportados; desactiva \"Infinite\" en Tiled");
  if (!Number.isInteger(map.width) || !Number.isInteger(map.height)) fail("width/height inválidos");

  const tilesets = map.tilesets.map((ts) => parseTileset(key, ts, baseUrl));
  const tiles = new Map<number, TileDef>();
  map.tilesets.forEach((ts) => collectTileDefs(ts, tiles));

  const tileLayers: TileLayerData[] = [];
  const objects: MapObject[] = [];
  walkLayers(map.layers, (layer) => {
    if (layer.type === "tilelayer") {
      if (layer.data.length !== map.width * map.height) fail(`la capa "${layer.name}" no tiene ${map.width * map.height} celdas (¿formato CSV/base64 comprimido?). Exporta como JSON sin compresión`);
      const props = toProps(layer.properties);
      tileLayers.push({
        name: layer.name,
        data: Uint32Array.from(layer.data, (gid) => gid & GID_MASK),
        visible: layer.visible,
        opacity: layer.opacity,
        collisionOnly: props["collision"] === true,
      });
    } else if (layer.type === "objectgroup") {
      for (const obj of layer.objects) if (obj.visible !== false) objects.push(toMapObject(obj, map.tileheight));
    }
  });

  const props = toProps(map.properties);
  return {
    key,
    displayName: typeof props["displayName"] === "string" ? props["displayName"] : key,
    music: typeof props["music"] === "string" ? props["music"] : null,
    region: typeof props["region"] === "string" ? props["region"] : key,
    width: map.width,
    height: map.height,
    tileWidth: map.tilewidth,
    tileHeight: map.tileheight,
    tilesets,
    tiles,
    tileLayers,
    objects,
  };
}

function walkLayers(layers: readonly TiledLayer[], visit: (layer: TiledLayer) => void): void {
  for (const layer of layers) {
    if (layer.type === "group") walkLayers(layer.layers, visit);
    else visit(layer);
  }
}

function parseTileset(key: string, ts: TiledTileset, baseUrl: string): TilesetDef {
  if (ts.source) throw new MapFormatError(key, `tileset externo "${ts.source}": incrústalo en el mapa (Tiled → Tileset → Embed Tileset)`);
  if (!ts.image) throw new MapFormatError(key, `el tileset "${ts.name}" no es de imagen única (colecciones de imágenes no soportadas)`);
  return {
    firstGid: ts.firstgid,
    name: ts.name,
    imageUrl: new URL(ts.image, new URL(baseUrl, "http://local/")).pathname,
    tileWidth: ts.tilewidth,
    tileHeight: ts.tileheight,
    columns: ts.columns,
    tileCount: ts.tilecount,
    margin: ts.margin ?? 0,
    spacing: ts.spacing ?? 0,
  };
}

function collectTileDefs(ts: TiledTileset, out: Map<number, TileDef>): void {
  for (let id = 0; id < ts.tilecount; id++) {
    const gid = ts.firstgid + id;
    const tile = ts.tiles?.find((t) => t.id === id);
    const props = toProps(tile?.properties);
    out.set(gid, {
      gid,
      walkable: props["walkable"] !== false,
      terrain: typeof props["terrain"] === "string" ? props["terrain"] : null,
      animation: tile?.animation?.length
        ? tile.animation.map((f) => ({ gid: ts.firstgid + f.tileid, durationMs: f.duration }))
        : null,
    });
  }
}

function toMapObject(obj: TiledObject, tileHeight: number): MapObject {
  // En mapas isométricos de Tiled, las coordenadas de objeto usan tileheight en ambos ejes.
  return {
    id: obj.id,
    name: obj.name,
    type: obj.type || obj.class || "",
    x: obj.x / tileHeight,
    y: obj.y / tileHeight,
    width: obj.width / tileHeight,
    height: obj.height / tileHeight,
    isPoint: obj.point === true || (obj.width === 0 && obj.height === 0),
    props: toProps(obj.properties),
  };
}

function toProps(list: readonly TiledProperty[] | undefined): Props {
  const out: Record<string, PropValue> = {};
  for (const p of list ?? []) {
    if (typeof p.value === "string" || typeof p.value === "number" || typeof p.value === "boolean") out[p.name] = p.value;
  }
  return out;
}
