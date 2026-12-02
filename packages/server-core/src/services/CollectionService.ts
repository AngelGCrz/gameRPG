import type { WorldContext } from "@aetherbound/game-core";
import { GameError, assert } from "../errors.js";
import { requireNotInBattle, requireOwnCreature, requirePlayer, type ServerContext } from "../context.js";
import { creatureView, type CreatureView } from "../views.js";
import { statsOf } from "./CreatureFactory.js";

export interface CollectionView {
  readonly party: readonly CreatureView[];
  readonly storage: readonly CreatureView[];
  readonly partySize: number;
  readonly storageCapacity: number;
}

const NICKNAME = /^[\p{L}\p{N} ]{1,12}$/u;

/** Equipo activo (máx. 6), almacenamiento, favoritos, motes y curación. */
export class CollectionService {
  constructor(private readonly ctx: ServerContext) {}

  view(playerId: string, world: WorldContext): CollectionView {
    const { data, store } = this.ctx;
    const p = requirePlayer(this.ctx, playerId);
    const toView = (id: string) => creatureView(data, store.getCreature(id)!, p, world);
    return { party: p.party.map(toView), storage: p.storage.map(toView), partySize: data.progression.partySize, storageCapacity: data.progression.storageCapacity };
  }

  /** Coloca una criatura recién obtenida: equipo si hay hueco, si no almacén. */
  place(playerId: string, creatureId: string): "party" | "storage" {
    const { data, store } = this.ctx;
    const p = requirePlayer(this.ctx, playerId);
    if (p.party.length < data.progression.partySize) {
      p.party.push(creatureId);
      store.savePlayer(p);
      return "party";
    }
    assert(p.storage.length < data.progression.storageCapacity, "STORAGE_FULL", "el almacén está lleno");
    p.storage.push(creatureId);
    store.savePlayer(p);
    return "storage";
  }

  moveToParty(playerId: string, creatureId: string): void {
    const p = requirePlayer(this.ctx, playerId);
    requireNotInBattle(p);
    requireOwnCreature(this.ctx, p, creatureId);
    assert(p.storage.includes(creatureId), "INVALID_ACTION", "la criatura no está en el almacén");
    assert(p.party.length < this.ctx.data.progression.partySize, "PARTY_FULL", `el equipo ya tiene ${this.ctx.data.progression.partySize} criaturas`);
    p.storage = p.storage.filter((id) => id !== creatureId);
    p.party.push(creatureId);
    this.ctx.store.savePlayer(p);
  }

  moveToStorage(playerId: string, creatureId: string): void {
    const p = requirePlayer(this.ctx, playerId);
    requireNotInBattle(p);
    requireOwnCreature(this.ctx, p, creatureId);
    assert(p.party.includes(creatureId), "INVALID_ACTION", "la criatura no está en el equipo");
    assert(p.party.length > 1, "PARTY_MIN", "el equipo necesita al menos una criatura");
    assert(p.storage.length < this.ctx.data.progression.storageCapacity, "STORAGE_FULL", "el almacén está lleno");
    p.party = p.party.filter((id) => id !== creatureId);
    p.storage.push(creatureId);
    this.ctx.store.savePlayer(p);
  }

  /** Swap entre equipo y almacén en una sola operación (útil con el equipo lleno). */
  swap(playerId: string, partyCreatureId: string, storageCreatureId: string): void {
    const p = requirePlayer(this.ctx, playerId);
    requireNotInBattle(p);
    const i = p.party.indexOf(partyCreatureId);
    const j = p.storage.indexOf(storageCreatureId);
    assert(i >= 0 && j >= 0, "INVALID_ACTION", "las criaturas no están donde se indica");
    p.party[i] = storageCreatureId;
    p.storage[j] = partyCreatureId;
    this.ctx.store.savePlayer(p);
  }

  reorderParty(playerId: string, order: readonly string[]): void {
    const p = requirePlayer(this.ctx, playerId);
    requireNotInBattle(p);
    const same = order.length === p.party.length && new Set(order).size === order.length && order.every((id) => p.party.includes(id));
    assert(same, "BAD_REQUEST", "el nuevo orden debe contener exactamente las criaturas del equipo");
    p.party = [...order];
    this.ctx.store.savePlayer(p);
  }

  setFavorite(playerId: string, creatureId: string, favorite: boolean): void {
    const p = requirePlayer(this.ctx, playerId);
    const c = requireOwnCreature(this.ctx, p, creatureId);
    c.favorite = favorite;
    this.ctx.store.saveCreature(c);
  }

  rename(playerId: string, creatureId: string, nickname: string | null): void {
    const p = requirePlayer(this.ctx, playerId);
    const c = requireOwnCreature(this.ctx, p, creatureId);
    const clean = nickname?.trim() ?? "";
    if (clean && !NICKNAME.test(clean)) throw new GameError("BAD_REQUEST", "el mote debe tener 1–12 letras, números o espacios");
    c.nickname = clean || null;
    this.ctx.store.saveCreature(c);
  }

  healParty(playerId: string): void {
    const p = requirePlayer(this.ctx, playerId);
    requireNotInBattle(p);
    for (const id of p.party) {
      const c = this.ctx.store.getCreature(id)!;
      c.hp = statsOf(this.ctx.data, c).hp;
      this.ctx.store.saveCreature(c);
    }
  }
}
