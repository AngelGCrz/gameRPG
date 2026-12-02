import type { ItemDef } from "@aetherbound/game-core";
import { requireNotInBattle, requireOwnCreature, requirePlayer, type ServerContext } from "../context.js";
import { GameError, assert } from "../errors.js";
import type { LedgerEntry, PlayerRecord } from "../store/Store.js";
import { statsOf } from "./CreatureFactory.js";

export type Currency = "shards" | "glory";

export type InventoryChange =
  | { readonly kind: "item"; readonly itemId: string; readonly delta: number }
  | { readonly kind: "currency"; readonly currency: Currency; readonly delta: number };

/** Motivo de cada movimiento: imprescindible para auditar y detectar abusos. */
export type LedgerReason =
  | "new_player"
  | "battle_item"
  | "capture_seal"
  | "battle_reward"
  | "evolution"
  | "item_use"
  | "pvp_reward"
  | "season_reward"
  | "tournament_reward"
  | "quest_reward";

export interface ApplyOptions {
  /**
   * Las recompensas que superarían el máximo por pila se recortan (se registra
   * la cantidad realmente recibida). Los gastos nunca se recortan: o hay
   * saldo suficiente o la operación entera falla.
   */
  readonly clampGains?: boolean;
}

export interface InventoryItemView {
  readonly itemId: string;
  readonly name: string;
  readonly description: string;
  readonly category: ItemDef["category"];
  readonly quantity: number;
  /** Dónde se usa: "battle" (sellos), "outside" (curación), "evolution" (desde la ficha de la criatura). */
  readonly usage: "battle" | "outside" | "evolution";
}

export interface InventoryView {
  readonly items: readonly InventoryItemView[];
  readonly shards: number;
  readonly glory: number;
  readonly maxStack: number;
}

/**
 * Única puerta para cambiar objetos y monedas de un jugador (arquitectura:
 * "Economy es la única puerta"). Garantiza:
 *  - atomicidad: se validan todos los cambios antes de aplicar ninguno;
 *  - sin saldos negativos ni pilas por encima del máximo;
 *  - libro mayor con el motivo de cada movimiento.
 * En producción, `apply` será una transacción de PostgreSQL con SELECT … FOR UPDATE.
 */
export class InventoryService {
  constructor(private readonly ctx: ServerContext) {}

  quantity(p: PlayerRecord, itemId: string): number {
    return p.items[itemId] ?? 0;
  }

  apply(p: PlayerRecord, changes: readonly InventoryChange[], reason: LedgerReason, opts: ApplyOptions = {}): LedgerEntry {
    const max = this.ctx.data.progression.inventory.maxStack;
    // 1) Validar y calcular el resultado sin tocar nada.
    const nextItems = { ...p.items };
    const next = { shards: p.shards ?? 0, glory: p.glory ?? 0 };
    const applied: InventoryChange[] = [];
    for (const ch of changes) {
      assert(Number.isInteger(ch.delta) && ch.delta !== 0, "BAD_REQUEST", "cantidad inválida");
      if (ch.kind === "item") {
        if (!this.ctx.data.items.has(ch.itemId)) throw new GameError("NOT_FOUND", `objeto desconocido "${ch.itemId}"`);
        const current = nextItems[ch.itemId] ?? 0;
        let delta = ch.delta;
        if (delta > 0 && current + delta > max) {
          assert(opts.clampGains, "INVALID_ACTION", `no puedes llevar más de ${max} unidades de ese objeto`);
          delta = max - current;
        }
        assert(current + delta >= 0, "ITEM_MISSING", `no te quedan unidades de ${this.ctx.data.items.get(ch.itemId)!.name}`);
        if (delta === 0) continue;
        nextItems[ch.itemId] = current + delta;
        applied.push({ ...ch, delta });
      } else {
        const result = next[ch.currency] + ch.delta;
        assert(result >= 0, "ITEM_MISSING", `no tienes suficientes ${ch.currency === "shards" ? "Esquirlas" : "Sellos de Gloria"}`);
        next[ch.currency] = result;
        applied.push(ch);
      }
    }
    // 2) Aplicar de golpe y registrar.
    p.items = Object.fromEntries(Object.entries(nextItems).filter(([, n]) => n > 0));
    p.shards = next.shards;
    p.glory = next.glory;
    const entry: LedgerEntry = { id: this.ctx.ids("tx"), playerId: p.id, at: new Date(this.ctx.now()).toISOString(), reason, changes: applied };
    this.ctx.store.savePlayer(p);
    this.ctx.store.appendLedger(entry, this.ctx.data.progression.inventory.ledgerRetention);
    return entry;
  }

  /** Atajo: consume 1 unidad de un objeto (falla si no hay). */
  consume(p: PlayerRecord, itemId: string, reason: LedgerReason): void {
    this.apply(p, [{ kind: "item", itemId, delta: -1 }], reason);
  }

  view(playerId: string): InventoryView {
    const p = requirePlayer(this.ctx, playerId);
    const items = Object.entries(p.items)
      .filter(([, n]) => n > 0)
      .map(([itemId, quantity]) => {
        const def = this.ctx.data.items.get(itemId)!;
        const usage = def.category === "seal" ? "battle" : def.category === "heal" ? "outside" : "evolution";
        return { itemId, name: def.name, description: def.description, category: def.category, quantity, usage } as const;
      })
      .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name, "es"));
    return { items, shards: p.shards ?? 0, glory: p.glory ?? 0, maxStack: this.ctx.data.progression.inventory.maxStack };
  }

  /** Usa un objeto fuera de combate sobre una criatura propia (hoy: objetos de curación). */
  useOnCreature(playerId: string, itemId: string, creatureId: string): { healed: number; hp: number; maxHp: number } {
    const p = requirePlayer(this.ctx, playerId);
    requireNotInBattle(p);
    const def = this.ctx.data.items.get(itemId);
    if (!def) throw new GameError("NOT_FOUND", "objeto desconocido");
    assert(def.category === "heal", "INVALID_ACTION", def.category === "seal" ? "los sellos se usan en combate" : "este objeto se usa desde la ficha de evolución");
    const c = requireOwnCreature(this.ctx, p, creatureId);
    const maxHp = statsOf(this.ctx.data, c).hp;
    assert(c.hp < maxHp, "INVALID_ACTION", "la criatura ya tiene la vida al máximo");
    this.consume(p, itemId, "item_use");
    const healed = Math.min(maxHp - c.hp, Math.max(1, Math.floor(maxHp * def.healFraction)));
    c.hp += healed;
    this.ctx.store.saveCreature(c);
    this.ctx.events.emit("item.used", { playerId: p.id, itemId });
    return { healed, hp: c.hp, maxHp };
  }

  ledger(playerId: string, limit = 50): LedgerEntry[] {
    requirePlayer(this.ctx, playerId);
    return this.ctx.store.ledgerOf(playerId, limit);
  }
}
