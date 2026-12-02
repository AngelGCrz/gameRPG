import { swissPairings, swissRounds } from "@aetherbound/game-core";
import { requirePlayer, type ServerContext } from "../context.js";
import { GameError, assert } from "../errors.js";
import type { PvpMatch, PvpService } from "./PvpService.js";
import type { InventoryService } from "../services/InventoryService.js";
import type { RankingService } from "./RankingService.js";

interface Entrant {
  readonly playerId: string;
  readonly team: readonly string[];
  points: number;
  opponents: string[];
  hadBye: boolean;
  wins: number;
  losses: number;
}

export interface Tournament {
  readonly id: string;
  readonly name: string;
  readonly format: string;
  readonly organizerId: string;
  readonly maxPlayers: number;
  status: "registration" | "running" | "finished";
  entrants: Entrant[];
  rounds: number;
  round: number;
  /** Partidas de la ronda actual (ids) y su resultado. */
  currentMatches: string[];
  standings: { playerId: string; points: number; wins: number; losses: number; place: number }[];
}

/**
 * Torneos de sistema suizo (⌈log2 N⌉ rondas). Cada emparejamiento es una
 * partida PvP del servidor; el torneo avanza solo cuando terminan todas.
 */
export class TournamentService {
  private readonly tournaments = new Map<string, Tournament>();

  constructor(
    private readonly ctx: ServerContext,
    private readonly pvp: PvpService,
    private readonly ranking: RankingService,
    private readonly inventory: InventoryService,
  ) {
    pvp.onFinished((m) => this.onMatchFinished(m));
  }

  create(organizerId: string, name: string, format: string, maxPlayers: number): Tournament {
    requirePlayer(this.ctx, organizerId);
    this.pvp.format(format);
    assert(maxPlayers >= 2 && maxPlayers <= 256, "BAD_REQUEST", "el torneo admite de 2 a 256 jugadores");
    const t: Tournament = { id: this.ctx.ids("tour"), name, format, organizerId, maxPlayers, status: "registration", entrants: [], rounds: 0, round: 0, currentMatches: [], standings: [] };
    this.tournaments.set(t.id, t);
    return t;
  }

  join(playerId: string, tournamentId: string, team: readonly string[]): void {
    const t = this.get(tournamentId);
    assert(t.status === "registration", "INVALID_STATE", "las inscripciones están cerradas");
    assert(t.entrants.length < t.maxPlayers, "INVALID_STATE", "el torneo está completo");
    assert(!t.entrants.some((e) => e.playerId === playerId), "INVALID_STATE", "ya estás inscrito");
    this.pvp.validateTeam(playerId, t.format, team);
    t.entrants.push({ playerId, team: [...team], points: 0, opponents: [], hadBye: false, wins: 0, losses: 0 });
  }

  start(playerId: string, tournamentId: string): Tournament {
    const t = this.get(tournamentId);
    assert(t.organizerId === playerId, "FORBIDDEN", "solo quien organiza puede empezar el torneo");
    assert(t.status === "registration" && t.entrants.length >= 2, "INVALID_STATE", "se necesitan al menos 2 jugadores");
    t.status = "running";
    t.rounds = swissRounds(t.entrants.length);
    this.nextRound(t);
    return t;
  }

  get(id: string): Tournament {
    const t = this.tournaments.get(id);
    if (!t) throw new GameError("NOT_FOUND", "torneo no encontrado");
    return t;
  }

  private nextRound(t: Tournament): void {
    t.round++;
    const cfg = this.ctx.data.pvp.tournament;
    const rating = (id: string) => (this.pvp.format(t.format).ranked ? this.ranking.ratingOf(id, t.format).rating : 0);
    const round = swissPairings(t.entrants.map((e) => ({ id: e.playerId, points: e.points, rating: rating(e.playerId), opponents: e.opponents, hadBye: e.hadBye })));
    t.currentMatches = [];
    if (round.bye) {
      const e = this.entrant(t, round.bye);
      e.points += cfg.byePoints;
      e.hadBye = true;
      e.wins++;
    }
    for (const [a, b] of round.pairs) {
      const ea = this.entrant(t, a);
      const eb = this.entrant(t, b);
      ea.opponents.push(b);
      eb.opponents.push(a);
      t.currentMatches.push(this.pvp.createMatch(t.format, [a, b], [ea.team, eb.team], t.id).id);
    }
    this.updateStandings(t);
  }

  private onMatchFinished(m: PvpMatch): void {
    if (!m.tournamentId) return;
    const t = this.tournaments.get(m.tournamentId);
    if (!t || !t.currentMatches.includes(m.id)) return;
    const cfg = this.ctx.data.pvp.tournament;
    const winner = this.entrant(t, m.players[m.winner!]);
    const loser = this.entrant(t, m.players[1 - m.winner!]!);
    winner.points += cfg.winPoints;
    winner.wins++;
    loser.points += cfg.lossPoints;
    loser.losses++;
    this.updateStandings(t);
    const allDone = t.currentMatches.every((id) => this.pvp.get(id).phase === "over");
    if (!allDone) return;
    if (t.round < t.rounds) this.nextRound(t);
    else this.finish(t);
  }

  private finish(t: Tournament): void {
    t.status = "finished";
    t.currentMatches = [];
    this.updateStandings(t);
    for (const reward of this.ctx.data.pvp.tournament.rewards) {
      const row = t.standings.find((s) => s.place === reward.place);
      if (!row) continue;
      this.inventory.apply(requirePlayer(this.ctx, row.playerId), [{ kind: "currency", currency: "glory", delta: reward.glory }], "tournament_reward");
    }
  }

  /** Clasificación: puntos, luego desempate Buchholz (suma de puntos de los rivales). */
  private updateStandings(t: Tournament): void {
    const points = new Map(t.entrants.map((e) => [e.playerId, e.points]));
    const buchholz = (e: Entrant) => e.opponents.reduce((s, o) => s + (points.get(o) ?? 0), 0);
    t.standings = [...t.entrants]
      .sort((a, b) => b.points - a.points || buchholz(b) - buchholz(a) || a.playerId.localeCompare(b.playerId))
      .map((e, i) => ({ playerId: e.playerId, points: e.points, wins: e.wins, losses: e.losses, place: i + 1 }));
  }

  private entrant(t: Tournament, playerId: string): Entrant {
    const e = t.entrants.find((x) => x.playerId === playerId);
    if (!e) throw new GameError("NOT_FOUND", "participante no encontrado");
    return e;
  }
}
