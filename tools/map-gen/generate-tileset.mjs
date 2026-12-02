// Genera apps/client/public/maps/tileset.png: 8 tiles isométricos 64×32 de marcador de posición.
// Sustituir por arte final manteniendo el mismo orden de ids (o editar el tileset en Tiled).
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { encodePng } from "./png.mjs";

const TW = 64, TH = 32, COLS = 4, ROWS = 2;
const W = TW * COLS, H = TH * ROWS;
const out = Buffer.alloc(W * H * 4);

const hash = (x, y, s) => {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

function put(px, py, [r, g, b], a = 255) {
  const i = (py * W + px) * 4;
  out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = a;
}

const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
const shade = ([r, g, b], f) => [clamp(r * f), clamp(g * f), clamp(b * f)];

// painter(x, y, d) → color; d = distancia normalizada al borde del rombo (0 centro, 1 borde)
const TILES = [
  (x, y) => shade([92, 170, 86], 0.9 + hash(x, y, 1) * 0.2),                       // 0 grass
  (x, y) => { const n = hash(x, y, 2); return n > 0.985 ? [250, 230, 90] : n > 0.97 ? [240, 120, 160] : shade([96, 176, 90], 0.9 + hash(x, y, 3) * 0.2); }, // 1 flowers
  (x, y) => shade([226, 204, 150], 0.93 + hash(x, y, 4) * 0.12),                   // 2 sand
  (x, y) => hash(x, y, 5) > 0.96 ? [150, 130, 110] : shade([176, 140, 96], 0.9 + hash(x, y, 6) * 0.15), // 3 path
  (x, y) => (Math.sin((x + y * 2) / 5) > 0.92 ? [190, 225, 245] : shade([62, 130, 200], 0.95 + hash(x, y, 7) * 0.08)), // 4 water A
  (x, y) => (Math.sin((x + y * 2 + 8) / 5) > 0.92 ? [190, 225, 245] : shade([62, 130, 200], 0.95 + hash(x, y, 8) * 0.08)), // 5 water B
  (x, y) => shade([118, 112, 122], 0.88 + hash(x, y, 9) * 0.2),                    // 6 cave floor
  (x, y, d) => shade([58, 52, 66], d > 0.85 ? 1.35 : 0.85 + hash(x, y, 10) * 0.25), // 7 cave wall
];

TILES.forEach((paint, id) => {
  const ox = (id % COLS) * TW, oy = Math.floor(id / COLS) * TH;
  for (let y = 0; y < TH; y++) {
    for (let x = 0; x < TW; x++) {
      const d = Math.abs(x + 0.5 - TW / 2) / (TW / 2) + Math.abs(y + 0.5 - TH / 2) / (TH / 2);
      if (d > 1 + 1 / 16) continue; // ligero solape para evitar costuras entre tiles
      // luz desde arriba a la izquierda
      const light = 1.04 - (y / TH) * 0.08;
      put(ox + x, oy + y, shade(paint(ox + x, oy + y, d), light));
    }
  }
});

const target = fileURLToPath(new URL("../../apps/client/public/maps/tileset.png", import.meta.url));
writeFileSync(target, encodePng(W, H, out));
console.log(`tileset → ${target}`);
