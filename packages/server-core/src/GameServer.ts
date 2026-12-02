import { Rng, type TimeOfDay, type Weather } from "@aetherbound/game-core";
import type { GameData } from "@aetherbound/game-data";
import type { ServerContext } from "./context.js";
import { requirePlayer } from "./context.js";
import { GameError, assert } from "./errors.js";
import { DomainEventBus } from "./events.js";
import { randomIds, type IdGenerator } from "./ids.js";
import type { PlayerView, RequestType, Response } from "./protocol.js";
import { BattleService, type PlayerBattleAction } from "./services/BattleService.js";
import { CodexService } from "./services/CodexService.js";
import { CollectionService } from "./services/CollectionService.js";
import { CreatureFactory } from "./services/CreatureFactory.js";
import { EncounterService } from "./services/EncounterService.js";
import { EnvironmentService } from "./services/EnvironmentService.js";
import { InventoryService } from "./services/InventoryService.js";
import { ProgressionService } from "./services/ProgressionService.js";
import { QuestService } from "./services/QuestService.js";
import { ChallengeService } from "./pvp/ChallengeService.js";
import { MatchmakingService } from "./pvp/MatchmakingService.js";
import { PvpService, type PvpMatch, type PvpPlayerAction } from "./pvp/PvpService.js";
import { RankingService } from "./pvp/RankingService.js";
import { TournamentService } from "./pvp/TournamentService.js";
import type { PlayerRecord, Store } from "./store/Store.js";
import * as v from "./validate.js";

export interface GameServerOptions {
  readonly data: GameData;
  readonly store: Store;
  readonly now?: () => number;
  readonly seed?: number;
  readonly ids?: IdGenerator;
  /** Habilita peticiones debug.* (solo desarrollo). */
  readonly allowDebug?: boolean;
}

const TIMES: readonly TimeOfDay[] = ["dawn", "day", "dusk", "night"];
const WEATHERS: readonly Weather[] = ["clear", "rain", "storm", "fog", "snow", "heat", "none"];

/**
 * Fachada del servidor de juego. Recibe (playerId de la sesión, tipo, payload
 * sin validar) y devuelve una respuesta serializable. El gateway WebSocket de
 * NestJS solo tendrá que llamar a `handle`.
 */
export class GameServer {
  readonly ctx: ServerContext;
  readonly encounters: EncounterService;
  readonly battles: BattleService;
  readonly collection: CollectionService;
  readonly progression: ProgressionService;
  readonly codex: CodexService;
  readonly inventory: InventoryService;
  readonly quests: QuestService;
  readonly pvp: PvpService;
  readonly ranking: RankingService;
  readonly matchmaking: MatchmakingService;
  readonly challenges: ChallengeService;
  readonly tournaments: TournamentService;
  private readonly allowDebug: boolean;

  constructor(opts: GameServerOptions) {
    const now = opts.now ?? Date.now;
    const ids = opts.ids ?? randomIds;
    this.ctx = {
      data: opts.data,
      store: opts.store,
      now,
      ids,
      rng: new Rng(opts.seed ?? Math.floor(Math.random() * 2 ** 32)),
      env: new EnvironmentService(opts.data.environment, now),
      factory: new CreatureFactory(opts.data, ids, now),
      events: new DomainEventBus(),
    };
    this.allowDebug = opts.allowDebug ?? false;
    this.codex = new CodexService(this.ctx);
    this.inventory = new InventoryService(this.ctx);
    this.quests = new QuestService(this.ctx, this.inventory);
    this.progression = new ProgressionService(this.ctx, this.inventory);
    this.collection = new CollectionService(this.ctx);
    this.encounters = new EncounterService(this.ctx);
    this.battles = new BattleService(this.ctx, this.progression, this.collection, this.codex, this.inventory);
    this.pvp = new PvpService(this.ctx);
    this.ranking = new RankingService(this.ctx, this.inventory);
    this.matchmaking = new MatchmakingService(this.ctx, this.pvp, this.ranking);
    this.challenges = new ChallengeService(this.ctx, this.pvp);
    this.tournaments = new TournamentService(this.ctx, this.pvp, this.ranking, this.inventory);
    this.pvp.onFinished((m) => this.onPvpFinished(m));
  }

