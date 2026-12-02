import { requirePlayer, type ServerContext } from "../context.js";
import type { PlayerRecord } from "../store/Store.js";

export interface CodexEntryView {
  readonly number: number;
  readonly speciesId: string;
  readonly status: "unknown" | "seen" | "caught";
  /** Datos revelados progresivamente: nombre y elementos al verla; descripción y hábitats al capturarla. */
  readonly name: string | null;
  readonly elements: readonly string[];
  readonly rarity: string | null;
  readonly description: string | null;
  readonly habitats: readonly string[];
  readonly evolvesFrom: string | null;
  readonly firstSeenAt: string | null;
  readonly firstCaughtAt: string | null;
  readonly owned: number;
}

export interface CodexView {
  readonly entries: readonly CodexEntryView[];
  readonly seen: number;
  readonly caught: number;
  readonly total: number;
}

/** Registro de criaturas descubiertas (el Códice). */
export class CodexService {
  constructor(private readonly ctx: ServerContext) {}

  markSeen(p: PlayerRecord, speciesId: string): void {
    p.codex.seen[speciesId] ??= new Date(this.ctx.now()).toISOString();
  }

  markCaught(p: PlayerRecord, speciesId: string): void {
    this.markSeen(p, speciesId);
    p.codex.caught[speciesId] ??= new Date(this.ctx.now()).toISOString();
  }

  view(playerId: string): CodexView {
    const { data, store } = this.ctx;
    const p = requirePlayer(this.ctx, playerId);
    const owned = new Map<string, number>();
    for (const c of store.creaturesOf(p.id)) owned.set(c.speciesId, (owned.get(c.speciesId) ?? 0) + 1);
    let n = 0;
    const entries = [...data.species.values()].map((s): CodexEntryView => {
      const seen = !!p.codex.seen[s.id];
      const caught = !!p.codex.caught[s.id];
      const from = data.preEvolution.get(s.id);
      return {
        number: ++n,
        speciesId: s.id,
        status: caught ? "caught" : seen ? "seen" : "unknown",
        name: seen ? s.name : null,
        elements: seen ? s.elements : [],
        rarity: seen ? s.rarity : null,
        description: caught ? s.description : null,
        habitats: caught ? s.habitats : [],
        evolvesFrom: from && p.codex.seen[from] ? data.species.get(from)!.name : null,
        firstSeenAt: p.codex.seen[s.id] ?? null,
        firstCaughtAt: p.codex.caught[s.id] ?? null,
        owned: owned.get(s.id) ?? 0,
      };
    });
    return { entries, seen: Object.keys(p.codex.seen).length, caught: Object.keys(p.codex.caught).length, total: data.species.size };
  }
}
