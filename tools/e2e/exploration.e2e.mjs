// Prueba e2e de exploración, criaturas, combate, captura y colección en un navegador real.
// Requiere el servidor de desarrollo en marcha (npm run dev) y Chrome/Chromium instalado.
//   BASE_URL=http://localhost:5173 CHROME_PATH="/ruta/a/chrome" npm run e2e
// Usa la API de depuración window.__aetherbound (solo disponible con ?debug).
import { chromium } from "playwright-core";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:5173";
const CHROME_PATH = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

const state = () => page.evaluate(() => window.__aetherbound.state());
const teleport = (x, y) => page.evaluate(([x, y]) => window.__aetherbound.teleport(x, y), [x, y]);
const hold = async (keys, ms) => {
  for (const k of keys) await page.keyboard.down(k);
  await page.waitForTimeout(ms);
  for (const k of keys) await page.keyboard.up(k);
};
/** Espera a que el render estabilice (con render por software los primeros frames son lentos). */
const warmUp = async () => {
  await page.waitForFunction(() => window.__aetherbound?.state().mode === "explore", null, { timeout: 15000 });
  await page.waitForFunction(() => new Promise((resolve) => {
    let frames = 0;
    const start = performance.now();
    const tick = () => (++frames, performance.now() - start < 500 ? requestAnimationFrame(tick) : resolve(frames >= 12));
    requestAnimationFrame(tick);
  }), null, { timeout: 20000, polling: 600 });
};
let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "✔" : "✘"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
};

