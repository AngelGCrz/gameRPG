import type { BattleSide, CreatureInstance, StatBlock } from "@aetherbound/game-core";

/** Movimiento del libro mayor (en producción: tabla ledger_entries). */
export interface LedgerEntry {
  readonly id: string;
  readonly playerId: string;
  readonly at: string;
  readonly reason: string;
  readonly changes: readonly ({ readonly kind: "item"; readonly itemId: string; readonly delta: number } | { readonly kind: "currency"; readonly currency: string; readonly delta: number })[];
}

export interface PlayerRecord {
  readonly id: string;
  readonly createdAt: string;
  starterChosen: boolean;
  /** Ids de criaturas en el equipo activo, en orden (máx. partySize). */
  party: string[];
  /** Ids en el almacén, en orden de llegada. */
  storage: string[];
  items: Record<string, number>;
  codex: { seen: Record<string, string>; caught: Record<string, string> };
  /** Intentos fallidos de captura por especie (bonificación del GDD). */
  failedCaptures: Record<string, number>;
  activeBattleId: string | null;
  /** Moneda blanda (Esquirlas) y fichas PvP (Sellos de Gloria). Opcionales por compatibilidad con partidas guardadas. */
  shards?: number;
  glory?: number;
  titles?: string[];
}

/** Criatura salvaje generada por el servidor para un jugador (apariciones personales). */
export interface WildRecord {
  readonly id: string;
  readonly ownerId: string;
  readonly region: string;
  readonly table: string;
  readonly speciesId: string;
  readonly level: number;
  readonly potential: StatBlock;
  readonly natureId: string;
  readonly variant: CreatureInstance["variant"];
  readonly expiresAt: number;
  state: "free" | "battle";
}

export interface CaptureChallenge {
  readonly attemptId: string;
  readonly sealId: string;
  readonly pulsesMs: readonly number[];
}

export interface BattleRecord {
  readonly id: string;
  readonly playerId: string;
  readonly wildId: string;
  readonly region: string;
  sides: [BattleSide, BattleSide];
  rngState: number;
  turn: number;
  status: "active" | "awaitingSwitch" | "over";
  outcome: "won" | "lost" | "fled" | "captured" | null;
  fleeAttempts: number;
  challenge: CaptureChallenge | null;
  /** La pasiva del salvaje se muestra solo cuando se ha activado alguna vez. */
  wildPassiveRevealed?: boolean;
}

/**
 * Persistencia del servidor. Hoy en memoria; mañana PostgreSQL (players,
 * creatures, battles) + Redis (wilds, battles en curso) con la misma interfaz.
 */
export interface Store {
  getPlayer(id: string): PlayerRecord | undefined;
  savePlayer(p: PlayerRecord): void;
  /** Todos los jugadores (clasificaciones y cierre de temporada; en producción, consultas paginadas). */
  allPlayers(): PlayerRecord[];
  getCreature(id: string): CreatureInstance | undefined;
  saveCreature(c: CreatureInstance): void;
  creaturesOf(ownerId: string): CreatureInstance[];
  getWild(id: string): WildRecord | undefined;
  saveWild(w: WildRecord): void;
  deleteWild(id: string): void;
  wildsOf(ownerId: string): WildRecord[];
  /** Añade un movimiento al libro mayor y conserva como mucho `retention` por jugador (en producción, sin recorte: particionado mensual). */
  appendLedger(entry: LedgerEntry, retention: number): void;
  /** Movimientos más recientes primero. */
  ledgerOf(playerId: string, limit: number): LedgerEntry[];
  getBattle(id: string): BattleRecord | undefined;
  saveBattle(b: BattleRecord): void;
  deleteBattle(id: string): void;
}

export interface StoreSnapshot {
  readonly version: 1;
  readonly players: PlayerRecord[];
  readonly creatures: CreatureInstance[];
  /** Opcional: las partidas guardadas antes del libro mayor no lo tienen. */
  readonly ledger?: LedgerEntry[];
}

export class InMemoryStore implements Store {
  private readonly players = new Map<string, PlayerRecord>();
  private readonly creatures = new Map<string, CreatureInstance>();
  private readonly wilds = new Map<string, WildRecord>();
  private readonly battles = new Map<string, BattleRecord>();
  private readonly ledger = new Map<string, LedgerEntry[]>();

  getPlayer = (id: string) => this.players.get(id);
  savePlayer = (p: PlayerRecord) => void this.players.set(p.id, p);
  allPlayers = () => [...this.players.values()];
  getCreature = (id: string) => this.creatures.get(id);
  saveCreature = (c: CreatureInstance) => void this.creatures.set(c.id, c);
  creaturesOf = (ownerId: string) => [...this.creatures.values()].filter((c) => c.ownerId === ownerId);
  getWild = (id: string) => this.wilds.get(id);
  saveWild = (w: WildRecord) => void this.wilds.set(w.id, w);
  deleteWild = (id: string) => void this.wilds.delete(id);
  wildsOf = (ownerId: string) => [...this.wilds.values()].filter((w) => w.ownerId === ownerId);
  appendLedger = (entry: LedgerEntry, retention: number) => {
    const list = this.ledger.get(entry.playerId) ?? [];
    list.push(entry);
    if (list.length > retention) list.splice(0, list.length - retention);
    this.ledger.set(entry.playerId, list);
  };
  ledgerOf = (playerId: string, limit: number) => [...(this.ledger.get(playerId) ?? [])].reverse().slice(0, limit);
  getBattle = (id: string) => this.battles.get(id);
  saveBattle = (b: BattleRecord) => void this.battles.set(b.id, b);
  deleteBattle = (id: string) => void this.battles.delete(id);

  /** Datos duraderos (jugadores y criaturas). Salvajes y combates son efímeros. */
  snapshot(): StoreSnapshot {
    return structuredClone({ version: 1, players: [...this.players.values()], creatures: [...this.creatures.values()], ledger: [...this.ledger.values()].flat() });
  }

  static fromSnapshot(snapshot: StoreSnapshot): InMemoryStore {
    const store = new InMemoryStore();
    for (const p of snapshot.players) store.savePlayer({ ...p, activeBattleId: null });
    for (const c of snapshot.creatures) store.saveCreature(c);
    for (const e of snapshot.ledger ?? []) store.appendLedger(e, Number.MAX_SAFE_INTEGER);
    return store;
  }
}
