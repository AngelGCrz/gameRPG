/**
 * Guardas de arquitectura: convierten las reglas aprobadas en pruebas que
 * fallan si alguien las rompe sin darse cuenta.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith(".ts") ? [path] : [];
  });
}

const read = (path: string) => readFileSync(path, "utf8");
const rel = (path: string) => relative(ROOT, path);

describe("reglas de arquitectura", () => {
  it("solo InventoryService modifica objetos y monedas del jugador (única puerta + libro mayor)", () => {
    const offenders = files(join(ROOT, "packages/server-core/src"))
      .filter((f) => !f.endsWith("InventoryService.ts"))
      .filter((f) => /\.items\[[^\]]+\]\s*[-+]?=(?!=)|\.items\s*=(?!=)|\.(shards|glory)\s*[-+]?=(?!=)/.test(read(f)))
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it("game-core y game-data no dependen de PixiJS, del navegador ni del servidor", () => {
    const offenders = [...files(join(ROOT, "packages/game-core/src")), ...files(join(ROOT, "packages/game-data/src"))]
      .filter((f) => /from "pixi\.js"|@aetherbound\/server-core|\bdocument\.|\bwindow\./.test(read(f)))
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it("server-core no depende de PixiJS ni del cliente", () => {
    const offenders = files(join(ROOT, "packages/server-core/src"))
      .filter((f) => /from "pixi\.js"|apps\/client|\bdocument\.|\bwindow\./.test(read(f)))
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it("la UI y el render del cliente no hablan con la red ni con el servidor directamente", () => {
    const client = join(ROOT, "apps/client/src");
    const offenders = [...files(join(client, "ui")), ...files(join(client, "render"))]
      .filter((f) => /from "\.\.\/(\.\.\/)?net\/(InProcessServer|LocalAuthority)"|new GameServer|@aetherbound\/server-core";\s*$/m.test(read(f)) && /new GameServer|InProcessServer|LocalAuthority/.test(read(f)))
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it("el cliente solo instancia el servidor en proceso en la raíz de composición", () => {
    const offenders = files(join(ROOT, "apps/client/src"))
      .filter((f) => !f.endsWith("core/Game.ts") && !f.endsWith("net/InProcessServer.ts"))
      .filter((f) => /new InProcessServer|new GameServer/.test(read(f)))
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it("no se usan APIs obsoletas de PixiJS v7", () => {
    const offenders = files(join(ROOT, "apps/client/src"))
      .filter((f) => /\.beginFill\(|\.endFill\(|\bBaseTexture\b|\bDisplayObject\b|new Application\(\{|\.drawRect\(|\.drawCircle\(|app\.view\b|cacheAsBitmap/.test(read(f)))
      .map(rel);
    expect(offenders).toEqual([]);
  });
});
