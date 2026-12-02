import {
  Rng,
  captureChance,
  weightedAi,
  battleStart,
  forcedSwitch,
  rollCapture,
  sealMultiplier,
  syncMultiplier,
  resolveTurn,
  activeOf,
  toBattleCreature,
  xpYield,
  type StageKey,
  computeStats,
  initialMoves,
  type BattleAction,
  type BattleCreature,
  type BattleData,
  type BattleEvent,
  type CreatureInstance,
} from "@aetherbound/game-core";
import { battleDataOf, toBattle as toBattleShared, traitOf } from "../combat.js";
import { GameError, assert } from "../errors.js";
import { requirePlayer, requireStarter, type ServerContext } from "../context.js";
import type { BattleRecord, PlayerRecord, WildRecord } from "../store/Store.js";
import { battleView, type BattleView } from "../views.js";
import type { CodexService } from "./CodexService.js";
import type { CollectionService } from "./CollectionService.js";
import { statsOf } from "./CreatureFactory.js";
import type { InventoryService } from "./InventoryService.js";
import type { ProgressionService, XpResult } from "./ProgressionService.js";

export type PlayerBattleAction =
  | { kind: "ability"; abilityId: string }
  | { kind: "switch"; index: number }
  | { kind: "item"; itemId: string }
  | { kind: "capture"; sealId: string }
  | { kind: "flee" };

export type ServerBattleEvent =
  | BattleEvent
  | { t: "item"; itemId: string; name: string; amount: number; hp: number }
  | { t: "captureStart"; sealId: string; sealName: string }
  | { t: "capture"; success: boolean; shakes: number; chance: number; creatureId: string | null; storedIn: "party" | "storage" | null }
  | { t: "flee"; success: boolean }
  | { t: "xp"; result: XpResult }
  | { t: "reward"; shards: number; items: readonly { itemId: string; name: string; quantity: number }[] }
  | { t: "end"; outcome: NonNullable<BattleRecord["outcome"]> };

/**
 * Para la criatura salvaje (side 1), los eventos con vida llevan `hp` como
 * fracción 0–1 y `amount` = 0: el cliente no puede deducir sus stats ocultas.
 */
export interface BattleUpdate {
  readonly battle: BattleView;
  readonly events: readonly ServerBattleEvent[];
}

function revealsWildPassive(events: readonly ServerBattleEvent[]): boolean {
  return events.some((e) => e.t === "passive" && e.side === 1);
}

function redactWild(events: readonly ServerBattleEvent[], wildMaxHp: number): ServerBattleEvent[] {
  return events.map((e) => {
    if ((e.t === "damage" || e.t === "heal" || e.t === "statusDamage") && e.side === 1) {
      return { ...e, amount: 0, hp: Math.round((e.hp / Math.max(1, wildMaxHp)) * 1000) / 1000 };
    }
    return e;
  });
}

/**
 * Combate contra criaturas salvajes y captura, 100 % en servidor: el cliente
 * envía la acción elegida y recibe el registro de eventos y el estado visible.
 */
export class BattleService {
  private readonly battleData: BattleData;

  constructor(
    private readonly ctx: ServerContext,
    private readonly progression: ProgressionService,
    private readonly collection: CollectionService,
    private readonly codex: CodexService,
    private readonly inventory: InventoryService,
  ) {
    const d = ctx.data;
    this.battleData = battleDataOf(d);
  }

  startWild(playerId: string, wildId: string): BattleUpdate {
    const { store } = this.ctx;
    const p = requirePlayer(this.ctx, playerId);
    requireStarter(p);
    assert(!p.activeBattleId, "IN_BATTLE", "ya estás en un combate");
    const wild = store.getWild(wildId);
    if (!wild || wild.ownerId !== p.id) throw new GameError("WILD_UNAVAILABLE", "esa criatura ya no está");
    assert(wild.state === "free" && wild.expiresAt >= this.ctx.now(), "WILD_UNAVAILABLE", "esa criatura ya no está");
    const party = p.party.map((id) => store.getCreature(id)!);
    const lead = party.findIndex((c) => c.hp > 0);
    assert(lead >= 0, "NO_HEALTHY_CREATURE", "todas tus criaturas están debilitadas; cúralas en una Piedra de Resonancia");

    const mine = party.map((c) => this.toBattle(c));
    mine[lead]!.participated = true;
    const battle: BattleRecord = {
      id: this.ctx.ids("battle"),
      playerId: p.id,
      wildId,
      region: wild.region,
      sides: [{ creatures: mine, active: lead }, { creatures: [this.wildToBattle(wild)], active: 0 }],
      rngState: Math.floor(this.ctx.rng.next() * 2 ** 32),
      turn: 0,
      status: "active",
      outcome: null,
      fleeAttempts: 0,
      challenge: null,
    };
    const startEvents = battleStart(battle.sides, this.battleData);
    wild.state = "battle";
    store.saveWild(wild);
    p.activeBattleId = battle.id;
    this.codex.markSeen(p, wild.speciesId);
    store.savePlayer(p);
    store.saveBattle(battle);
    if (revealsWildPassive(startEvents)) battle.wildPassiveRevealed = true;
    return { battle: this.view(battle, p), events: redactWild(startEvents, activeOf(battle.sides[1]).stats.hp) };
  }

