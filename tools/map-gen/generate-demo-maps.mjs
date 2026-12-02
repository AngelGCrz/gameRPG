// Genera los mapas de demostración en formato Tiled JSON (orientación isométrica).
// Es solo un punto de partida: después se abren y editan en Tiled (https://www.mapeditor.org).
// ATENCIÓN: volver a ejecutarlo sobrescribe los mapas de public/maps.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TW = 64, TH = 32;
const T = { grass: 1, flowers: 2, sand: 3, path: 4, water: 5, waterB: 6, caveFloor: 7, caveWall: 8 }; // gid = id + 1

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const prop = (name, value) => ({
  name,
  type: typeof value === "boolean" ? "bool" : typeof value === "number" ? (Number.isInteger(value) ? "int" : "float") : "string",
  value,
});

const tileset = {
  firstgid: 1,
  name: "placeholder",
  image: "tileset.png",
  imagewidth: 256,
  imageheight: 64,
  tilewidth: TW,
  tileheight: TH,
  tilecount: 8,
  columns: 4,
  margin: 0,
  spacing: 0,
  tiles: [
    { id: 0, properties: [prop("terrain", "grass")] },
    { id: 1, properties: [prop("terrain", "grass")] },
    { id: 2, properties: [prop("terrain", "sand")] },
    { id: 3, properties: [prop("terrain", "path")] },
    { id: 4, properties: [prop("terrain", "water"), prop("walkable", false)], animation: [{ tileid: 4, duration: 600 }, { tileid: 5, duration: 600 }] },
    { id: 5, properties: [prop("terrain", "water"), prop("walkable", false)] },
    { id: 6, properties: [prop("terrain", "cave")] },
    { id: 7, properties: [prop("terrain", "cave_wall"), prop("walkable", false)] },
  ],
};

class MapBuilder {
  constructor(name, width, height, displayName, music, region) {
    Object.assign(this, { name, width, height });
    this.ground = new Array(width * height).fill(0);
    this.layers = [];
    this.nextObjectId = 1;
    this.properties = [prop("displayName", displayName), prop("music", music), prop("region", region)];
  }
  set(x, y, gid) {
    if (x >= 0 && y >= 0 && x < this.width && y < this.height) this.ground[y * this.width + x] = gid;
  }
  get(x, y) {
    return this.ground[y * this.width + x];
  }
  group(name, objects) {
    this.layers.push({ name, objects });
  }
  // Las coordenadas de objeto en mapas isométricos de Tiled usan tileheight para ambos ejes.
  point(type, name, tx, ty, props = {}) {
    return { id: this.nextObjectId++, name, type, x: tx * TH, y: ty * TH, width: 0, height: 0, rotation: 0, visible: true, point: true, properties: Object.entries(props).map(([k, v]) => prop(k, v)) };
  }
  rect(type, name, tx, ty, w, h, props = {}) {
    return { id: this.nextObjectId++, name, type, x: tx * TH, y: ty * TH, width: w * TH, height: h * TH, rotation: 0, visible: true, properties: Object.entries(props).map(([k, v]) => prop(k, v)) };
  }
  toJSON() {
    let layerId = 1;
    return {
      compressionlevel: -1,
      type: "map",
      version: "1.10",
      tiledversion: "1.10.2",
      orientation: "isometric",
      renderorder: "right-down",
      infinite: false,
      width: this.width,
      height: this.height,
      tilewidth: TW,
      tileheight: TH,
      properties: this.properties,
      tilesets: [tileset],
      layers: [
        { id: layerId++, name: "ground", type: "tilelayer", x: 0, y: 0, width: this.width, height: this.height, opacity: 1, visible: true, data: this.ground },
        ...this.layers.map((l) => ({ id: layerId++, name: l.name, type: "objectgroup", draworder: "topdown", x: 0, y: 0, opacity: 1, visible: true, objects: l.objects })),
      ],
      nextlayerid: layerId,
      nextobjectid: this.nextObjectId,
    };
  }
}

