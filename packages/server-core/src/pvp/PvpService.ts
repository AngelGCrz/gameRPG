import {
  Rng,
  activeOf,
  battleStart,
  forcedSwitch,
  isDefeated,
  needsSwitch,
  resolveTurn,
  type BattleAction,
  type BattleData,
  type BattleEvent,
  type BattleSide,
  type SideIndex,
} from "@aetherbound/game-core";
import type { PvpFormat } from "@aetherbound/game-data";
import { battleDataOf, toBattle } from "../combat.js";
import { requirePlayer, type ServerContext } from "../context.js";
import { GameError, assert } from "../errors.js";
import { abilityView, passiveView, type BattleCreatureView, type StagesView } from "../views.js";

export type PvpPhase = "preview" | "battle" | "over";
export type EndReason = "defeat" | "forfeit" | "timeout";

export interface PvpMatch {
  readonly id: string;
  readonly format: string;
  readonly ranked: boolean;
  readonly players: readonly [string, string];
  readonly tournamentId: string | null;
  /** Equipos completos registrados (ids de ejemplar) para la vista previa. */
  readonly teams: readonly [readonly string[], readonly string[]];
  phase: PvpPhase;
  picks: [number[] | null, number[] | null];
  sides: [BattleSide, BattleSide] | null;
  rngState: number;
  turn: number;
  pending: [BattleAction | null, BattleAction | null];
  /** Inicio del turno o de la vista previa actual (ms del reloj del servidor). */
  phaseStartedAt: number;
  /** Reserva de tiempo restante por jugador (ms), estilo reloj de ajedrez. */
  reserveMs: [number, number];
  lastEvents: BattleEvent[];
  log: BattleEvent[];
  /** Criaturas del rival ya vistas en combate (índices dentro de la selección). */
  revealed: [Set<number>, Set<number>];
  winner: SideIndex | null;
  endReason: EndReason | null;
}

export interface PvpMatchView {
  readonly id: string;
  readonly format: string;
  readonly formatName: string;
  readonly ranked: boolean;
  readonly phase: PvpPhase;
  readonly turn: number;
  readonly opponentId: string;
  readonly picksRequired: number;
  readonly preview: { readonly mine: readonly PreviewCreature[]; readonly theirs: readonly PreviewCreature[] } | null;
  readonly myTeam: readonly BattleCreatureView[];
  readonly myActive: number;
  readonly opponent: readonly OpponentCreatureView[];
  readonly opponentActive: number | null;
  readonly waitingFor: "you" | "opponent" | "both" | null;
  readonly mustSwitch: boolean;
  readonly turnEndsAt: number;
  readonly reserveMs: { readonly mine: number; readonly theirs: number };
  /** Eventos del último turno desde tu perspectiva (side 0 = tú); la vida rival viaja como fracción. */
  readonly lastEvents: readonly BattleEvent[];
  readonly result: { readonly winner: "you" | "opponent"; readonly reason: EndReason } | null;
}

export interface PreviewCreature {
  readonly index: number;
  readonly speciesId: string;
  readonly name: string;
  readonly level: number;
  readonly elements: readonly string[];
}

export interface OpponentCreatureView {
  readonly speciesId: string;
  readonly name: string;
  readonly level: number;
  readonly elements: readonly string[];
  readonly hpRatio: number;
  readonly status: string | null;
  readonly stages: StagesView;
}

export type PvpPlayerAction = { kind: "ability"; abilityId: string } | { kind: "switch"; index: number };

/** Notificación al terminar una partida (clasificación, recompensas, torneos). */
export type MatchFinishedListener = (match: PvpMatch) => void;

/**
 * Partidas PvP. El servidor es la única autoridad: valida equipos y acciones,
 * resuelve los turnos simultáneos con su propio RNG y decide el ganador.
 */
export class PvpService {
  private readonly matches = new Map<string, PvpMatch>();
  private readonly listeners: MatchFinishedListener[] = [];
  private readonly battleData: BattleData;

  constructor(private readonly ctx: ServerContext) {
    this.battleData = battleDataOf(ctx.data);
  }

  onFinished(listener: MatchFinishedListener): void {
    this.listeners.push(listener);
  }

  format(id: string): PvpFormat {
    const f = this.ctx.data.pvp.formats[id];
    if (!f) throw new GameError("NOT_FOUND", `formato PvP desconocido "${id}"`);
    return f;
  }

