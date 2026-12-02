import { Graphics } from "pixi.js";
import type { SpeciesDef } from "@aetherbound/game-core";

/**
 * Arte de marcador de posición dibujado con Graphics (API v8: forma → fill/stroke).
 * Cada dibujo usa como origen (0,0) su punto de apoyo en el suelo:
 *  - objetos puntuales y personajes: el pie;
 *  - objetos con huella (edificios, cueva): la esquina superior de la huella.
 * El AssetManager convierte el dibujo en textura y calcula el anchor a partir de los bounds.
 *
 * Para usar arte final: registrar texturas con las mismas claves (ver AssetManager.registerSprite).
 */
export interface PlaceholderContext {
  readonly halfTileW: number;
  readonly halfTileH: number;
  readonly species: (key: string) => SpeciesDef | undefined;
}

const LOOKS: Record<string, { body: number; hair: number; accent: number }> = {
  player: { body: 0xd9534f, hair: 0x2c2c3a, accent: 0xf5f0e6 },
  mentor: { body: 0x7d5ba6, hair: 0xc9c9c9, accent: 0xe8d9a8 },
  merchant: { body: 0x3e9b5f, hair: 0x6b4423, accent: 0xd4a017 },
  kid: { body: 0xf0b429, hair: 0x8b4513, accent: 0xffffff },
  fisher: { body: 0x2e86c1, hair: 0x4a3728, accent: 0xf4d03f },
  guard: { body: 0x7f8c8d, hair: 0x1f2a36, accent: 0xc0392b },
  villager: { body: 0xa67c52, hair: 0x3b2a1a, accent: 0xffffff },
};

const BUILDING_STYLES: Record<string, { wall: number; roof: number; trim: number }> = {
  house_blue: { wall: 0xe8dcc4, roof: 0x3b6ea5, trim: 0x6b4f3a },
  house_red: { wall: 0xefe3cf, roof: 0xb03a2e, trim: 0x6b4f3a },
  house_green: { wall: 0xe6dfcc, roof: 0x3e8e5e, trim: 0x5b4636 },
  sanctuary: { wall: 0xf3f0ea, roof: 0x7fb3d5, trim: 0xd4ac0d },
};

export function drawPlaceholder(key: string, ctx: PlaceholderContext): Graphics | null {
  const [kind = "", a = "", b = ""] = key.split(":");
  switch (kind) {
    case "shadow":
      return new Graphics().ellipse(0, 0, 14, 6).fill({ color: 0x000000, alpha: 0.28 });
    case "tree":
      return a === "pine" ? pine() : oak();
    case "rock":
      return rock(a === "large");
    case "crystal":
      return crystal();
    case "bush":
      return new Graphics()
        .ellipse(0, 0, 14, 5).fill({ color: 0x000000, alpha: 0.2 })
        .circle(-7, -8, 8).circle(6, -9, 9).circle(0, -14, 8).fill(0x4f9a4a);
    case "sign":
      return sign();
    case "resonance_stone":
      return resonanceStone();
    case "building": {
      const [w, h] = parseSize(b);
      return building(BUILDING_STYLES[a] ?? BUILDING_STYLES["house_blue"]!, w, h, ctx);
    }
    case "cave_entrance": {
      const [w, h] = parseSize(a);
      return caveEntrance(w, h, ctx);
    }
    case "char":
      return character(LOOKS[a] ?? LOOKS["villager"]!, b === "back");
    case "creature": {
      const def = ctx.species(a);
      return def ? creature(def, b || "normal") : null;
    }
    default:
      return null;
  }
}

function parseSize(s: string): [number, number] {
  const [w, h] = s.split("x").map(Number);
  return [w || 1, h || 1];
}

function oak(): Graphics {
  return new Graphics()
    .ellipse(0, 0, 20, 8).fill({ color: 0x000000, alpha: 0.25 })
    .roundRect(-4, -26, 8, 26, 2).fill(0x7a5230)
    .circle(-13, -34, 14).circle(13, -34, 14).circle(0, -46, 18).fill(0x3f8f3a)
    .circle(-5, -50, 7).fill({ color: 0x7fc26b, alpha: 0.6 });
}

function pine(): Graphics {
  return new Graphics()
    .ellipse(0, 0, 16, 7).fill({ color: 0x000000, alpha: 0.25 })
    .rect(-3, -14, 6, 14).fill(0x6b4423)
    .poly([0, -66, 16, -36, -16, -36]).fill(0x2f6e4a)
    .poly([0, -52, 19, -20, -19, -20]).fill(0x2a6544)
    .poly([0, -38, 22, -10, -22, -10]).fill(0x24583c);
}

function rock(large: boolean): Graphics {
  const s = large ? 1.7 : 1;
  const pts = [-14, 0, -12, -9, -4, -14, 8, -12, 14, -4, 12, 2, -4, 4].map((v) => v * s);
  return new Graphics()
    .ellipse(0, 2 * s, 15 * s, 5 * s).fill({ color: 0x000000, alpha: 0.2 })
    .poly(pts).fill(0x8a8d91).stroke({ width: 1.5, color: 0x5d6064 })
    .poly([-8, -10, -2, -13, 4, -11, -3, -7].map((v) => v * s)).fill({ color: 0xffffff, alpha: 0.25 });
}