try {
  await page.goto(`${BASE_URL}/?debug&reset`, { waitUntil: "networkidle" });
  await page.waitForSelector(".starter:not(.hidden) .starter-card", { timeout: 15000 });
  check("una partida nueva pide elegir criatura inicial", (await page.locator(".starter-card").count()) === 3);
  await page.locator(".starter-card").nth(1).click();
  await warmUp();
  check("el mapa inicial carga", (await state()).map === "brezal");

  await teleport(12.8, 25.8);
  await page.keyboard.press("ArrowUp");
  await page.waitForTimeout(150);
  await page.keyboard.press("KeyE");
  await page.waitForTimeout(150);
  const dialogText = await page.locator(".dialogue-text").textContent();
  check("hablar con un NPC abre el diálogo", (await state()).mode === "dialogue" && !!dialogText, dialogText ?? "");
  const before = (await state()).player;
  await hold(["ArrowRight"], 300);
  const after = (await state()).player;
  check("el jugador no se mueve durante el diálogo", before.x === after.x && before.y === after.y);
  for (let i = 0; i < 5 && (await state()).mode === "dialogue"; i++) {
    await page.keyboard.press("KeyE");
    await page.waitForTimeout(120);
  }
  check("el diálogo se cierra", (await state()).mode === "explore");
  await page.waitForFunction(() => /Captura un Vaelkin/.test(document.querySelector(".quest-tracker")?.textContent ?? ""), null, { timeout: 5000 }).catch(() => undefined);
  const tracker = (await page.locator(".quest-tracker").textContent()) ?? "";
  check("hablar con Oriel avanza la misión principal (seguimiento en el HUD)", tracker.includes("Primeros pasos") && tracker.includes("Captura un Vaelkin"), tracker);

  await teleport(11, 23.5);
  await hold(["ArrowLeft"], 600);
  const wall = (await state()).player;
  check("la colisión detiene al jugador en el borde del edificio", Math.abs(wall.x - 10.28) < 0.01, `x=${wall.x.toFixed(3)}`);

  await page.waitForFunction(() => window.__aetherbound.state().creatures.length > 0, null, { timeout: 10000 });
  check("el servidor genera criaturas en las zonas", true, `${(await state()).creatures.length} criaturas`);
  const waitMenu = () => page.waitForSelector(".battle-menu button:not([disabled])", { timeout: 20000 });
  const creature = (await state()).creatures[0];
  await teleport(creature.x + 0.5, creature.y);
  await page.waitForSelector(".battle:not(.hidden)", { timeout: 5000 });
  check("tocar una criatura abre el combate", (await state()).mode === "battle", `${creature.species} Nv. ${creature.level}`);
  await waitMenu();
  await page.locator(".battle-btn", { hasText: "Habilidades" }).click();
  await page.locator(".battle-btn:not([disabled])").first().click();
  await waitMenu();
  const afterTurn = (await page.locator(".battle-log").textContent()) ?? "";
  check("usar una habilidad resuelve un turno en el servidor", afterTurn.length > 0, afterTurn);

  let over = (await page.locator(".battle-btn", { hasText: "Continuar" }).count()) > 0;
  if (!over) {
    // Registra cada mensaje del combate para comprobar el resultado de la captura.
    await page.evaluate(() => {
      window.__battleLog = [];
      new MutationObserver(() => window.__battleLog.push(document.querySelector(".battle-log")?.textContent ?? "")).observe(document.querySelector(".battle-log"), { childList: true, characterData: true, subtree: true });
    });
    await page.locator(".battle-btn", { hasText: "Capturar" }).click();
    await page.locator(".battle-btn", { hasText: "Sello Superior" }).click();
    await page.waitForSelector(".sync:not(.hidden)", { timeout: 5000 });
    check("capturar inicia el minijuego de Sintonía", true);
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("Space");
      await page.waitForTimeout(500);
    }
    await waitMenu();
    const history = await page.evaluate(() => window.__battleLog);
    const result = history.find((t) => /capturado|se ha liberado/i.test(t));
    check("el servidor resuelve la captura (éxito o fallo)", !!result, result ?? history.join(" | "));
    over = (await page.locator(".battle-btn", { hasText: "Continuar" }).count()) > 0;
  }
  for (let i = 0; i < 15 && !over; i++) {
    await page.locator(".battle-btn", { hasText: "Huir" }).click();
    await waitMenu();
    over = (await page.locator(".battle-btn", { hasText: "Continuar" }).count()) > 0;
  }
  check("el combate termina", over);
  await page.locator(".battle-btn", { hasText: "Continuar" }).click();
  await page.waitForTimeout(200);
  const afterBattle = await state();
  check("al terminar se vuelve a explorar y la criatura desaparece", afterBattle.mode === "explore" && !afterBattle.creatures.some((c) => c.id === creature.id));

  await page.keyboard.press("KeyC");
  await page.waitForSelector(".collection:not(.hidden) .col-card", { timeout: 5000 });
  check("C abre la colección con el equipo", (await state()).mode === "menu" && (await page.locator(".col-card").count()) >= 1);
  await page.locator(".col-card").first().click();
  check("la ficha muestra stats calculadas por el servidor", (await page.locator(".col-detail table.stats tr").count()) === 6);
  await page.fill(".col-search", "zzzz");
  check("la búsqueda filtra", (await page.locator(".col-list .col-card").count()) === 0);
  await page.fill(".col-search", "");
  await page.locator(".col-tab", { hasText: "Códice" }).click();
  const codexText = (await page.locator(".codex-summary").textContent()) ?? "";
  check("el Códice registra las especies vistas y capturadas", /Vistas [1-9]/.test(codexText) && /Capturadas [1-9]/.test(codexText), codexText);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  check("Esc cierra la colección", (await state()).mode === "explore");

  await page.keyboard.press("KeyI");
  await page.waitForSelector(".inventory:not(.hidden) .inv-item", { timeout: 5000 });
  const invText = (await page.locator(".inventory").textContent()) ?? "";
  check("I abre el inventario con objetos y monedas del servidor", (await state()).mode === "menu" && invText.includes("Bálsamo") && invText.includes("Esquirlas"));
  await page.locator(".inventory .btn", { hasText: "Usar" }).first().click();
  await page.waitForSelector(".inv-target:not(.hidden)", { timeout: 5000 });
  check("usar un objeto de curación pide elegir criatura", (await page.locator(".inv-target .col-card").count()) >= 1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  check("Esc cierra el inventario", (await state()).mode === "explore");

  await page.keyboard.press("KeyJ");
  await page.waitForSelector(".journal:not(.hidden) .quest-card", { timeout: 5000 });
  const journal = (await page.locator(".journal").textContent()) ?? "";
  check("J abre el diario con la misión principal y su progreso", (await state()).mode === "menu" && journal.includes("Primeros pasos") && journal.includes("✔ Habla con Oriel"));
  check("el diario muestra las diarias y semanales del periodo", (await page.locator(".quest-card.daily").count()) === 3 && (await page.locator(".quest-card.weekly").count()) === 2);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  check("Esc cierra el diario", (await state()).mode === "explore");

  const envBefore = (await page.locator(".hud-env").textContent()) ?? "";
  await page.keyboard.press("KeyN");
  await page.waitForFunction((before) => document.querySelector(".hud-env")?.textContent !== before, envBefore, { timeout: 5000 });
  check("la hora del día viene del servidor y cambia (N en depuración)", true, `${envBefore} → ${await page.locator(".hud-env").textContent()}`);

  await teleport(12.5, 4.2);
  await hold(["ArrowUp"], 500);
  await page.waitForFunction(() => window.__aetherbound.state().map === "cueva" && window.__aetherbound.state().mode === "explore", null, { timeout: 5000 });
  check("la zona de transición lleva a la cueva", true);
  await teleport(12.5, 18.3);
  await hold(["ArrowDown"], 500);
  await page.waitForFunction(() => window.__aetherbound.state().map === "brezal" && window.__aetherbound.state().mode === "explore", null, { timeout: 5000 });
  const back = (await state()).player;
  check("la salida devuelve a Brezal en su punto de aparición", Math.abs(back.x - 12.5) < 1 && Math.abs(back.y - 4.5) < 1.5, `${back.x.toFixed(1)}, ${back.y.toFixed(1)}`);

  await page.goto(`${BASE_URL}/?debug&latency=200`, { waitUntil: "networkidle" });
  await warmUp();
  await hold(["ArrowRight"], 700);
  await hold(["ArrowUp", "ShiftLeft"], 500);
  await page.waitForTimeout(400);
  const debugText = (await page.locator(".debug").textContent()) ?? "";
  check("con 200 ms de latencia la predicción no necesita correcciones", /correcciones 0/.test(debugText));

  check("sin errores en consola", errors.length === 0, errors.join(" | "));
} catch (error) {
  failures++;
  console.error("✘ error inesperado:", error.message);
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} comprobación(es) fallida(s)` : "\nTodo correcto");
process.exit(failures ? 1 : 0);
