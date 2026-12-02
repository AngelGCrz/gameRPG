import "./style.css";
import { startGame } from "./core/Game";

// IIFE asíncrona en lugar de top-level await (compatibilidad con builds de producción de Vite).
(async () => {
  const gameRoot = document.getElementById("game");
  const uiRoot = document.getElementById("ui");
  if (!gameRoot || !uiRoot) throw new Error("Faltan los contenedores #game o #ui en index.html");
  const stop = await startGame(gameRoot, uiRoot);
  if (import.meta.hot) import.meta.hot.dispose(stop);
})().catch((error: unknown) => {
  console.error(error);
  document.body.insertAdjacentText("beforeend", `Error al iniciar: ${error instanceof Error ? error.message : String(error)}`);
});