  /** Reloj del servidor: el gateway lo llama periódicamente (p. ej. cada segundo). */
  tick(now = this.ctx.now()): void {
    this.pvp.tick(now);
    this.matchmaking.tryMatch(now);
    this.ranking.closeEndedSeasons(this.ctx.store.allPlayers(), now);
  }

  /** Recompensas y clasificación al terminar una partida PvP (siempre decididas aquí). */
  private onPvpFinished(m: PvpMatch): void {
    const r = this.ctx.data.rewards.pvp;
    if (m.ranked) this.ranking.record(m);
    m.players.forEach((id, seat) => {
      const glory = m.ranked ? (m.winner === seat ? r.rankedWinGlory : r.rankedLossGlory) : r.casualGlory;
      if (glory > 0) this.inventory.apply(requirePlayer(this.ctx, id), [{ kind: "currency", currency: "glory", delta: glory }], "pvp_reward");
    });
  }

  /** Crea el jugador si no existe (en línea: al registrarse la cuenta). */
  ensurePlayer(playerId: string): PlayerRecord {
    const existing = this.ctx.store.getPlayer(playerId);
    if (existing) return existing;
    const p: PlayerRecord = {
      id: playerId,
      createdAt: new Date(this.ctx.now()).toISOString(),
      starterChosen: false,
      party: [],
      storage: [],
      items: {},
      codex: { seen: {}, caught: {} },
      failedCaptures: {},
      activeBattleId: null,
    };
    this.ctx.store.savePlayer(p);
    const start = Object.entries(this.ctx.data.progression.newPlayer.items).map(([itemId, delta]) => ({ kind: "item" as const, itemId, delta }));
    if (start.length) this.inventory.apply(p, start, "new_player");
    return p;
  }

  handle<K extends RequestType>(playerId: string, type: K, payload: unknown): Response<K> {
    try {
      return { ok: true, data: this.dispatch(playerId, type, payload) as never };
    } catch (error) {
      if (error instanceof GameError) return { ok: false, error: { code: error.code, message: error.message } };
      console.error("[server] error inesperado", error);
      return { ok: false, error: { code: "INVALID_STATE", message: "error interno del servidor" } };
    }
  }

