import { seasonReset, updateGlicko, type SideIndex } from "@aetherbound/game-core";
import type { League } from "@aetherbound/game-data";
import { requirePlayer, type ServerContext } from "../context.js";
import { GameError } from "../errors.js";
import type { InventoryService } from "../services/InventoryService.js";
import type { PlayerRecord } from "../store/Store.js";
import type { PvpMatch } from "./PvpService.js";

export interface RatingRecord {
  rating: number;
  rd: number;
  volatility: number;
  wins: number;
  losses: number;
}

export interface RatingView extends RatingRecord {
  readonly season: string;
  readonly format: string;
  readonly league: { readonly id: string; readonly name: string };
  readonly rank: number | null;
}

export interface LeaderboardEntry {
  readonly rank: number;
  readonly playerId: string;
  readonly rating: number;
  readonly wins: number;
  readonly losses: number;
  readonly league: { readonly id: string; readonly name: string };
}

type PvpPlayer = PlayerRecord & { pvp?: Record<string, RatingRecord>; closedSeasons?: string[] };

/**
 * Clasificación por temporada y formato: Glicko-2, ligas por calificación y
 * liga superior (Resonante) para los N mejores. Al cerrar una temporada se
 * reparten recompensas y la siguiente parte de un reinicio suave.
 */
export class RankingService {
  private readonly closed = new Set<string>();

  constructor(
    private readonly ctx: ServerContext,
    private readonly inventory: InventoryService,
  ) {}

  currentSeason(now = this.ctx.now()) {
    const s = this.ctx.data.pvp.seasons.find((x) => Date.parse(x.start) <= now && now < Date.parse(x.end));
    if (!s) throw new GameError("INVALID_STATE", "no hay temporada PvP activa");
    return s;
  }

  /** Calificación del jugador; si no existe en esta temporada, se crea desde la anterior con reinicio suave. */
  ratingOf(playerId: string, format: string, seasonId = this.currentSeason().id): RatingRecord {
    const p = requirePlayer(this.ctx, playerId) as PvpPlayer;
    p.pvp ??= {};
    const key = `${seasonId}:${format}`;
    if (!p.pvp[key]) {
      const g = this.ctx.data.pvp.glicko;
      const seasons = this.ctx.data.pvp.seasons;
      const prevSeason = seasons[seasons.findIndex((s) => s.id === seasonId) - 1];
      const prev = prevSeason ? p.pvp[`${prevSeason.id}:${format}`] : undefined;
      const base = prev
        ? seasonReset(prev, g.initialRating, this.ctx.data.pvp.seasonReset.keepFraction, this.ctx.data.pvp.seasonReset.minRd)
        : { rating: g.initialRating, rd: g.initialRd, volatility: g.initialVolatility };
      p.pvp[key] = { ...base, wins: 0, losses: 0 };
      this.ctx.store.savePlayer(p);
    }
    return p.pvp[key]!;
  }

  /** Aplica el resultado de una partida clasificatoria a ambos jugadores. */
  record(match: PvpMatch): { before: [number, number]; after: [number, number] } {
    const g = this.ctx.data.pvp.glicko;
    const [a, b] = [this.ratingOf(match.players[0], match.format), this.ratingOf(match.players[1], match.format)];
    const before: [number, number] = [a.rating, b.rating];
    const score = (s: SideIndex) => (match.winner === s ? 1 : 0);
    const na = updateGlicko(a, [{ opponent: b, score: score(0) }], g.tau);
    const nb = updateGlicko(b, [{ opponent: a, score: score(1) }], g.tau);
    Object.assign(a, na, match.winner === 0 ? { wins: a.wins + 1 } : { losses: a.losses + 1 });
    Object.assign(b, nb, match.winner === 1 ? { wins: b.wins + 1 } : { losses: b.losses + 1 });
    for (const id of match.players) this.ctx.store.savePlayer(requirePlayer(this.ctx, id));
    return { before, after: [a.rating, b.rating] };
  }

  leagueFor(rating: number, rank: number | null): League {
    const { leagues, topLeague } = this.ctx.data.pvp;
    if (rank !== null && rank <= topLeague.size && rating >= topLeague.minRating) return topLeague;
    return [...leagues].reverse().find((l) => rating >= l.minRating) ?? leagues[0]!;
  }

  leaderboard(format: string, players: readonly PlayerRecord[], limit = 100, seasonId = this.currentSeason().id): LeaderboardEntry[] {
    const rows = players
      .map((p) => ({ p, r: (p as PvpPlayer).pvp?.[`${seasonId}:${format}`] }))
      .filter((x): x is { p: PlayerRecord; r: RatingRecord } => !!x.r && x.r.wins + x.r.losses > 0)
      .sort((x, y) => y.r.rating - x.r.rating || x.p.id.localeCompare(y.p.id));
    return rows.slice(0, limit).map((x, i) => {
      const league = this.leagueFor(x.r.rating, i + 1);
      return { rank: i + 1, playerId: x.p.id, rating: Math.round(x.r.rating), wins: x.r.wins, losses: x.r.losses, league: { id: league.id, name: league.name } };
    });
  }

  view(playerId: string, format: string, players: readonly PlayerRecord[]): RatingView {
    const season = this.currentSeason().id;
    const r = this.ratingOf(playerId, format, season);
    const rank = this.leaderboard(format, players, Number.MAX_SAFE_INTEGER, season).find((e) => e.playerId === playerId)?.rank ?? null;
    const league = this.leagueFor(r.rating, rank);
    return { ...r, season, format, league: { id: league.id, name: league.name }, rank };
  }

  /**
   * Cierra temporadas terminadas: cada jugador recibe la recompensa de su mejor
   * liga en formatos clasificatorios. Idempotente por jugador y temporada.
   */
  closeEndedSeasons(players: readonly PlayerRecord[], now = this.ctx.now()): string[] {
    const closedNow: string[] = [];
    const ranked = Object.entries(this.ctx.data.pvp.formats).filter(([, f]) => f.ranked).map(([id]) => id);
    for (const season of this.ctx.data.pvp.seasons) {
      if (Date.parse(season.end) > now || this.closed.has(season.id)) continue;
      this.closed.add(season.id);
      closedNow.push(season.id);
      const order = this.ctx.data.pvp.leagues.map((l) => l.id).concat(this.ctx.data.pvp.topLeague.id);
      for (const p of players as PvpPlayer[]) {
        if (p.closedSeasons?.includes(season.id)) continue;
        let best: string | null = null;
        for (const format of ranked) {
          const board = this.leaderboard(format, players, Number.MAX_SAFE_INTEGER, season.id);
          const entry = board.find((e) => e.playerId === p.id);
          if (entry && (best === null || order.indexOf(entry.league.id) > order.indexOf(best))) best = entry.league.id;
        }
        p.closedSeasons = [...(p.closedSeasons ?? []), season.id];
        if (best) {
          const reward = this.ctx.data.pvp.seasonRewards[best]!;
          if (reward.glory > 0) this.inventory.apply(p, [{ kind: "currency", currency: "glory", delta: reward.glory }], "season_reward");
          if (reward.title) p.titles = [...new Set([...(p.titles ?? []), `${reward.title} (${season.name})`])];
        }
        this.ctx.store.savePlayer(p);
      }
    }
    return closedNow;
  }
}
