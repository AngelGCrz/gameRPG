/** Ids generados SIEMPRE en el servidor (el cliente nunca propone ids de objetos ni criaturas). */
export type IdGenerator = (prefix: string) => string;

export const randomIds: IdGenerator = (prefix) => `${prefix}_${crypto.randomUUID()}`;

/** Generador determinista para pruebas. */
export function sequentialIds(): IdGenerator {
  let n = 0;
  return (prefix) => `${prefix}_${++n}`;
}