  private dispatch(playerId: string, type: RequestType, payload: unknown): unknown {
    const o = v.obj(payload ?? {});
    switch (type) {
      case "player.get":
        return this.playerView(requirePlayer(this.ctx, playerId));
      case "player.chooseStarter":
        return this.chooseStarter(playerId, v.str(o, "speciesId"));
      case "env.get":
        return this.ctx.env.context(v.str(o, "region"));
      case "encounter.spawn":
        return this.encounters.spawn(playerId, v.str(o, "region"), v.str(o, "table"));
      case "encounter.release":
        this.encounters.release(playerId, v.str(o, "wildId"));
        return { ok: true };
      case "battle.startWild":
        assert(!this.pvp.activeMatchOf(playerId), "IN_BATTLE", "estás en una partida PvP");
        return this.battles.startWild(playerId, v.str(o, "wildId"));
      case "battle.action":
        return this.battles.act(playerId, v.str(o, "battleId"), parseAction(o["action"]));
      case "battle.captureSync":
        return this.battles.captureSync(playerId, v.str(o, "battleId"), v.str(o, "attemptId"), v.numArray(o, "pressesMs", 8));
      case "collection.get":
        return this.collection.view(playerId, this.ctx.env.context(v.str(o, "region")));
      case "collection.moveToParty":
        this.collection.moveToParty(playerId, v.str(o, "creatureId"));
        return { ok: true };
      case "collection.moveToStorage":
        this.collection.moveToStorage(playerId, v.str(o, "creatureId"));
        return { ok: true };
      case "collection.swap":
        this.collection.swap(playerId, v.str(o, "partyCreatureId"), v.str(o, "storageCreatureId"));
        return { ok: true };
      case "collection.reorderParty":
        this.collection.reorderParty(playerId, v.strArray(o, "order", this.ctx.data.progression.partySize));
        return { ok: true };
      case "collection.setFavorite":
        this.collection.setFavorite(playerId, v.str(o, "creatureId"), v.bool(o, "favorite"));
        return { ok: true };
      case "collection.rename":
        this.collection.rename(playerId, v.str(o, "creatureId"), v.optStr(o, "nickname", 24));
        return { ok: true };
      case "collection.healParty":
        this.collection.healParty(playerId);
        return { ok: true };
      case "creature.setAbilities":
        this.progression.setEquipped(playerId, v.str(o, "creatureId"), v.strArray(o, "abilities", 4));
        return { ok: true };
      case "creature.evolve":
        return this.progression.evolve(playerId, v.str(o, "creatureId"), v.str(o, "to"), v.str(o, "region"));
      case "creature.choosePath":
        this.progression.choosePath(playerId, v.str(o, "creatureId"), v.str(o, "pathId"));
        return { ok: true };
      case "codex.get":
        return this.codex.view(playerId);
      case "quest.log":
        return this.quests.log(playerId);
      case "quest.accept":
        return this.quests.accept(playerId, v.str(o, "questId"));
      case "quest.claim":
        return this.quests.claim(playerId, v.str(o, "questId"));
      case "quest.talk":
        return this.quests.talk(playerId, v.str(o, "npc", 40));
      case "quest.visit":
        this.quests.visit(playerId, v.str(o, "region", 40));
        return { ok: true };
      case "inventory.get":
        return this.inventory.view(playerId);
      case "inventory.use":
        assert(!this.pvp.activeMatchOf(playerId), "IN_BATTLE", "estás en una partida PvP");
        return this.inventory.useOnCreature(playerId, v.str(o, "itemId"), v.str(o, "creatureId"));
      case "inventory.ledger":
        return this.inventory.ledger(playerId, o["limit"] === undefined ? 50 : v.int(o, "limit", 1, 200));
      case "debug.setEnvironment": {
        assert(this.allowDebug, "DEBUG_DISABLED", "peticiones de depuración deshabilitadas");
        const timeOfDay = o["timeOfDay"] === undefined ? undefined : v.oneOf(o, "timeOfDay", TIMES);
        const weather = o["weather"] === undefined ? undefined : v.oneOf(o, "weather", WEATHERS);
        this.ctx.env.setOverride({ ...(timeOfDay ? { timeOfDay } : {}), ...(weather ? { weather } : {}) });
        return { ok: true };
      }
      case "pvp.formats":
        return Object.entries(this.ctx.data.pvp.formats).map(([id, f]) => ({ id, name: f.name, ranked: f.ranked, level: f.level, teamSize: f.teamSize, picks: f.picks }));
      case "pvp.season": {
        const s = this.ranking.currentSeason();
        return { id: s.id, name: s.name, start: s.start, end: s.end };
      }
      case "pvp.queue": {
        const res = this.matchmaking.enqueue(playerId, v.str(o, "format"), v.strArray(o, "team", 6));
        this.matchmaking.tryMatch();
        return { ...res, matchId: this.pvp.activeMatchOf(playerId)?.id ?? null };
      }
      case "pvp.leaveQueue":
        this.matchmaking.leave(playerId);
        return { ok: true };
      case "pvp.challenge":
        return this.challenges.challenge(playerId, v.str(o, "targetPlayerId"), v.str(o, "format"), v.strArray(o, "team", 6));
      case "pvp.challenges":
        return this.challenges.pendingFor(playerId);
      case "pvp.accept":
        return this.pvp.view(playerId, this.challenges.accept(playerId, v.str(o, "challengeId"), v.strArray(o, "team", 6)).id);
      case "pvp.decline":
        this.challenges.decline(playerId, v.str(o, "challengeId"));
        return { ok: true };
      case "pvp.current": {
        const m = this.pvp.activeMatchOf(playerId);
        return m ? this.pvp.view(playerId, m.id) : null;
      }
      case "pvp.match":
        return this.pvp.view(playerId, v.str(o, "matchId"));
      case "pvp.pick": {
        const id = v.str(o, "matchId");
        this.pvp.pick(playerId, id, v.numArray(o, "picks", 6));
        return this.pvp.view(playerId, id);
      }
      case "pvp.action": {
        const id = v.str(o, "matchId");
        this.pvp.act(playerId, id, parsePvpAction(o["action"]));
        return this.pvp.view(playerId, id);
      }
      case "pvp.forfeit": {
        const id = v.str(o, "matchId");
        this.pvp.forfeit(playerId, id);
        return this.pvp.view(playerId, id);
      }
      case "pvp.rating":
        return this.ranking.view(playerId, v.str(o, "format"), this.ctx.store.allPlayers());
      case "pvp.leaderboard":
        return this.ranking.leaderboard(v.str(o, "format"), this.ctx.store.allPlayers(), o["limit"] === undefined ? 100 : v.int(o, "limit", 1, 500));
      case "tournament.create":
        return this.tournaments.create(playerId, v.str(o, "name", 60), v.str(o, "format"), v.int(o, "maxPlayers", 2, 256));
      case "tournament.join":
        this.tournaments.join(playerId, v.str(o, "tournamentId"), v.strArray(o, "team", 6));
        return { ok: true };
      case "tournament.start":
        return this.tournaments.start(playerId, v.str(o, "tournamentId"));
      case "tournament.get":
        return this.tournaments.get(v.str(o, "tournamentId"));
      default:
        throw new GameError("UNKNOWN_REQUEST", `petición desconocida "${String(type)}"`);
    }
  }

