import type { Vec2 } from "@aetherbound/game-core";
import type { MapData, MapObject } from "./MapData";

/**
 * Tipos de objeto que entiende el juego. Para añadir uno nuevo: registrarlo aquí
 * (y su arte en PlaceholderArt / atlas). Los diseñadores solo tocan Tiled.
 */
export interface DecorDef {
  readonly id: string;
  readonly kind: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly isPoint: boolean;
  readonly blocking: boolean;
  readonly spriteKey: string;
}

export interface InteractiveDef {
  readonly id: string;
  readonly kind: "sign" | "resonance_stone";
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly text: string;
}

export interface NpcDef {
  readonly id: string;
  /** Clave estable (propiedad `key` en Tiled) usada por misiones y servidor. */
  readonly key: string;
  readonly displayName: string;
  readonly x: number;
  readonly y: number;
  readonly look: string;
  readonly wanderRadius: number;
  readonly dialogue: readonly string[];
}

export interface CreatureZoneDef {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Tabla de encuentros del servidor (data/encounters.json). */
  readonly table: string;
  readonly max: number;
  readonly respawnSeconds: number;
}

export interface TransitionDef {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly targetMap: string;
  readonly targetSpawn: string;
}

export interface MapContent {
  readonly decor: readonly DecorDef[];
  readonly interactives: readonly InteractiveDef[];
  readonly npcs: readonly NpcDef[];
  readonly zones: readonly CreatureZoneDef[];
  readonly transitions: readonly TransitionDef[];
  readonly spawnPoints: ReadonlyMap<string, Vec2>;
  readonly warnings: readonly string[];
}

interface DecorRule {
  readonly blocking: boolean;
  readonly sprite: (o: MapObject) => string;
}

const str = (o: MapObject, key: string, fallback: string): string => {
  const v = o.props[key];
  return typeof v === "string" ? v : fallback;
};
const num = (o: MapObject, key: string, fallback: number): number => {
  const v = o.props[key];
  return typeof v === "number" ? v : fallback;
};
const size = (o: MapObject) => `${Math.max(1, Math.round(o.width))}x${Math.max(1, Math.round(o.height))}`;

export const DECOR_RULES: Readonly<Record<string, DecorRule>> = {
  tree: { blocking: true, sprite: (o) => `tree:${str(o, "variant", "oak")}` },
  rock: { blocking: true, sprite: (o) => `rock:${str(o, "size", "small")}` },
  crystal: { blocking: true, sprite: () => "crystal" },
  bush: { blocking: false, sprite: () => "bush" },
  building: { blocking: true, sprite: (o) => `building:${str(o, "style", "house_blue")}:${size(o)}` },
  cave_entrance: { blocking: true, sprite: (o) => `cave_entrance:${size(o)}` },
};

const IGNORED_TYPES = new Set(["", "note"]);

export function readMapContent(map: MapData): MapContent {
  const decor: DecorDef[] = [];
  const interactives: InteractiveDef[] = [];
  const npcs: NpcDef[] = [];
  const zones: CreatureZoneDef[] = [];
  const transitions: TransitionDef[] = [];
  const spawnPoints = new Map<string, Vec2>();
  const warnings: string[] = [];
  const id = (o: MapObject) => `${map.key}:${o.id}`;

  for (const o of map.objects) {
    const decorRule = DECOR_RULES[o.type];
    if (decorRule) {
      decor.push({
        id: id(o), kind: o.type, x: o.x, y: o.y, width: o.width, height: o.height,
        isPoint: o.isPoint, blocking: o.props["blocking"] === false ? false : decorRule.blocking,
        spriteKey: decorRule.sprite(o),
      });
      continue;
    }
    switch (o.type) {
      case "sign":
      case "resonance_stone":
        interactives.push({ id: id(o), kind: o.type, name: o.name || o.type, x: o.x, y: o.y, text: str(o, "text", "…") });
        break;
      case "npc":
        npcs.push({
          id: id(o), key: str(o, "key", (o.name || "npc").toLowerCase()), displayName: str(o, "displayName", o.name || "NPC"), x: o.x, y: o.y,
          look: str(o, "look", "villager"), wanderRadius: num(o, "wanderRadius", 0),
          dialogue: str(o, "dialogue", "…").split("|").map((s) => s.trim()).filter(Boolean),
        });
        break;
      case "creature_zone": {
        const table = str(o, "table", "");
        if (!table) warnings.push(`zona "${o.name}" sin propiedad table (tabla de encuentros)`);
        zones.push({
          id: id(o), name: o.name, x: o.x, y: o.y, width: o.width, height: o.height, table,
          max: num(o, "max", 3), respawnSeconds: num(o, "respawnSeconds", 10),
        });
        break;
      }
      case "transition": {
        const targetMap = str(o, "targetMap", "");
        if (!targetMap) warnings.push(`transición "${o.name}" sin targetMap`);
        transitions.push({ id: id(o), x: o.x, y: o.y, width: o.width, height: o.height, targetMap, targetSpawn: str(o, "targetSpawn", "default") });
        break;
      }
      case "player_spawn":
        spawnPoints.set(o.name || "default", { x: o.x, y: o.y });
        break;
      default:
        if (!IGNORED_TYPES.has(o.type)) warnings.push(`tipo de objeto desconocido "${o.type}" (id ${o.id})`);
    }
  }
  if (!spawnPoints.has("default")) {
    warnings.push("no hay player_spawn \"default\"; se usa el centro del mapa");
    spawnPoints.set("default", { x: map.width / 2, y: map.height / 2 });
  }
  return { decor, interactives, npcs, zones, transitions, spawnPoints, warnings };
}