// ---------------------------------------------------------------- Costa de Brezal
function buildBrezal() {
  const W = 48, H = 40;
  const m = new MapBuilder("brezal", W, H, "Costa de Brezal", "brezal", "brezal");
  const rand = rng(7);
  const reserved = new Set(); // tiles donde no se colocan árboles ni rocas
  const reserve = (x, y, r = 0) => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) reserved.add(`${x + dx},${y + dy}`);
  };

  for (let y = 0; y < H; y++) {
    const shore = 38 + Math.round(Math.sin(y / 4) * 1.5);
    for (let x = 0; x < W; x++) {
      if (x >= shore + 3) m.set(x, y, T.water);
      else if (x >= shore) m.set(x, y, T.sand);
      else m.set(x, y, rand() < 0.06 ? T.flowers : T.grass);
    }
  }
  // Estanque
  for (let y = 26; y <= 34; y++) for (let x = 24; x <= 32; x++) {
    const d = Math.hypot(x - 28, y - 30);
    if (d <= 2.6) m.set(x, y, T.water);
    else if (d <= 3.6) m.set(x, y, T.sand);
    if (d <= 4.5) reserve(x, y);
  }
  // Caminos (con reserva para que no los bloqueen árboles)
  const pathLine = (x0, y0, x1, y1) => {
    let x = x0, y = y0;
    while (x !== x1 || y !== y1) {
      for (const [px, py] of [[x, y], [x + 1, y], [x, y + 1]]) {
        if (m.get(px, py) !== T.water) m.set(px, py, T.path);
        reserve(px, py, 1);
      }
      if (x !== x1) x += Math.sign(x1 - x);
      else y += Math.sign(y1 - y);
    }
  };
  pathLine(15, 26, 15, 18); // aldea → norte
  pathLine(15, 18, 12, 18);
  pathLine(12, 18, 12, 3); // → cueva
  pathLine(15, 26, 22, 26); // aldea → este
  pathLine(22, 26, 22, 20);
  pathLine(22, 20, 36, 20); // → playa
  pathLine(10, 26, 15, 26); // plaza
  for (let y = 23; y <= 29; y++) for (let x = 10; x <= 20; x++) reserve(x, y);

  // Edificios (huella en tiles)
  const buildings = [
    m.rect("building", "Casa de Oriel", 7, 22, 3, 3, { label: "Casa de Oriel", style: "house_blue" }),
    m.rect("building", "Santuario", 15, 21, 4, 3, { label: "Santuario", style: "sanctuary" }),
    m.rect("building", "Casa", 8, 28, 3, 3, { label: "Casa", style: "house_red" }),
    m.rect("building", "Tienda", 17, 28, 3, 3, { label: "Tienda de Mirr", style: "house_green" }),
  ];
  for (const b of buildings) {
    const bx = b.x / TH, by = b.y / TH;
    for (let y = by - 1; y <= by + b.height / TH; y++) for (let x = bx - 1; x <= bx + b.width / TH; x++) reserve(x, y);
  }

  // Boca de la cueva al norte
  const caveMouth = m.rect("cave_entrance", "Boca de la cueva", 11, 0, 3, 2, {});
  for (let y = 0; y <= 4; y++) for (let x = 9; x <= 15; x++) reserve(x, y);

  // Puntos clave reservados
  const keyPoints = [[15, 26], [12.5, 4.5], [12, 25], [17, 25], [20, 30], [36, 18], [19.5, 24.5], [14, 19], [23, 21], [36, 21]];
  keyPoints.forEach(([x, y]) => reserve(Math.floor(x), Math.floor(y), 2));
  // Prado de hierba alta (zona de criaturas): sin árboles dentro
  for (let y = 7; y <= 16; y++) for (let x = 24; x <= 33; x++) reserve(x, y);

  // Árboles: borde denso + dispersos
  const decor = [...buildings, caveMouth];
  const occupied = new Set();
  const canPlace = (x, y) => {
    const g = m.get(x, y);
    return (g === T.grass || g === T.flowers) && !reserved.has(`${x},${y}`) && !occupied.has(`${x},${y}`);
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const edge = Math.min(x, y, H - 1 - y);
    const chance = edge <= 1 ? 0.75 : edge <= 3 ? 0.3 : 0.035;
    if (canPlace(x, y) && rand() < chance) {
      decor.push(m.point("tree", "", x + 0.5, y + 0.5, { variant: rand() < 0.3 ? "pine" : "oak" }));
      occupied.add(`${x},${y}`);
    }
  }
  // Rocas
  for (let i = 0; i < 26; i++) {
    const x = Math.floor(rand() * W), y = Math.floor(rand() * H);
    const g = m.get(x, y);
    if ((g === T.sand || canPlace(x, y)) && !reserved.has(`${x},${y}`) && !occupied.has(`${x},${y}`)) {
      decor.push(m.point("rock", "", x + 0.5, y + 0.5, { size: rand() < 0.3 ? "large" : "small" }));
      occupied.add(`${x},${y}`);
    }
  }
  m.group("decor", decor);

  m.group("interactive", [
    m.point("sign", "Cartel", 14, 19, { text: "Norte: Cueva de Brezal.\nEste: playa y prado de hierba alta." }),
    m.point("sign", "Cartel playa", 36, 21, { text: "Cuidado: los Nubrí salvajes son tímidos pero rápidos." }),
    m.point("resonance_stone", "Piedra de Resonancia", 19.5, 24.5, { text: "La Piedra de Resonancia vibra. Punto de viaje rápido registrado." }),
  ]);

  m.group("npcs", [
    m.point("npc", "Oriel", 12, 25, { key: "oriel", displayName: "Oriel", look: "mentor", wanderRadius: 0, dialogue: "¡Por fin despiertas!|El prado al este está lleno de Vaelkin salvajes.|Si te acercas a uno, empezará un encuentro." }),
    m.point("npc", "Mirr", 17, 25, { key: "mirr", displayName: "Mirr", look: "merchant", wanderRadius: 1, dialogue: "¡Bienvenido a la tienda de Mirr!|Todavía estoy colocando el género. Vuelve pronto." }),
    m.point("npc", "Nilo", 20, 30, { key: "nilo", displayName: "Nilo", look: "kid", wanderRadius: 3, dialogue: "¿Has visto la cueva del norte?|Dicen que dentro hay cristales que brillan." }),
    m.point("npc", "Pescadora", 36, 18, { key: "bera", displayName: "Bera", look: "fisher", wanderRadius: 2, dialogue: "Hoy el mar está tranquilo.|Los Nubrí juegan en la orilla al atardecer." }),
  ]);

  m.group("spawns", [
    m.rect("creature_zone", "Prado", 24, 7, 10, 10, { table: "brezal-prado", max: 4, respawnSeconds: 8 }),
    m.rect("creature_zone", "Playa", 34, 23, 4, 12, { table: "brezal-playa", max: 3, respawnSeconds: 10 }),
  ]);

  m.group("transitions", [m.rect("transition", "A la cueva", 11, 2, 3, 1, { targetMap: "cueva", targetSpawn: "from_brezal" })]);

  m.group("spawn_points", [
    m.point("player_spawn", "default", 15.5, 26.5),
    m.point("player_spawn", "from_cueva", 12.5, 4.5),
  ]);
  return m;
}