  private chooseStarter(playerId: string, speciesId: string): PlayerView {
    const { data, store, factory, rng } = this.ctx;
    const p = requirePlayer(this.ctx, playerId);
    assert(!p.starterChosen, "STARTER_ALREADY_CHOSEN", "ya elegiste tu criatura inicial");
    assert(data.progression.newPlayer.starters.includes(speciesId), "INVALID_ACTION", "esa criatura no es una opción inicial");
    const creature = factory.create({ speciesId, level: data.progression.newPlayer.starterLevel, ownerId: p.id, origin: "starter" }, rng);
    store.saveCreature(creature);
    p.party.push(creature.id);
    p.starterChosen = true;
    this.codex.markCaught(p, speciesId);
    store.savePlayer(p);
    return this.playerView(p);
  }

  private playerView(p: PlayerRecord): PlayerView {
    const { data } = this.ctx;
    return {
      id: p.id,
      starterChosen: p.starterChosen,
      starters: data.progression.newPlayer.starters.map((id) => {
        const s = data.species.get(id)!;
        return { speciesId: s.id, name: s.name, elements: s.elements, description: s.description };
      }),
      items: { ...p.items },
      inBattle: !!p.activeBattleId || !!this.pvp.activeMatchOf(p.id),
      shards: p.shards ?? 0,
      glory: p.glory ?? 0,
      titles: p.titles ?? [],
    };
  }
}

function parseAction(raw: unknown): PlayerBattleAction {
  const o = v.obj(raw);
  const kind = v.oneOf(o, "kind", ["ability", "switch", "item", "capture", "flee"] as const);
  switch (kind) {
    case "ability":
      return { kind, abilityId: v.str(o, "abilityId") };
    case "switch":
      return { kind, index: v.int(o, "index", 0, 5) };
    case "item":
      return { kind, itemId: v.str(o, "itemId") };
    case "capture":
      return { kind, sealId: v.str(o, "sealId") };
    case "flee":
      return { kind };
  }
}

function parsePvpAction(raw: unknown): PvpPlayerAction {
  const o = v.obj(raw);
  const kind = v.oneOf(o, "kind", ["ability", "switch"] as const);
  return kind === "ability" ? { kind, abilityId: v.str(o, "abilityId") } : { kind, index: v.int(o, "index", 0, 5) };
}