function crystal(): Graphics {
  return new Graphics()
    .ellipse(0, 0, 14, 6).fill({ color: 0x9b59b6, alpha: 0.25 })
    .poly([0, -38, 7, -16, 0, 0, -7, -16]).fill(0xb39ddb).stroke({ width: 1, color: 0xede7f6 })
    .poly([-9, -22, -4, -10, -9, 0, -14, -10]).fill(0x80deea)
    .poly([10, -26, 15, -12, 10, 0, 5, -12]).fill(0xce93d8)
    .poly([0, -38, 3, -16, 0, -2]).fill({ color: 0xffffff, alpha: 0.35 });
}

function sign(): Graphics {
  return new Graphics()
    .ellipse(0, 0, 10, 4).fill({ color: 0x000000, alpha: 0.25 })
    .rect(-2, -26, 4, 26).fill(0x6b4423)
    .roundRect(-16, -38, 32, 18, 3).fill(0xb5835a).stroke({ width: 2, color: 0x6b4423 })
    .rect(-10, -33, 20, 2).rect(-10, -28, 14, 2).fill({ color: 0x4a2f1a, alpha: 0.7 });
}

function resonanceStone(): Graphics {
  return new Graphics()
    .ellipse(0, 0, 18, 7).fill({ color: 0x48c9b0, alpha: 0.25 })
    .poly([-11, 0, -13, -40, -4, -56, 8, -50, 12, -10, 9, 0]).fill(0x6c7a89).stroke({ width: 1.5, color: 0x3d4752 })
    .poly([0, -44, 4, -36, 0, -28, -4, -36]).fill(0x76f7e0)
    .circle(0, -36, 10).fill({ color: 0x76f7e0, alpha: 0.18 });
}

/** Caja isométrica con tejado a dos aguas sobre una huella de w×h tiles. */
function building(style: { wall: number; roof: number; trim: number }, w: number, h: number, ctx: PlaceholderContext): Graphics {
  const { halfTileW: hw, halfTileH: hh } = ctx;
  const wallH = 44;
  const top = { x: 0, y: 0 };
  const right = { x: w * hw, y: w * hh };
  const bottom = { x: (w - h) * hw, y: (w + h) * hh };
  const left = { x: -h * hw, y: h * hh };
  const up = (p: { x: number; y: number }, d = wallH) => [p.x, p.y - d];
  const g = new Graphics();
  // sombra
  g.poly([top.x + 8, top.y + 6, right.x + 10, right.y + 4, bottom.x, bottom.y + 8, left.x, left.y + 4]).fill({ color: 0x000000, alpha: 0.18 });
  // paredes visibles
  g.poly([left.x, left.y, bottom.x, bottom.y, ...up(bottom), ...up(left)]).fill(shadeColor(style.wall, 0.85)).stroke({ width: 1, color: style.trim });
  g.poly([bottom.x, bottom.y, right.x, right.y, ...up(right), ...up(bottom)]).fill(style.wall).stroke({ width: 1, color: style.trim });
  // puerta en la pared izquierda-frontal
  const doorT = 0.5;
  const dx = left.x + (bottom.x - left.x) * doorT;
  const dy = left.y + (bottom.y - left.y) * doorT;
  g.poly([dx - 7, dy - 3.5, dx + 7, dy + 3.5, dx + 7, dy - 22 + 3.5, dx - 7, dy - 22 - 3.5]).fill(style.trim);
  // ventanas en la pared derecha
  for (const t of [0.3, 0.7]) {
    const wx = bottom.x + (right.x - bottom.x) * t;
    const wy = bottom.y + (right.y - bottom.y) * t;
    g.poly([wx - 6, wy - 26 + 3, wx + 6, wy - 26 - 3, wx + 6, wy - 14 - 3, wx - 6, wy - 14 + 3]).fill(0x9ed0f0).stroke({ width: 1, color: style.trim });
  }
  // tejado a dos aguas (cumbrera paralela al eje x de tiles)
  const ridge = 26;
  const midL = { x: (top.x + left.x) / 2, y: (top.y + left.y) / 2 - wallH - ridge };
  const midR = { x: (right.x + bottom.x) / 2, y: (right.y + bottom.y) / 2 - wallH - ridge };
  g.poly([...up(left), ...up(bottom), midR.x, midR.y, midL.x, midL.y]).fill(shadeColor(style.roof, 0.82)).stroke({ width: 1, color: shadeColor(style.roof, 0.6) });
  g.poly([...up(top), ...up(right), midR.x, midR.y, midL.x, midL.y]).fill(style.roof).stroke({ width: 1, color: shadeColor(style.roof, 0.6) });
  // hastial frontal
  g.poly([...up(right), ...up(bottom), midR.x, midR.y]).fill(shadeColor(style.wall, 0.95)).stroke({ width: 1, color: style.trim });
  return g;
}