  act(playerId: string, battleId: string, action: PlayerBattleAction): BattleUpdate {
    const { b, p } = this.load(playerId, battleId);
    assert(!b.challenge, "INVALID_STATE", "termina primero la Sintonía de captura");
    const rng = new Rng(b.rngState);
    const events: ServerBattleEvent[] = [];
    const [mine, theirs] = b.sides;
    const active = activeOf(mine);

    if (b.status === "awaitingSwitch") {
      assert(action.kind === "switch", "INVALID_ACTION", "tu criatura se ha debilitado: elige otra");
      this.validateSwitch(b, action.index);
      events.push(...forcedSwitch(b.sides, 0, action.index, this.battleData));
      b.status = "active";
      return this.finish(b, p, rng, events);
    }

    let playerAction: BattleAction = { kind: "none" };
    switch (action.kind) {
      case "ability": {
        assert(active.abilities.includes(action.abilityId), "INVALID_ACTION", "esa habilidad no está equipada");
        const cost = this.ctx.data.abilities.get(action.abilityId)!.etherCost;
        assert(active.ether >= cost, "NOT_ENOUGH_ETHER", "no tienes Éter suficiente");
        playerAction = action;
        break;
      }
      case "switch":
        this.validateSwitch(b, action.index);
        playerAction = action;
        break;
      case "item": {
        const item = this.ctx.data.items.get(action.itemId);
        assert(item?.category === "heal", "INVALID_ACTION", "ese objeto no se puede usar en combate");
        this.inventory.consume(p, action.itemId, "battle_item");
        this.ctx.events.emit("item.used", { playerId: p.id, itemId: action.itemId });
        const amount = Math.min(active.stats.hp - active.hp, Math.floor(active.stats.hp * item.healFraction));
        active.hp += amount;
        events.push({ t: "item", itemId: item.id, name: item.name, amount, hp: active.hp });
        break;
      }
      case "flee": {
        b.fleeAttempts++;
        const wild = activeOf(theirs);
        const f = this.ctx.data.combat.flee;
        const chance = Math.min(1, f.base + (active.stats.spd - wild.stats.spd) / (2 * Math.max(1, wild.stats.spd)) + f.perAttempt * (b.fleeAttempts - 1));
        const success = rng.next() < Math.max(f.min, chance);
        events.push({ t: "flee", success });
        if (success) {
          b.rngState = rng.state;
          return this.end(b, p, "fled", events);
        }
        break;
      }
      case "capture": {
        const seal = this.ctx.data.items.get(action.sealId);
        assert(seal?.category === "seal", "INVALID_ACTION", "eso no es un sello de captura");
        this.inventory.consume(p, action.sealId, "capture_seal");
        b.challenge = { attemptId: this.ctx.ids("cap"), sealId: seal.id, pulsesMs: this.pulses(rng) };
        b.rngState = rng.state;
        this.ctx.store.saveBattle(b);
        return { battle: this.view(b, p), events: [{ t: "captureStart", sealId: seal.id, sealName: seal.name }] };
      }
    }
    events.push(...resolveTurn(b.sides, [playerAction, weightedAi(theirs, mine, this.battleData, rng)], this.battleData, rng));
    return this.finish(b, p, rng, events);
  }

