import { requirePlayer, type ServerContext } from "../context.js";
import { assert } from "../errors.js";
import type { PvpMatch, PvpService } from "./PvpService.js";
import type { RankingService } from "./RankingService.js";

interface QueueEntry {
  readonly playerId: string;
  readonly format: string;
  readonly team: readonly string[];
  readonly rating: number;
  readonly joinedAt: number;
}

/**
 * Cola de emparejamiento por formato. Empareja calificaciones cercanas; la
 * ventana aceptable crece con la espera (data/pvp.json → matchmaking).
 */
export class MatchmakingService {
  private readonly queue: QueueEntry[] = [];

  constructor(
    private readonly ctx: ServerContext,
    private readonly pvp: PvpService,
    private readonly ranking: RankingService,
  ) {}

  enqueue(playerId: string, format: string, team: readonly string[]): { queued: true; position: number } {
    requirePlayer(this.ctx, playerId);
    this.pvp.validateTeam(playerId, format, team);
    assert(!this.queue.some((e) => e.playerId === playerId), "INVALID_STATE", "ya estás en una cola");
    assert(!this.pvp.activeMatchOf(playerId), "IN_BATTLE", "ya estás en una partida");
    assert(!requirePlayer(this.ctx, playerId).activeBattleId, "IN_BATTLE", "termina primero tu combate");
    const f = this.pvp.format(format);
    const rating = f.ranked ? this.ranking.ratingOf(playerId, format).rating : this.ctx.data.pvp.glicko.initialRating;
    this.queue.push({ playerId, format, team: [...team], rating, joinedAt: this.ctx.now() });
    return { queued: true, position: this.queue.filter((e) => e.format === format).length };
  }

  leave(playerId: string): void {
    const i = this.queue.findIndex((e) => e.playerId === playerId);
    if (i >= 0) this.queue.splice(i, 1);
  }

  isQueued(playerId: string): boolean {
    return this.queue.some((e) => e.playerId === playerId);
  }

  /** Ventana de calificación aceptable tras esperar `waitedMs`. */
  window(waitedMs: number): number {
    const m = this.ctx.data.pvp.matchmaking;
    return Math.min(m.maxWindow, m.baseWindow + (m.windowGrowthPerSecond * waitedMs) / 1000);
  }

  /** Intenta formar partidas. Devuelve las creadas. */
  tryMatch(now = this.ctx.now()): PvpMatch[] {
    const created: PvpMatch[] = [];
    const formats = [...new Set(this.queue.map((e) => e.format))];
    for (const format of formats) {
      const entries = this.queue.filter((e) => e.format === format).sort((a, b) => a.rating - b.rating);
      for (let i = 0; i + 1 < entries.length; i++) {
        const a = entries[i]!;
        const b = entries[i + 1]!;
        const allowed = Math.max(this.window(now - a.joinedAt), this.window(now - b.joinedAt));
        if (Math.abs(a.rating - b.rating) > allowed) continue;
        this.leave(a.playerId);
        this.leave(b.playerId);
        created.push(this.pvp.createMatch(format, [a.playerId, b.playerId], [a.team, b.team]));
        i++;
      }
    }
    return created;
  }
}
