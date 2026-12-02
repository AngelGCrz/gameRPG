import type { GameData } from "@aetherbound/game-data";
import type { Application } from "pixi.js";
import type { AssetManager, TileTextures } from "../assets/AssetManager";
import type { Camera } from "../camera/Camera";
import type { ActionQueue } from "../core/ActionQueue";
import { CONFIG } from "../core/config";
import type { GameEventBus, GameModeStore } from "../core/events";
import { FixedStepLoop } from "../core/FixedStepLoop";
import type { InputManager } from "../input/InputManager";
import { readMapContent } from "../map/MapContent";
import type { MapData } from "../map/MapData";
import type { MapRepository } from "../map/MapRepository";
import type { MovementAuthority } from "../net/MovementAuthority";
import { CullingSystem } from "../render/CullingSystem";
import { DebugOverlay } from "../render/DebugOverlay";
import { GroundRenderer } from "../render/GroundRenderer";
import type { RenderLayers } from "../render/RenderLayers";
import type { GameClient } from "../services/GameClient";
import type { UiRoot } from "../ui/UiRoot";
import type { EnvironmentController } from "./EnvironmentController";
import { PlayerActor } from "../world/Entity";
import { CreatureSystem } from "../world/systems/CreatureSystem";
import { DialogueSystem } from "../world/systems/DialogueSystem";
import { EncounterSystem } from "../world/systems/EncounterSystem";
import type { GameSystem } from "../world/systems/GameSystem";
import { InteractionSystem } from "../world/systems/InteractionSystem";
import { MenuSystem } from "../world/systems/MenuSystem";
import { NpcSystem } from "../world/systems/NpcSystem";
import { PlayerController } from "../world/systems/PlayerController";
import { TransitionSystem } from "../world/systems/TransitionSystem";
import { ViewBinder } from "../world/views/ViewBinder";
import { World } from "../world/World";

export interface WorldSceneDeps {
  readonly app: Application;
  readonly bus: GameEventBus;
  readonly mode: GameModeStore;
  readonly actions: ActionQueue;
  readonly assets: AssetManager;
  readonly maps: MapRepository;
  readonly data: GameData;
  readonly client: GameClient;
  readonly environment: EnvironmentController;
  readonly input: InputManager;
  readonly authority: MovementAuthority;
  readonly camera: Camera;
  readonly layers: RenderLayers;
  readonly ui: UiRoot;
}

interface LoadedMap {
  readonly map: MapData;
  readonly textures: TileTextures;
  readonly world: World;
  readonly ground: GroundRenderer;
  readonly binder: ViewBinder;
  readonly debug: DebugOverlay;
  readonly player: PlayerController;
  readonly systems: readonly GameSystem[];
}

/**
 * Escena de exploración: orquesta carga de mapas, sistemas, vistas y cámara.
 * Es el único sitio que conoce a todos los módulos; ellos no se conocen entre sí.
 */
export class WorldScene {
  private current: LoadedMap | null = null;
  private readonly loop = new FixedStepLoop(CONFIG.simStep);
  private readonly culling = new CullingSystem();
  private alpha = 0;
  private busy = false;
  private debugVisible = CONFIG.debug;
  private readonly disposers: (() => void)[] = [];

  constructor(private readonly deps: WorldSceneDeps) {
    this.disposers.push(
      deps.bus.on("map:transition", ({ targetMap, targetSpawn }) => void this.enter(targetMap, targetSpawn)),
      deps.bus.on("debug:toggle", () => {
        this.debugVisible = !this.debugVisible;
        if (this.current) this.current.debug.visible = this.debugVisible;
      }),
      deps.input.onZoom((steps) => deps.camera.zoomSteps(steps)),
      // Una pulsación pendiente nunca debe sobrevivir a un cambio de modo (p. ej. Enter en el combate).
      deps.bus.on("mode:changed", () => deps.actions.clear()),
    );
  }