  /** Valida que un equipo sea legal para el formato (propiedad, tamaño, duplicados, vetos). */
  validateTeam(playerId: string, formatId: string, team: readonly string[]): void {
    const f = this.format(formatId);
    const p = requirePlayer(this.ctx, playerId);
    assert(team.length >= f.picks && team.length <= f.teamSize, "BAD_REQUEST", `el equipo debe tener entre ${f.picks} y ${f.teamSize} criaturas`);
    assert(new Set(team).size === team.length, "BAD_REQUEST", "criaturas repetidas en el equipo");
    for (const id of team) {
      const c = this.ctx.store.getCreature(id);
      if (!c || c.ownerId !== p.id) throw new GameError("NOT_FOUND", "criatura no encontrada en tu colección");
      const rarity = this.ctx.data.species.get(c.speciesId)!.rarity;
      assert(!f.bannedRarities.includes(rarity), "INVALID_ACTION", `${this.ctx.data.species.get(c.speciesId)!.name} no está permitida en este formato`);
    }
  }

  activeMatchOf(playerId: string): PvpMatch | undefined {
    return [...this.matches.values()].find((m) => m.phase !== "over" && m.players.includes(playerId));
  }

  createMatch(formatId: string, players: readonly [string, string], teams: readonly [readonly string[], readonly string[]], tournamentId: string | null = null): PvpMatch {
    assert(players[0] !== players[1], "INVALID_ACTION", "no puedes enfrentarte a ti mismo");
    for (const [i, pid] of players.entries()) {
      this.validateTeam(pid, formatId, teams[i]!);
      assert(!this.activeMatchOf(pid), "IN_BATTLE", "uno de los jugadores ya está en una partida");
      assert(!requirePlayer(this.ctx, pid).activeBattleId, "IN_BATTLE", "uno de los jugadores está en un combate salvaje");
    }
    const f = this.format(formatId);
    const reserve = this.ctx.data.pvp.turn.reserveSeconds * 1000;
    const match: PvpMatch = {
      id: this.ctx.ids("pvp"),
      format: formatId,
      ranked: f.ranked,
      players: [players[0], players[1]],
      tournamentId,
      teams: [[...teams[0]], [...teams[1]]],
      phase: "preview",
      picks: [null, null],
      sides: null,
      rngState: Math.floor(this.ctx.rng.next() * 2 ** 32),
      turn: 0,
      pending: [null, null],
      phaseStartedAt: this.ctx.now(),
      reserveMs: [reserve, reserve],
      lastEvents: [],
      log: [],
      revealed: [new Set(), new Set()],
      winner: null,
      endReason: null,
    };
    this.matches.set(match.id, match);
    if (f.picks === f.teamSize) {
      // Sin vista previa: se usan los equipos completos en su orden.
      match.picks = [teams[0].map((_, i) => i), teams[1].map((_, i) => i)];
      this.startBattle(match);
    }
    return match;
  }

  get(matchId: string): PvpMatch {
    const m = this.matches.get(matchId);
    if (!m) throw new GameError("NOT_FOUND", "partida no encontrada");
    return m;
  }

  pick(playerId: string, matchId: string, picks: readonly number[]): void {
    const m = this.get(matchId);
    const me = this.seat(m, playerId);
    assert(m.phase === "preview", "INVALID_STATE", "la fase de selección ha terminado");
    const f = this.format(m.format);
    assert(picks.length === f.picks && new Set(picks).size === picks.length, "BAD_REQUEST", `elige exactamente ${f.picks} criaturas distintas`);
    assert(picks.every((i) => Number.isInteger(i) && i >= 0 && i < m.teams[me].length), "BAD_REQUEST", "selección inválida");
    m.picks[me] = [...picks];
    if (m.picks[0] && m.picks[1]) this.startBattle(m);
  }

  act(playerId: string, matchId: string, action: PvpPlayerAction): void {
    const m = this.get(matchId);
    const me = this.seat(m, playerId);
    assert(m.phase === "battle" && m.sides, "INVALID_STATE", "la partida no está en combate");
    assert(!m.pending[me], "NOT_YOUR_TURN", "ya has elegido tu acción para este turno");
    const side = m.sides[me];
    const mustSwitch = needsSwitch(side);
    const anyoneMustSwitch = needsSwitch(m.sides[0]) || needsSwitch(m.sides[1]);
    assert(!anyoneMustSwitch || mustSwitch, "NOT_YOUR_TURN", "espera a que el rival elija su criatura");
    if (action.kind === "switch") {
      const target = side.creatures[action.index];
      assert(target && action.index !== side.active && target.hp > 0, "INVALID_ACTION", "cambio inválido");
    } else {
      assert(!mustSwitch, "INVALID_ACTION", "tu criatura se ha debilitado: elige otra");
      const active = activeOf(side);
      assert(active.abilities.includes(action.abilityId), "INVALID_ACTION", "esa habilidad no está equipada");
      assert(active.ether >= this.ctx.data.abilities.get(action.abilityId)!.etherCost, "NOT_ENOUGH_ETHER", "no tienes Éter suficiente");
    }
    this.chargeClock(m, me);
    if (m.phase !== "battle") return; // se quedó sin reserva
    m.pending[me] = action;
    this.tryResolve(m);
  }

