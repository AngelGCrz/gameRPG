const params = new URLSearchParams(globalThis.location?.search ?? "");

export const CONFIG = {
  /** Paso de simulación (s). El servidor usará el mismo paso para validar movimiento. */
  simStep: 1 / 60,
  /** Tamaño de chunk del suelo, en tiles. */
  chunkSize: 16,
  /** Distancia máxima de interacción, en tiles. */
  interactRange: 1.4,
  /** Margen de culling, en píxeles de mundo. */
  cullMargin: 160,
  zoom: { min: 0.6, max: 2.2, step: 1.15, referenceHeight: 600 },
  camera: { followSharpness: 8, zoomSharpness: 10 },
  /** Latencia simulada (ms) de la autoridad local, para probar predicción/reconciliación: ?latency=150 */
  simulatedLatencyMs: Number(params.get("latency") ?? 0),
  startMap: params.get("map") ?? "brezal",
  debug: params.has("debug"),
  /** ?reset borra la partida local (servidor en el navegador). */
  resetSave: params.has("reset"),
  paths: { maps: "/maps/" },
} as const;
