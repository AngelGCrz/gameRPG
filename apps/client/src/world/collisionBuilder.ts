import { CollisionGrid } from "@aetherbound/game-core";
import type { MapContent } from "../map/MapContent";
import type { MapData } from "../map/MapData";

/**
 * Construye la rejilla de colisión a partir de datos del mapa:
 *  1. tiles con walkable=false en cualquier capa visible;
 *  2. capas marcadas con la propiedad collision=true (todo tile no vacío bloquea);
 *  3. huellas de objetos bloqueantes (árboles, rocas, edificios, carteles…).
 * Esta función debe vivir también en el servidor (mismo resultado → validación de movimiento).
 */
export function buildCollisionGrid(map: MapData, content: MapContent): CollisionGrid {
  const grid = new CollisionGrid(map.width, map.height);
  for (const layer of map.tileLayers) {
    for (let i = 0; i < layer.data.length; i++) {
      const gid = layer.data[i] ?? 0;
      if (gid === 0) continue;
      const blocked = layer.collisionOnly || map.tiles.get(gid)?.walkable === false;
      if (blocked) grid.setBlocked(i % map.width, Math.floor(i / map.width), true);
    }
  }
  for (const d of content.decor) {
    if (!d.blocking) continue;
    if (d.isPoint) grid.setBlocked(Math.floor(d.x), Math.floor(d.y), true);
    else grid.blockRect(Math.floor(d.x), Math.floor(d.y), Math.max(1, Math.round(d.width)), Math.max(1, Math.round(d.height)));
  }
  for (const it of content.interactives) grid.setBlocked(Math.floor(it.x), Math.floor(it.y), true);
  return grid;
}
