import { CONFIG } from "../core/config";
import type { MapData } from "./MapData";
import { parseTiledMap } from "./TiledMapParser";

/** Carga mapas por clave desde archivos externos (public/maps/<clave>.json). */
export class MapRepository {
  private readonly cache = new Map<string, MapData>();

  async load(key: string): Promise<MapData> {
    const cached = this.cache.get(key);
    if (cached) return cached;
    const url = `${CONFIG.paths.maps}${key}.json`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`No se pudo cargar el mapa "${key}" (${response.status})`);
    const map = parseTiledMap(key, await response.json(), url);
    this.cache.set(key, map);
    return map;
  }
}