// ---------------------------------------------------------------- Cueva de Brezal
function buildCueva() {
  const W = 24, H = 20;
  const m = new MapBuilder("cueva", W, H, "Cueva de Brezal", "cave", "cueva");
  const rand = rng(11);
  const wall = (x, y) => x === 0 || y === 0 || x === W - 1 || y === H - 1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) m.set(x, y, wall(x, y) ? T.caveWall : T.caveFloor);
  // Columnas de roca interiores
  for (const [cx, cy, w, h] of [[4, 4, 3, 2], [16, 3, 2, 4], [6, 11, 2, 3], [17, 12, 3, 2]]) {
    for (let y = cy; y < cy + h; y++) for (let x = cx; x < cx + w; x++) m.set(x, y, T.caveWall);
  }
  // Salida al sur abierta en el muro
  for (let x = 11; x <= 13; x++) m.set(x, H - 1, T.caveFloor);
  // Charca subterránea
  for (let y = 7; y <= 9; y++) for (let x = 10; x <= 13; x++) m.set(x, y, T.water);

  const decor = [];
  for (let i = 0; i < 14; i++) {
    const x = 1 + Math.floor(rand() * (W - 2)), y = 1 + Math.floor(rand() * (H - 4));
    if (m.get(x, y) === T.caveFloor && Math.abs(x - 12) > 2) decor.push(m.point(rand() < 0.55 ? "crystal" : "rock", "", x + 0.5, y + 0.5, { size: "small" }));
  }
  m.group("decor", decor);
  m.group("interactive", [m.point("sign", "Inscripción", 9, 15, { text: "Una inscripción antigua: «Donde canta el cristal, despierta el eco»." })]);
  m.group("npcs", [m.point("npc", "Explorador", 14, 15, { key: "doran", displayName: "Doran", look: "guard", wanderRadius: 0, dialogue: "La Custodia vigila esta cueva.|Los Tallux de aquí son más tercos que los del prado." })]);
  m.group("spawns", [m.rect("creature_zone", "Galería", 3, 6, 18, 6, { table: "cueva-galeria", max: 3, respawnSeconds: 12 })]);
  m.group("transitions", [m.rect("transition", "Salida", 11, 19, 3, 1, { targetMap: "brezal", targetSpawn: "from_cueva" })]);
  m.group("spawn_points", [m.point("player_spawn", "default", 12.5, 17.5), m.point("player_spawn", "from_brezal", 12.5, 17.5)]);
  return m;
}

for (const builder of [buildBrezal(), buildCueva()]) {
  const target = fileURLToPath(new URL(`../../apps/client/public/maps/${builder.name}.json`, import.meta.url));
  writeFileSync(target, JSON.stringify(builder.toJSON(), null, 1));
  console.log(`mapa → ${target}`);
}