  forfeit(playerId: string, matchId: string): void {
    const m = this.get(matchId);
    const me = this.seat(m, playerId);
    assert(m.phase !== "over", "INVALID_STATE", "la partida ya ha terminado");
    this.finish(m, (1 - me) as SideIndex, "forfeit");
  }

  /**
   * Avance del reloj (el gateway lo llama cada segundo): selección automática al
   * agotarse la vista previa y derrota por tiempo al agotarse la reserva.
   */
  tick(now: number): void {
    const { previewSeconds, seconds } = this.ctx.data.pvp.turn;
    for (const m of this.matches.values()) {
      if (m.phase === "preview" && now - m.phaseStartedAt >= previewSeconds * 1000) {
        const f = this.format(m.format);
        for (const s of [0, 1] as const) m.picks[s] ??= m.teams[s].slice(0, f.picks).map((_, i) => i);
        this.startBattle(m);
      } else if (m.phase === "battle") {
        for (const s of this.waitingSeats(m)) {
          const over = now - m.phaseStartedAt - seconds * 1000;
          if (over > m.reserveMs[s]) {
            m.reserveMs[s] = 0;
            this.finish(m, (1 - s) as SideIndex, "timeout");
            break;
          }
        }
      }
    }
  }

  view(playerId: string, matchId: string): PvpMatchView {
    const m = this.get(matchId);
    const me = this.seat(m, playerId);
    const them = (1 - me) as SideIndex;
    const { data, store } = this.ctx;
    const f = this.format(m.format);
    const preview = (seat: SideIndex): PreviewCreature[] =>
      m.teams[seat].map((id, index) => {
        const c = store.getCreature(id)!;
        const s = data.species.get(c.speciesId)!;
        return { index, speciesId: s.id, name: c.nickname ?? s.name, level: f.level ?? c.level, elements: s.elements };
      });
    const waiting = this.waitingSeats(m);
    const stages = (c: { stages: Partial<Record<string, { value: number } | undefined>> }): StagesView =>
      Object.fromEntries(Object.entries(c.stages).filter(([, v]) => v && v.value !== 0).map(([k, v]) => [k, v!.value]));
    return {
      id: m.id,
      format: m.format,
      formatName: f.name,
      ranked: m.ranked,
      phase: m.phase,
      turn: m.turn,
      opponentId: m.players[them],
      picksRequired: f.picks,
      preview: m.phase === "preview" ? { mine: preview(me), theirs: preview(them) } : null,
      myTeam: m.sides
        ? m.sides[me].creatures.map((c) => ({
            uid: c.uid, speciesId: c.speciesId, name: c.name, level: c.level, elements: c.elements, hp: c.hp, maxHp: c.stats.hp, ether: c.ether,
            status: c.status?.kind ?? null, abilities: c.abilities.map((id) => abilityView(data, id)), variant: store.getCreature(c.uid)?.variant ?? "normal",
            stages: stages(c), passive: passiveView(data, c.passive),
          }))
        : [],
      myActive: m.sides?.[me].active ?? 0,
      opponent: m.sides
        ? m.sides[them].creatures
            .map((c, i) => ({ c, i }))
            .filter(({ i }) => m.revealed[me].has(i))
            .map(({ c }) => ({ speciesId: c.speciesId, name: c.name, level: c.level, elements: c.elements, hpRatio: c.hp / c.stats.hp, status: c.status?.kind ?? null, stages: stages(c) }))
        : [],
      opponentActive: m.sides ? [...m.revealed[me]].sort((a, b) => a - b).indexOf(m.sides[them].active) : null,
      waitingFor: m.phase === "over" ? null : waiting.length === 2 ? "both" : waiting[0] === me ? "you" : waiting.length ? "opponent" : null,
      mustSwitch: !!m.sides && needsSwitch(m.sides[me]),
      turnEndsAt: m.phaseStartedAt + (m.phase === "preview" ? this.ctx.data.pvp.turn.previewSeconds : this.ctx.data.pvp.turn.seconds) * 1000,
      reserveMs: { mine: m.reserveMs[me], theirs: m.reserveMs[them] },
      lastEvents: this.perspective(m, me, m.lastEvents),
      result: m.winner === null ? null : { winner: m.winner === me ? "you" : "opponent", reason: m.endReason! },
    };
  }

  // ---------------------------------------------------------------- internos

