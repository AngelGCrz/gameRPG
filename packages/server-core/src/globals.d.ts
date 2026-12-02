// Globales disponibles tanto en Node ≥ 19 como en navegadores. Declaración mínima
// para no depender de los tipos de DOM ni de @types/node en el núcleo del servidor.
declare const console: { error(...args: unknown[]): void; warn(...args: unknown[]): void; log(...args: unknown[]): void };
declare function structuredClone<T>(value: T): T;
declare var crypto: { randomUUID(): string };