  /** Segunda fase de la captura: el cliente envía los tiempos de pulsación del minijuego. */
  captureSync(playerId: string, battleId: string, attemptId: string, pressesMs: readonly number[]): BattleUpdate {
    const { b, p } = this.load(playerId, battleId);
    const challenge = b.challenge;
    assert(challenge && challenge.attemptId === attemptId, "INVALID_STATE", "no hay una captura en curso con ese id");
    assert(pressesMs.length <= 8 && pressesMs.every((t) => Number.isFinite(t) && t >= 0 && t < 10000), "BAD_REQUEST", "pulsaciones inválidas");
    b.challenge = null;
    const rng = new Rng(b.rngState);
    const [mine, theirs] = b.sides;
    const wildBattle = activeOf(theirs);
    const wild = this.ctx.store.getWild(b.wildId)!;
    const species = this.ctx.data.species.get(wild.speciesId)!;
    const env = this.ctx.env.context(b.region);
    const chance = captureChance({
      catchBase: this.ctx.data.rarities.get(species.rarity)!.catchBase,
      hp: wildBattle.hp,
      maxHp: wildBattle.stats.hp,
      status: wildBattle.status?.kind ?? null,
      sealMultiplier: sealMultiplier(this.ctx.data.items.get(challenge.sealId)!, species.elements, env),
      syncMultiplier: syncMultiplier(challenge.pulsesMs, pressesMs),
      failedAttempts: p.failedCaptures[species.id] ?? 0,
    });
    const { success, shakes } = rollCapture(chance, () => rng.next());
    const events: ServerBattleEvent[] = [];
    if (success) {
      const creature = this.ctx.factory.create(
        { speciesId: wild.speciesId, level: wild.level, ownerId: p.id, origin: "wild", variant: wild.variant, potential: wild.potential, natureId: wild.natureId, hp: wildBattle.hp, traitId: wildBattle.passive },
        rng,
      );
      this.ctx.store.saveCreature(creature);
      const storedIn = this.collection.place(p.id, creature.id);
      this.codex.markCaught(p, species.id);
      delete p.failedCaptures[species.id];
      this.ctx.events.emit("creature.captured", { playerId: p.id, speciesId: species.id, elements: species.elements, region: b.region, timeOfDay: env.timeOfDay, weather: env.weather });
      events.push({ t: "capture", success, shakes, chance, creatureId: creature.id, storedIn });
      events.push(...this.awardXp(b, p, Math.floor(xpYield(species, wild.level) * 0.5)));
      b.rngState = rng.state;
      return this.end(b, p, "captured", events);
    }
    p.failedCaptures[species.id] = (p.failedCaptures[species.id] ?? 0) + 1;
    events.push({ t: "capture", success, shakes, chance, creatureId: null, storedIn: null });
    events.push(...resolveTurn(b.sides, [{ kind: "none" }, weightedAi(theirs, mine, this.battleData, rng)], this.battleData, rng));
    return this.finish(b, p, rng, events);
  }

  // ---------------------------------------------------------------- internos

  private finish(b: BattleRecord, p: PlayerRecord, rng: Rng, events: ServerBattleEvent[]): BattleUpdate {
    b.turn++;
    if (revealsWildPassive(events)) b.wildPassiveRevealed = true;
    b.rngState = rng.state;
    this.syncHp(b);
    const [mine, theirs] = b.sides;
    if (activeOf(theirs).hp <= 0) {
      const wild = this.ctx.store.getWild(b.wildId)!;
      events.push(...this.awardXp(b, p, xpYield(this.ctx.data.species.get(wild.speciesId)!, wild.level)));
      events.push(this.grantRewards(p, wild, rng));
      const defeated = this.ctx.data.species.get(wild.speciesId)!;
      this.ctx.events.emit("wild.defeated", { playerId: p.id, speciesId: defeated.id, elements: defeated.elements, region: b.region });
      for (const c of mine.creatures) if (c.participated && c.hp > 0) this.bumpBond(c.uid);
      return this.end(b, p, "won", events);
    }
    if (activeOf(mine).hp <= 0) {
      if (mine.creatures.some((c) => c.hp > 0)) b.status = "awaitingSwitch";
      else {
        // Derrota: el equipo vuelve curado al último punto seguro (sin pérdida de objetos, GDD).
        const update = this.end(b, p, "lost", events);
        this.collection.healParty(p.id);
        return update;
      }
    }
    this.ctx.store.saveBattle(b);
    return { battle: this.view(b, p), events: redactWild(events, activeOf(theirs).stats.hp) };
  }

  private end(b: BattleRecord, p: PlayerRecord, outcome: NonNullable<BattleRecord["outcome"]>, events: ServerBattleEvent[]): BattleUpdate {
    b.status = "over";
    b.outcome = outcome;
    this.syncHp(b);
    p.activeBattleId = null;
    this.ctx.store.savePlayer(p);
    events.push({ t: "end", outcome });
    const view = this.view(b, p);
    const redacted = redactWild(events, activeOf(b.sides[1]).stats.hp);
    this.ctx.store.deleteWild(b.wildId);
    this.ctx.store.deleteBattle(b.id);
    return { battle: view, events: redacted };
  }

  private awardXp(b: BattleRecord, p: PlayerRecord, total: number): ServerBattleEvent[] {
    const events: ServerBattleEvent[] = [];
    const share = this.ctx.data.progression.benchXpShare;
    for (const bc of b.sides[0].creatures) {
      const c = this.ctx.store.getCreature(bc.uid);
      if (!c || c.hp <= 0) continue;
      const amount = Math.floor(total * (bc.participated ? 1 : share));
      if (amount <= 0) continue;
      const result = this.progression.grantXp(c, amount, b.region);
      this.ctx.store.saveCreature(c);
      events.push({ t: "xp", result });
    }
    void p;
    return events;
  }