  private seat(m: PvpMatch, playerId: string): SideIndex {
    const i = m.players.indexOf(playerId);
    if (i < 0) throw new GameError("NOT_FOUND", "partida no encontrada");
    return i as SideIndex;
  }

  private startBattle(m: PvpMatch): void {
    const f = this.format(m.format);
    const norm = { level: f.level, maxPotential: f.maxPotential };
    const side = (s: SideIndex): BattleSide => ({
      creatures: m.picks[s]!.map((i) => toBattle(this.ctx.data, this.ctx.store.getCreature(m.teams[s][i]!)!, norm)),
      active: 0,
      resonance: null,
    });
    m.sides = [side(0), side(1)];
    m.phase = "battle";
    m.revealed = [new Set([0]), new Set([0])];
    m.lastEvents = battleStart(m.sides, this.battleData);
    m.log.push(...m.lastEvents);
    m.phaseStartedAt = this.ctx.now();
  }

  /** ¿Quién debe actuar ahora? (con cambios forzados solo actúa quien tiene la criatura debilitada). */
  private waitingSeats(m: PvpMatch): SideIndex[] {
    if (m.phase === "preview") return ([0, 1] as const).filter((s) => !m.picks[s]);
    if (m.phase !== "battle" || !m.sides) return [];
    const forced = ([0, 1] as const).filter((s) => needsSwitch(m.sides![s]));
    const relevant = forced.length ? forced : ([0, 1] as const);
    return relevant.filter((s) => !m.pending[s]);
  }

  private chargeClock(m: PvpMatch, seat: SideIndex): void {
    const over = this.ctx.now() - m.phaseStartedAt - this.ctx.data.pvp.turn.seconds * 1000;
    if (over <= 0) return;
    m.reserveMs[seat] -= over;
    if (m.reserveMs[seat] <= 0) {
      m.reserveMs[seat] = 0;
      this.finish(m, (1 - seat) as SideIndex, "timeout");
    }
  }

  private tryResolve(m: PvpMatch): void {
    if (this.waitingSeats(m).length > 0 || !m.sides) return;
    const rng = new Rng(m.rngState);
    const sides = m.sides;
    let events: BattleEvent[];
    const forced = ([0, 1] as const).filter((s) => needsSwitch(sides[s]));
    if (forced.length) {
      events = [];
      for (const s of forced) {
        const a = m.pending[s];
        if (a?.kind === "switch") events.push(...forcedSwitch(sides, s, a.index, this.battleData));
      }
    } else {
      m.turn++;
      events = resolveTurn(sides, [m.pending[0]!, m.pending[1]!], this.battleData, rng);
    }
    m.rngState = rng.state;
    m.pending = [null, null];
    for (const s of [0, 1] as const) m.revealed[(1 - s) as SideIndex].add(sides[s].active);
    m.lastEvents = events;
    m.log.push(...events);
    m.phaseStartedAt = this.ctx.now();
    const d0 = isDefeated(sides[0]);
    const d1 = isDefeated(sides[1]);
    if (d0 || d1) this.finish(m, d0 && d1 ? (activeOf(sides[0]).speciesId <= activeOf(sides[1]).speciesId ? 0 : 1) : d1 ? 0 : 1, "defeat");
    else if (m.turn >= this.ctx.data.combat.maxTurns) this.finish(m, this.hpShare(sides, 0) >= this.hpShare(sides, 1) ? 0 : 1, "defeat");
  }

  private hpShare(sides: [BattleSide, BattleSide], s: SideIndex): number {
    return sides[s].creatures.reduce((sum, c) => sum + c.hp / c.stats.hp, 0);
  }

  private finish(m: PvpMatch, winner: SideIndex, reason: EndReason): void {
    if (m.phase === "over") return;
    m.phase = "over";
    m.winner = winner;
    m.endReason = reason;
    for (const l of this.listeners) l(m);
  }

  /** Eventos vistos por `seat`: side 0 = él; la vida exacta del rival se oculta (fracción). */
  private perspective(m: PvpMatch, seat: SideIndex, events: readonly BattleEvent[]): BattleEvent[] {
    if (!m.sides) return [];
    const other = (1 - seat) as SideIndex;
    return events.map((e) => {
      const side = (e.side === seat ? 0 : 1) as SideIndex;
      if ((e.t === "damage" || e.t === "heal" || e.t === "statusDamage") && e.side === other) {
        const max = activeOf(m.sides![other]).stats.hp;
        return { ...e, side, amount: 0, hp: Math.round((e.hp / Math.max(1, max)) * 1000) / 1000 };
      }
      return { ...e, side } as BattleEvent;
    });
  }
}
