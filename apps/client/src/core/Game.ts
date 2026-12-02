import { defaultGameData } from "@aetherbound/game-data";
import { Application } from "pixi.js";
import { AssetManager } from "../assets/AssetManager";
import { Camera } from "../camera/Camera";
import { InputManager } from "../input/InputManager";
import { MapRepository } from "../map/MapRepository";
import { InProcessServer } from "../net/InProcessServer";
import { LocalAuthority } from "../net/LocalAuthority";
import { RenderLayers } from "../render/RenderLayers";
import { EnvironmentController } from "../scenes/EnvironmentController";
import { WorldScene } from "../scenes/WorldScene";
import { GameClient } from "../services/GameClient";
import { BattleScreen } from "../ui/battle/BattleScreen";
import { CollectionScreen } from "../ui/collection/CollectionScreen";
import { Formatter } from "../ui/format";
import { InventoryScreen } from "../ui/InventoryScreen";
import { QuestJournal } from "../ui/quests/QuestJournal";
import { QuestOfferScreen } from "../ui/quests/QuestOfferScreen";
import { QuestTracker } from "../ui/quests/QuestTracker";
import { QuestController } from "../scenes/QuestController";
import { StarterScreen } from "../ui/StarterScreen";
import { UiRoot } from "../ui/UiRoot";
import { ActionQueue } from "./ActionQueue";
import { CONFIG } from "./config";
import { createEventBus, GameModeStore } from "./events";

/** Tamaño de tile de referencia del arte (todos los mapas deben usarlo). */
export const TILE = { width: 64, height: 32 } as const;

/** Composición raíz: crea los módulos y los conecta. Ningún módulo crea a otro por su cuenta. */
export async function startGame(gameRoot: HTMLElement, uiRoot: HTMLElement): Promise<() => void> {
  const app = new Application();
  await app.init({
    resizeTo: window,
    background: "#10151a",
    antialias: false,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    preference: "webgl",
  });
  gameRoot.appendChild(app.canvas);

  // Datos de diseño (solo lectura en el cliente: nombres, apariencias…). Las reglas las aplica el servidor.
  const data = defaultGameData();
  if (CONFIG.resetSave) InProcessServer.reset();
  const client = new GameClient(new InProcessServer(CONFIG.simulatedLatencyMs, CONFIG.debug));

  const bus = createEventBus();
  const mode = new GameModeStore(bus);
  const actions = new ActionQueue();
  const ui = new UiRoot(uiRoot, bus, CONFIG.debug);
  const layers = new RenderLayers(app.stage);
  const camera = new Camera(layers.root, () => app.screen);
  const input = new InputManager(bus, actions, app.canvas);
  const assets = new AssetManager(app.renderer, TILE.width, TILE.height);
  assets.setSpecies(data.species);
  const authority = new LocalAuthority(CONFIG.simStep, CONFIG.simulatedLatencyMs);
  const environment = new EnvironmentController(client, bus, layers.root);

  const fmt = new Formatter(data);
  const portrait = (key: string) => assets.portrait(key, (target, resolution) => app.renderer.extract.base64({ target, resolution }));
  const scene = new WorldScene({ app, bus, mode, actions, assets, maps: new MapRepository(), data, client, environment, input, authority, camera, layers, ui });
  ui.mount(new BattleScreen(bus, client, fmt, portrait).root);
  ui.mount(new CollectionScreen(bus, client, fmt, portrait, () => scene.region).root);
  ui.mount(new InventoryScreen(bus, client, portrait, () => scene.region).root);
  ui.mount(new QuestTracker(bus).root);
  ui.mount(new QuestJournal(bus, client).root);
  ui.mount(new QuestOfferScreen(bus, client).root);
  const quests = new QuestController(client, bus, mode);
  const starter = new StarterScreen(client, fmt, portrait);
  ui.mount(starter.root);

  await scene.enter(CONFIG.startMap);
  const player = await client.player();
  if (!player.starterChosen) {
    mode.set("menu");
    await starter.choose(player);
    mode.set("explore");
    bus.emit("toast", { text: "Pulsa C para ver tu colección y J para tus misiones. Habla con Oriel para empezar.", kind: "info" });
  }
  await quests.start();
  const tick = () => scene.update(app.ticker.deltaMS / 1000);
  app.ticker.add(tick);

  const onDebugKey = (e: KeyboardEvent) => {
    if (e.code === "KeyN") void environment.cycle("time");
    else if (e.code === "KeyK") void environment.cycle("weather");
  };
  if (CONFIG.debug) {
    window.addEventListener("keydown", onDebugKey);
    (window as unknown as Record<string, unknown>)["__aetherbound"] = { ...scene.debugApi(), client };
  }

  return () => {
    app.ticker.remove(tick);
    window.removeEventListener("keydown", onDebugKey);
    environment.dispose();
    quests.dispose();
    scene.dispose();
    input.dispose();
    ui.dispose();
    assets.destroy();
    bus.clear();
    app.destroy({ removeView: true, releaseGlobalResources: true }, { children: true });
  };
}
