import { GameError } from "./errors.js";

/** Validación mínima de payloads entrantes (el cliente es hostil por defecto). */
type Obj = Record<string, unknown>;

export function obj(payload: unknown): Obj {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) throw new GameError("BAD_REQUEST", "payload debe ser un objeto");
  return payload as Obj;
}

export function str(o: Obj, key: string, max = 128): string {
  const v = o[key];
  if (typeof v !== "string" || v.length === 0 || v.length > max) throw new GameError("BAD_REQUEST", `"${key}" debe ser un texto de 1–${max} caracteres`);
  return v;
}

export function optStr(o: Obj, key: string, max = 128): string | null {
  const v = o[key];
  if (v === undefined || v === null) return null;
  if (typeof v !== "string" || v.length > max) throw new GameError("BAD_REQUEST", `"${key}" debe ser un texto`);
  return v;
}

export function int(o: Obj, key: string, min: number, max: number): number {
  const v = o[key];
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) throw new GameError("BAD_REQUEST", `"${key}" debe ser un entero entre ${min} y ${max}`);
  return v;
}

export function bool(o: Obj, key: string): boolean {
  const v = o[key];
  if (typeof v !== "boolean") throw new GameError("BAD_REQUEST", `"${key}" debe ser booleano`);
  return v;
}

export function strArray(o: Obj, key: string, maxLen: number): string[] {
  const v = o[key];
  if (!Array.isArray(v) || v.length > maxLen || !v.every((x) => typeof x === "string" && x.length > 0 && x.length <= 128)) {
    throw new GameError("BAD_REQUEST", `"${key}" debe ser una lista de hasta ${maxLen} textos`);
  }
  return v as string[];
}

export function numArray(o: Obj, key: string, maxLen: number): number[] {
  const v = o[key];
  if (!Array.isArray(v) || v.length > maxLen || !v.every((x) => typeof x === "number" && Number.isFinite(x))) {
    throw new GameError("BAD_REQUEST", `"${key}" debe ser una lista de hasta ${maxLen} números`);
  }
  return v as number[];
}

export function oneOf<T extends string>(o: Obj, key: string, values: readonly T[]): T {
  const v = o[key];
  if (typeof v !== "string" || !values.includes(v as T)) throw new GameError("BAD_REQUEST", `"${key}" debe ser uno de: ${values.join(", ")}`);
  return v as T;
}