function caveEntrance(w: number, h: number, ctx: PlaceholderContext): Graphics {
  const { halfTileW: hw, halfTileH: hh } = ctx;
  const left = { x: -h * hw, y: h * hh };
  const right = { x: w * hw, y: w * hh };
  const bottom = { x: (w - h) * hw, y: (w + h) * hh };
  const cx = (left.x + bottom.x) / 2 + 20;
  const cy = (left.y + bottom.y) / 2;
  return new Graphics()
    .poly([left.x - 6, left.y + 4, left.x + 10, left.y - 50, -10, -70, right.x - 30, right.y - 70, right.x + 6, right.y - 20, right.x, right.y + 4, bottom.x, bottom.y + 6])
    .fill(0x6d6a63).stroke({ width: 2, color: 0x4a4741 })
    .poly([left.x + 20, left.y - 30, 0, -54, right.x - 40, right.y - 50]).stroke({ width: 2, color: 0x8c8880 })
    .ellipse(cx, cy - 18, 30, 26).fill(0x16131a)
    .ellipse(cx, cy - 4, 26, 8).fill(0x0c0a0f);
}

function character(look: { body: number; hair: number; accent: number }, back: boolean): Graphics {
  const g = new Graphics()
    .roundRect(-6, -14, 5, 14, 2).roundRect(1, -14, 5, 14, 2).fill(0x3b3b4f) // piernas
    .roundRect(-10, -32, 20, 21, 7).fill(look.body) // torso
    .rect(-10, -16, 20, 3).fill({ color: look.accent, alpha: 0.8 })
    .circle(0, -40, 10).fill(0xf2c9a0); // cabeza
  if (back) {
    g.circle(0, -42, 10.5).fill(look.hair);
  } else {
    g.ellipse(0, -47, 10.5, 5.5).fill(look.hair)
      .circle(3, -40, 1.6).circle(7, -40, 1.6).fill(0x1d1d28) // ojos mirando a la derecha
      .rect(-10, -24, 4, 9).fill(shadeColor(look.body, 0.8));
  }
  return g;
}

/** Criatura genérica coloreada según su especie; la variante cambia paleta y tamaño. */
function creature(def: SpeciesDef, variant: string): Graphics {
  const look = def.appearance.variants[variant] ?? def.appearance;
  const s = def.appearance.size * ("scale" in look && look.scale ? look.scale : 1);
  const body = look.color;
  const accent = look.accent;
  const element = def.elements[0];
  const g = new Graphics();
  if (variant === "prisma") g.circle(0, -14 * s, 22 * s).fill({ color: 0xffffff, alpha: 0.25 });
  if (element === "volt" || element === "viento") {
    g.poly([-8 * s, -20 * s, -14 * s, -36 * s, -2 * s, -24 * s]).poly([6 * s, -22 * s, 12 * s, -38 * s, 14 * s, -20 * s]).fill(accent);
  }
  if (element === "marea" || element === "escarcha") g.poly([-2 * s, -26 * s, 4 * s, -38 * s, 8 * s, -24 * s]).fill(accent);
  if (element === "umbra" || element === "lumen") {
    g.ellipse(-14 * s, -18 * s, 9 * s, 13 * s).ellipse(14 * s, -18 * s, 9 * s, 13 * s).fill({ color: accent, alpha: 0.8 });
  }
  if (element === "flora") g.poly([-6 * s, -24 * s, -10 * s, -36 * s, -2 * s, -27 * s]).poly([6 * s, -24 * s, 10 * s, -36 * s, 2 * s, -27 * s]).fill(accent);
  g.ellipse(0, -13 * s, 15 * s, 13 * s).fill(body).stroke({ width: 1.5, color: accent });
  if (element === "roca" || element === "metal") {
    g.poly([-12 * s, -18 * s, -4 * s, -27 * s, 4 * s, -26 * s, 12 * s, -17 * s, 2 * s, -20 * s]).fill(accent);
  }
  if (element === "igneo") g.poly([-14 * s, -8 * s, -24 * s, -16 * s, -20 * s, -4 * s]).fill(0xffa726);
  if (def.elements[1]) g.circle(-9 * s, -8 * s, 3 * s).fill(accent);
  g.circle(5 * s, -15 * s, 2.4 * s).circle(11 * s, -15 * s, 2.4 * s).fill(0x1d1d28)
    .circle(5.8 * s, -15.8 * s, 0.9 * s).circle(11.8 * s, -15.8 * s, 0.9 * s).fill(0xffffff)
    .ellipse(-7 * s, -2 * s, 4 * s, 2.5 * s).ellipse(7 * s, -2 * s, 4 * s, 2.5 * s).fill(accent);
  if (variant === "prisma") {
    g.star(-12 * s, -28 * s, 4, 4 * s, 1.5 * s).star(14 * s, -6 * s, 4, 3 * s, 1 * s).fill(0xffffff);
  }
  return g;
}

function shadeColor(color: number, f: number): number {
  const r = Math.min(255, Math.round(((color >> 16) & 0xff) * f));
  const g = Math.min(255, Math.round(((color >> 8) & 0xff) * f));
  const b = Math.min(255, Math.round((color & 0xff) * f));
  return (r << 16) | (g << 8) | b;
}