  async enter(mapKey: string, spawnName = "default"): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const { deps } = this;
    try {
      deps.mode.set(this.current ? "transition" : "loading");
      if (this.current) await deps.ui.fade(true);
      const map = await deps.maps.load(mapKey);
      const textures = await deps.assets.loadTileTextures(map);
      const previous = this.current;
      this.unload();
      if (previous) await deps.assets.releaseTileTextures(previous.map, previous.textures);
      this.current = this.build(map, textures, spawnName, previous?.world.player.facing);
      deps.actions.clear();
      this.loop.reset();
      deps.bus.emit("map:loaded", { key: map.key, displayName: map.displayName, region: map.region });
      await deps.ui.fade(false);
      // El control vuelve al jugador solo cuando la escena está lista y visible.
      deps.mode.set("explore");
    } catch (error) {
      console.error(error);
      deps.ui.showError(error instanceof Error ? error.message : String(error));
    } finally {
      this.busy = false;
    }
  }

  /** Llamado en cada frame por el ticker de PixiJS. */
  update(frameSeconds: number): void {
    const loaded = this.current;
    if (!loaded) return;
    const { world } = loaded;
    this.alpha = this.loop.advance(frameSeconds, (dt) => {
      world.time += dt;
      world.player.beginStep();
      for (const npc of world.npcs.values()) npc.beginStep();
      for (const c of world.creatures.values()) c.beginStep();
      this.deps.authority.update(dt);
      for (const system of loaded.systems) system.fixedUpdate(dt);
    });
    loaded.binder.sync(this.alpha, frameSeconds);
    this.deps.camera.update(frameSeconds);
    this.culling.update(this.deps.camera.viewRect(CONFIG.cullMargin));
    loaded.ground.update(performance.now());
    loaded.debug.update();
    this.deps.ui.setDebugStats({
      fps: this.deps.app.ticker.FPS,
      map: loaded.map.key,
      tile: `${world.player.x.toFixed(2)}, ${world.player.y.toFixed(2)}`,
      visible: this.culling.visibleCount,
      pending: loaded.player.pendingInputs,
      corrections: loaded.player.corrections,
      latencyMs: CONFIG.simulatedLatencyMs,
    });
  }

  /**
   * API de depuración (solo con ?debug): lectura de estado y teletransporte.
   * Pensada para pruebas e2e con Playwright, no para el juego.
   */
  debugApi() {
    return {
      state: () => {
        const w = this.current?.world;
        return {
          mode: this.deps.mode.mode,
          map: this.current?.map.key ?? null,
          player: w ? { x: w.player.x, y: w.player.y, facing: w.player.facing } : null,
          npcs: w ? [...w.npcs.values()].map((n) => ({ key: n.def.key, x: n.x, y: n.y })) : [],
          creatures: w ? [...w.creatures.values()].map((c) => ({ id: c.id, species: c.species.id, level: c.level, variant: c.variant, x: c.x, y: c.y })) : [],
        };
      },
      teleport: (x: number, y: number) => {
        const w = this.current?.world;
        if (!w) return;
        w.player.teleport(x, y);
        this.deps.authority.reset({ x, y, facing: w.player.facing, moving: false }, { grid: w.grid, iso: w.iso });
      },
    };
  }

  /** Región de entorno del mapa actual (para peticiones que dependen de hora/clima). */
  get region(): string {
    return this.current?.map.region ?? "brezal";
  }

  dispose(): void {
    this.unload();
    this.disposers.forEach((d) => d());
  }

  private build(map: MapData, textures: TileTextures, spawnName: string, facing?: PlayerActor["facing"]): LoadedMap {
    const { deps } = this;
    const content = readMapContent(map);
    content.warnings.forEach((w) => console.warn(`[mapa ${map.key}] ${w}`));
    const spawn = content.spawnPoints.get(spawnName) ?? content.spawnPoints.get("default")!;
    const player = new PlayerActor(spawn.x, spawn.y);
    if (facing) player.facing = facing;
    const world = new World(map, content, player, hashSeed(map.key));

    const ground = new GroundRenderer(map, world.iso, textures, deps.layers.ground, CONFIG.chunkSize);
    for (const chunk of ground.chunks) this.culling.add(chunk.node, chunk.bounds);
    const binder = new ViewBinder(world, deps.layers, deps.assets, this.culling, deps.bus);
    const debug = new DebugOverlay(world);
    debug.visible = this.debugVisible;
    deps.layers.overlay.addChild(debug);

    const playerController = new PlayerController(world, deps.input, deps.authority, deps.mode, CONFIG.simStep);
    const creatures = new CreatureSystem(world, deps.data, deps.client, deps.mode);
    const systems: GameSystem[] = [
      playerController,
      new NpcSystem(world),
      creatures,
      new InteractionSystem(world, deps.bus, deps.mode, deps.actions, deps.client),
      new DialogueSystem(deps.bus, deps.mode, deps.actions),
      new EncounterSystem(world, creatures, deps.client, deps.bus, deps.mode),
      new MenuSystem(deps.bus, deps.mode, deps.actions),
      new TransitionSystem(world, deps.bus, deps.mode),
    ];
    deps.environment.setRegion(map.region);

    const b = world.iso.mapScreenBounds(map.width, map.height);
    deps.camera.setBounds({ x: b.x, y: b.y - 96, width: b.width, height: b.height + 96 });
    deps.camera.follow(() => {
      const p = world.player;
      const a = this.alpha;
      return world.iso.tileToScreen(p.prevX + (p.x - p.prevX) * a, p.prevY + (p.y - p.prevY) * a);
    });
    deps.camera.snap();
    return { map, textures, world, ground, binder, debug, player: playerController, systems };
  }

  private unload(): void {
    const loaded = this.current;
    if (!loaded) return;
    for (const system of loaded.systems) system.dispose?.();
    loaded.binder.destroy();
    this.culling.clear();
    this.deps.layers.clear();
    this.current = null;
  }
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
