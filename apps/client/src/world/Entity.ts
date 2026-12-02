import type { CreatureInstance, Direction8, SpeciesDef } from "@aetherbound/game-core";
import type { InteractiveDef, NpcDef } from "../map/MapContent";

export type ActorKind = "player" | "npc" | "creature";

/**
 * Estado de un actor móvil. Solo datos: sin PixiJS. Serializable para red
 * (ver toSnapshot). prevX/prevY permiten interpolar el render entre pasos fijos.
 */
export class Actor {
  prevX: number;
  prevY: number;
  facing: Direction8 = "S";
  moving = false;

  constructor(
    readonly id: string,
    readonly kind: ActorKind,
    public x: number,
    public y: number,
    readonly radius: number,
  ) {
    this.prevX = x;
    this.prevY = y;
  }

  /** Llamar al inicio de cada paso fijo, antes de mover. */
  beginStep(): void {
    this.prevX = this.x;
    this.prevY = this.y;
  }

  teleport(x: number, y: number): void {
    this.x = this.prevX = x;
    this.y = this.prevY = y;
  }

  toSnapshot(): ActorSnapshot {
    return { id: this.id, kind: this.kind, x: this.x, y: this.y, facing: this.facing, moving: this.moving };
  }
}

export interface ActorSnapshot {
  readonly id: string;
  readonly kind: ActorKind;
  readonly x: number;
  readonly y: number;
  readonly facing: Direction8;
  readonly moving: boolean;
}

export class PlayerActor extends Actor {
  constructor(x: number, y: number) {
    super("player:local", "player", x, y, 0.28);
  }
}

export type WanderPhase = { kind: "idle"; until: number } | { kind: "walk"; tx: number; ty: number };

export class NpcActor extends Actor {
  phase: WanderPhase = { kind: "idle", until: 0 };
  talking = false;

  constructor(readonly def: NpcDef) {
    super(def.id, "npc", def.x, def.y, 0.3);
  }
}

/** Criatura salvaje visible. Su id es el wildId del servidor; los datos ocultos no llegan al cliente. */
export class CreatureActor extends Actor {
  phase: WanderPhase = { kind: "idle", until: 0 };

  constructor(
    id: string,
    readonly species: SpeciesDef,
    readonly level: number,
    readonly variant: CreatureInstance["variant"],
    readonly zoneId: string,
    x: number,
    y: number,
  ) {
    super(id, "creature", x, y, 0.3 * species.appearance.size * (variant === "alpha" ? 1.3 : 1));
  }
}

/** Objetos estáticos con los que se interactúa (carteles, piedras de resonancia). */
export interface Interactive {
  readonly def: InteractiveDef;
}
