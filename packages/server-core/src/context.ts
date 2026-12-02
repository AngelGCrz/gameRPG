import type { Rng } from "@aetherbound/game-core";
import type { GameData } from "@aetherbound/game-data";
import { GameError, assert } from "./errors.js";
import type { DomainEventBus } from "./events.js";
import type { IdGenerator } from "./ids.js";
import type { CreatureFactory } from "./services/CreatureFactory.js";
import type { EnvironmentService } from "./services/EnvironmentService.js";
import type { PlayerRecord, Store } from "./store/Store.js";

/** Dependencias compartidas por los servicios (inyectadas, nunca globales). */
export interface ServerContext {
  readonly data: GameData;
  readonly store: Store;
  readonly factory: CreatureFactory;
  readonly env: EnvironmentService;
  readonly rng: Rng;
  readonly ids: IdGenerator;
  readonly now: () => number;
  /** Hechos de dominio (capturas, victorias…) para sistemas que reaccionan, como las misiones. */
  readonly events: DomainEventBus;
}

export function requirePlayer(ctx: ServerContext, playerId: string): PlayerRecord {
  const p = ctx.store.getPlayer(playerId);
  if (!p) throw new GameError("NOT_FOUND", "jugador desconocido");
  return p;
}

export function requireStarter(p: PlayerRecord): void {
  assert(p.starterChosen, "NO_STARTER", "primero elige tu criatura inicial");
}

export function requireNotInBattle(p: PlayerRecord): void {
  assert(!p.activeBattleId, "IN_BATTLE", "no disponible durante un combate");
}

export function requireOwnCreature(ctx: ServerContext, p: PlayerRecord, creatureId: string) {
  const c = ctx.store.getCreature(creatureId);
  if (!c || c.ownerId !== p.id) throw new GameError("NOT_FOUND", "criatura no encontrada");
  return c;
}
