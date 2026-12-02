import { requirePlayer, type ServerContext } from "../context.js";
import { GameError, assert } from "../errors.js";
import type { PvpMatch, PvpService } from "./PvpService.js";

interface Challenge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly format: string;
  readonly team: readonly string[];
  readonly expiresAt: number;
}

const CHALLENGE_TTL_MS = 2 * 60 * 1000;

/** Duelos casuales entre jugadores concretos (desafío → aceptar o rechazar). */
export class ChallengeService {
  private readonly challenges = new Map<string, Challenge>();

  constructor(
    private readonly ctx: ServerContext,
    private readonly pvp: PvpService,
  ) {}

  challenge(from: string, to: string, format: string, team: readonly string[]): { challengeId: string } {
    requirePlayer(this.ctx, to);
    assert(from !== to, "INVALID_ACTION", "no puedes desafiarte a ti mismo");
    assert(!this.pvp.format(format).ranked, "INVALID_ACTION", "los duelos no pueden ser clasificatorios");
    this.pvp.validateTeam(from, format, team);
    const c: Challenge = { id: this.ctx.ids("duel"), from, to, format, team: [...team], expiresAt: this.ctx.now() + CHALLENGE_TTL_MS };
    this.challenges.set(c.id, c);
    return { challengeId: c.id };
  }

  pendingFor(playerId: string): { challengeId: string; from: string; format: string }[] {
    this.expire();
    return [...this.challenges.values()].filter((c) => c.to === playerId).map((c) => ({ challengeId: c.id, from: c.from, format: c.format }));
  }

  accept(playerId: string, challengeId: string, team: readonly string[]): PvpMatch {
    this.expire();
    const c = this.challenges.get(challengeId);
    if (!c || c.to !== playerId) throw new GameError("NOT_FOUND", "desafío no encontrado o caducado");
    this.challenges.delete(challengeId);
    return this.pvp.createMatch(c.format, [c.from, playerId], [c.team, team]);
  }

  decline(playerId: string, challengeId: string): void {
    const c = this.challenges.get(challengeId);
    if (c && (c.to === playerId || c.from === playerId)) this.challenges.delete(challengeId);
  }

  private expire(): void {
    const now = this.ctx.now();
    for (const [id, c] of this.challenges) if (c.expiresAt < now) this.challenges.delete(id);
  }
}
