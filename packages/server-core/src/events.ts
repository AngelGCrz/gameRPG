import type { TimeOfDay, Weather } from "@aetherbound/game-core";

/**
 * Hechos de dominio que publican los servicios. Quien los escucha (misiones,
 * logros, estadísticas…) no necesita que el publicador lo conozca: evita
 * dependencias cruzadas entre servicios. Síncrono: los suscriptores corren
 * dentro de la misma operación (en producción, la misma transacción).
 */
export type DomainEvents = {
  "creature.captured": { playerId: string; speciesId: string; elements: readonly string[]; region: string; timeOfDay: TimeOfDay; weather: Weather };
  "wild.defeated": { playerId: string; speciesId: string; elements: readonly string[]; region: string };
  "creature.evolved": { playerId: string; speciesId: string };
  "item.used": { playerId: string; itemId: string };
  "npc.talked": { playerId: string; npc: string };
  "region.visited": { playerId: string; region: string };
  "quest.completed": { playerId: string; questId: string };
};

type Handler<T> = (payload: T) => void;

export class DomainEventBus {
  private readonly handlers = new Map<keyof DomainEvents, Handler<never>[]>();

  on<K extends keyof DomainEvents>(type: K, handler: Handler<DomainEvents[K]>): void {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), handler as Handler<never>]);
  }

  emit<K extends keyof DomainEvents>(type: K, payload: DomainEvents[K]): void {
    for (const h of this.handlers.get(type) ?? []) (h as Handler<DomainEvents[K]>)(payload);
  }
}