  private bumpBond(creatureId: string): void {
    const c = this.ctx.store.getCreature(creatureId);
    if (!c) return;
    c.bond = Math.min(this.ctx.data.progression.maxBond, c.bond + 1);
    this.ctx.store.saveCreature(c);
  }

  private syncHp(b: BattleRecord): void {
    for (const bc of b.sides[0].creatures) {
      const c = this.ctx.store.getCreature(bc.uid);
      if (c) {
        c.hp = bc.hp;
        this.ctx.store.saveCreature(c);
      }
    }
  }

  private load(playerId: string, battleId: string): { b: BattleRecord; p: PlayerRecord } {
    const p = requirePlayer(this.ctx, playerId);
    const b = this.ctx.store.getBattle(battleId);
    if (!b || b.playerId !== p.id || p.activeBattleId !== b.id) throw new GameError("NOT_FOUND", "combate no encontrado");
    assert(b.status !== "over", "INVALID_STATE", "el combate ha terminado");
    return { b, p };
  }

  private validateSwitch(b: BattleRecord, index: number): void {
    const side = b.sides[0];
    const target = side.creatures[index];
    assert(Number.isInteger(index) && target, "INVALID_ACTION", "criatura inválida");
    assert(index !== side.active, "INVALID_ACTION", "esa criatura ya está en combate");
    assert(target.hp > 0, "INVALID_ACTION", "esa criatura está debilitada");
  }

  private pulses(rng: Rng): number[] {
    const cfg = this.ctx.data.progression.capture;
    const out: number[] = [];
    let t = cfg.syncLeadMs;
    for (let i = 0; i < cfg.syncPulses; i++) {
      t += i === 0 ? 0 : rng.int(cfg.syncMinGapMs, cfg.syncMaxGapMs);
      out.push(t);
    }
    return out;
  }

  private toBattle(c: CreatureInstance): BattleCreature {
    return toBattleShared(this.ctx.data, c);
  }

  private wildToBattle(w: WildRecord): BattleCreature {
    const { data } = this.ctx;
    const species = data.species.get(w.speciesId)!;
    const stats = computeStats(species.baseStats, w.level, w.potential, data.natures.get(w.natureId));
    // La pasiva del salvaje se deriva de forma estable de su id (oculta hasta que se activa).
    const passive = species.passives[hashIndex(w.id, species.passives.length)] ?? null;
    return toBattleCreature(
      { uid: w.id, speciesId: w.speciesId, name: species.name, level: w.level, elements: species.elements, stats, hp: stats.hp, abilities: initialMoves(species, w.level).equipped, passive },
      this.battleData.config,
    );
  }

  /** Recompensas por vencer (data/rewards.json): Esquirlas según nivel y rareza, y objetos al azar. */
  private grantRewards(p: PlayerRecord, wild: WildRecord, rng: Rng): ServerBattleEvent {
    const { data } = this.ctx;
    const cfg = data.rewards.wild;
    const rarity = data.species.get(wild.speciesId)!.rarity;
    const shards = Math.round((cfg.shardsBase + cfg.shardsPerLevel * wild.level) * (cfg.rarityShardMultiplier[rarity] ?? 1) * (wild.variant === "alpha" ? cfg.alphaShardMultiplier : 1));
    const dropped = cfg.drops.filter((d) => rng.next() < d.chance).map((d) => d.item);
    const entry = this.inventory.apply(
      p,
      [{ kind: "currency", currency: "shards", delta: shards }, ...dropped.map((itemId) => ({ kind: "item" as const, itemId, delta: 1 }))],
      "battle_reward",
      { clampGains: true },
    );
    // Se informa de lo realmente recibido (las pilas llenas se recortan).
    const items = entry.changes.flatMap((ch) => (ch.kind === "item" ? [{ itemId: ch.itemId, name: data.items.get(ch.itemId)!.name, quantity: ch.delta }] : []));
    return { t: "reward", shards, items };
  }

  private view(b: BattleRecord, p: PlayerRecord): BattleView {
    const variants = new Map<string, CreatureInstance["variant"]>();
    for (const c of b.sides[0].creatures) variants.set(c.uid, this.ctx.store.getCreature(c.uid)?.variant ?? "normal");
    const wild = this.ctx.store.getWild(b.wildId);
    return battleView(this.ctx.data, b, p, { party: variants, wild: wild?.variant ?? "normal" });
  }
}

function hashIndex(id: string, n: number): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return n > 0 ? (h >>> 0) % n : 0;
}

export type { StageKey };
