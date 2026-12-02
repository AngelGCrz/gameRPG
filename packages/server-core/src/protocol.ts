import type { TimeOfDay, Weather } from "@aetherbound/game-core";
import type { ErrorCode } from "./errors.js";
import type { BattleUpdate, PlayerBattleAction } from "./services/BattleService.js";
import type { CodexView } from "./services/CodexService.js";
import type { CollectionView } from "./services/CollectionService.js";
import type { WildDescriptor } from "./services/EncounterService.js";
import type { EnvironmentView } from "./services/EnvironmentService.js";
import type { InventoryView } from "./services/InventoryService.js";
import type { QuestLogView, QuestView } from "./services/QuestService.js";
import type { LedgerEntry } from "./store/Store.js";
import type { PvpMatchView, PvpPlayerAction } from "./pvp/PvpService.js";
import type { LeaderboardEntry, RatingView } from "./pvp/RankingService.js";
import type { Tournament } from "./pvp/TournamentService.js";

export interface PlayerView {
  readonly id: string;
  readonly starterChosen: boolean;
  readonly starters: readonly { readonly speciesId: string; readonly name: string; readonly elements: readonly string[]; readonly description: string }[];
  readonly items: Readonly<Record<string, number>>;
  readonly inBattle: boolean;
  readonly shards: number;
  readonly glory: number;
  readonly titles: readonly string[];
}

export interface PvpFormatView {
  readonly id: string;
  readonly name: string;
  readonly ranked: boolean;
  readonly level: number | null;
  readonly teamSize: number;
  readonly picks: number;
}

export interface SeasonView {
  readonly id: string;
  readonly name: string;
  readonly start: string;
  readonly end: string;
}

/**
 * Contrato cliente → servidor. Cada entrada: [payload, respuesta].
 * En línea viajará por WebSocket con el sobre { t, id, d } del documento de arquitectura.
 */
export interface Requests {
  "player.get": [Record<string, never>, PlayerView];
  "player.chooseStarter": [{ speciesId: string }, PlayerView];
  "env.get": [{ region: string }, EnvironmentView];
  "encounter.spawn": [{ region: string; table: string }, WildDescriptor | null];
  "encounter.release": [{ wildId: string }, { ok: true }];
  "battle.startWild": [{ wildId: string }, BattleUpdate];
  "battle.action": [{ battleId: string; action: PlayerBattleAction }, BattleUpdate];
  "battle.captureSync": [{ battleId: string; attemptId: string; pressesMs: number[] }, BattleUpdate];
  "collection.get": [{ region: string }, CollectionView];
  "collection.moveToParty": [{ creatureId: string }, { ok: true }];
  "collection.moveToStorage": [{ creatureId: string }, { ok: true }];
  "collection.swap": [{ partyCreatureId: string; storageCreatureId: string }, { ok: true }];
  "collection.reorderParty": [{ order: string[] }, { ok: true }];
  "collection.setFavorite": [{ creatureId: string; favorite: boolean }, { ok: true }];
  "collection.rename": [{ creatureId: string; nickname: string | null }, { ok: true }];
  "collection.healParty": [Record<string, never>, { ok: true }];
  "creature.setAbilities": [{ creatureId: string; abilities: string[] }, { ok: true }];
  "creature.evolve": [{ creatureId: string; to: string; region: string }, { from: string; to: string; learned: string[] }];
  "creature.choosePath": [{ creatureId: string; pathId: string }, { ok: true }];
  "codex.get": [Record<string, never>, CodexView];
  "quest.log": [Record<string, never>, QuestLogView];
  "quest.accept": [{ questId: string }, QuestView];
  "quest.claim": [{ questId: string }, { quest: QuestView; rewards: QuestView["rewards"] }];
  "quest.talk": [{ npc: string }, { offers: QuestView[] }];
  "quest.visit": [{ region: string }, { ok: true }];
  "inventory.get": [Record<string, never>, InventoryView];
  "inventory.use": [{ itemId: string; creatureId: string }, { healed: number; hp: number; maxHp: number }];
  "inventory.ledger": [{ limit?: number }, LedgerEntry[]];
  "debug.setEnvironment": [{ timeOfDay?: TimeOfDay; weather?: Weather }, { ok: true }];
  "pvp.formats": [Record<string, never>, PvpFormatView[]];
  "pvp.season": [Record<string, never>, SeasonView];
  "pvp.queue": [{ format: string; team: string[] }, { queued: true; position: number; matchId: string | null }];
  "pvp.leaveQueue": [Record<string, never>, { ok: true }];
  "pvp.challenge": [{ targetPlayerId: string; format: string; team: string[] }, { challengeId: string }];
  "pvp.challenges": [Record<string, never>, { challengeId: string; from: string; format: string }[]];
  "pvp.accept": [{ challengeId: string; team: string[] }, PvpMatchView];
  "pvp.decline": [{ challengeId: string }, { ok: true }];
  "pvp.current": [Record<string, never>, PvpMatchView | null];
  "pvp.match": [{ matchId: string }, PvpMatchView];
  "pvp.pick": [{ matchId: string; picks: number[] }, PvpMatchView];
  "pvp.action": [{ matchId: string; action: PvpPlayerAction }, PvpMatchView];
  "pvp.forfeit": [{ matchId: string }, PvpMatchView];
  "pvp.rating": [{ format: string }, RatingView];
  "pvp.leaderboard": [{ format: string; limit?: number }, LeaderboardEntry[]];
  "tournament.create": [{ name: string; format: string; maxPlayers: number }, Tournament];
  "tournament.join": [{ tournamentId: string; team: string[] }, { ok: true }];
  "tournament.start": [{ tournamentId: string }, Tournament];
  "tournament.get": [{ tournamentId: string }, Tournament];
}

export type RequestType = keyof Requests;
export type RequestPayload<K extends RequestType> = Requests[K][0];
export type ResponseData<K extends RequestType> = Requests[K][1];

export type Response<K extends RequestType> =
  | { readonly ok: true; readonly data: ResponseData<K> }
  | { readonly ok: false; readonly error: { readonly code: ErrorCode; readonly message: string } };
