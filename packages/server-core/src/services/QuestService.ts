import { Rng, conditionsMet } from "@aetherbound/game-core";
import type { QuestDef, QuestObjective } from "@aetherbound/game-data";
import { requirePlayer, type ServerContext } from "../context.js";
import { GameError, assert } from "../errors.js";
import type { DomainEvents } from "../events.js";
import type { PlayerRecord } from "../store/Store.js";
import type { InventoryService } from "./InventoryService.js";

export interface QuestState {
  status: "active" | "completed" | "claimed";
  progress: number[];
  /** Periodo al que pertenece (diarias: AAAA-MM-DD; semanales: AAAA-Wss). */
  period?: string;
  acceptedAt: string;
}

type QuestPlayer = PlayerRecord & {
  quests?: Record<string, QuestState>;
  /** NPC con los que ha hablado (las secundarias se ofrecen tras hablar con su NPC). */
  metNpcs?: string[];
  /** Diarias y semanales asignadas en el periodo actual. */
  periodic?: { daily?: { period: string; ids: string[] }; weekly?: { period: string; ids: string[] } };
};

export type QuestStatusView = "available" | "active" | "completed" | "claimed";

export interface QuestView {
  readonly id: string;
  readonly type: QuestDef["type"];
  readonly title: string;
  readonly description: string;
  readonly giverName: string | null;
  readonly status: QuestStatusView;
  readonly objectives: readonly { readonly text: string; readonly progress: number; readonly count: number; readonly done: boolean }[];
  readonly rewards: readonly { readonly name: string; readonly quantity: number }[];
}

export interface QuestLogView {
  readonly quests: readonly QuestView[];
  readonly dailyResetsAt: string;
  readonly weeklyResetsAt: string;
}

const DAY_MS = 86_400_000;

/** Clave de periodo diario (UTC). */
export function dayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Clave de semana ISO-8601 (UTC), p. ej. "2026-W49". */
export function weekKey(ms: number): string {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7; // lunes = 0
  const thursday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 3));
  const firstThursday = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((thursday.getTime() - firstThursday.getTime()) / DAY_MS - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

const count = (o: QuestObjective) => ("count" in o ? o.count : 1);

/**
 * Misiones: principales (se activan solas al cumplir requisitos), secundarias
 * (las ofrece un NPC tras hablar con él), diarias y semanales (subconjunto
 * determinista por jugador y periodo). El progreso llega SOLO por eventos de
 * dominio del servidor; las recompensas, por InventoryService.
 */
export class QuestService {
  constructor(
    private readonly ctx: ServerContext,
    private readonly inventory: InventoryService,
  ) {
    const ev = ctx.events;
    ev.on("creature.captured", (e) => this.progress(e.playerId, (o) => o.type === "capture" && this.matchesCreature(o, e) && conditionsMet(o.conditions, e)));
    ev.on("wild.defeated", (e) => this.progress(e.playerId, (o) => o.type === "defeat" && this.matchesCreature(o, e) && (!o.region || o.region === e.region)));
    ev.on("creature.evolved", (e) => this.progress(e.playerId, (o) => o.type === "evolve" && (!o.species?.length || o.species.includes(e.speciesId))));
    ev.on("item.used", (e) => this.progress(e.playerId, (o) => o.type === "useItem" && o.item === e.itemId));
    ev.on("npc.talked", (e) => this.progress(e.playerId, (o) => o.type === "talk" && o.npc === e.npc));
    ev.on("region.visited", (e) => this.progress(e.playerId, (o) => o.type === "visit" && o.region === e.region));
  }

  log(playerId: string): QuestLogView {
    const p = this.sync(playerId);
    const views: QuestView[] = [];
    for (const def of this.ctx.data.questsById.values()) {
      const state = this.stateOf(p, def);
      if (state) views.push(this.view(def, state.status, state.progress));
      else if (this.isOffered(p, def)) views.push(this.view(def, "available", def.objectives.map(() => 0)));
    }
    const now = this.ctx.now();
    const nextDay = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate() + 1);
    const dow = (new Date(now).getUTCDay() + 6) % 7;
    return { quests: views, dailyResetsAt: new Date(nextDay).toISOString(), weeklyResetsAt: new Date(nextDay + (6 - dow) * DAY_MS).toISOString() };
  }

  accept(playerId: string, questId: string): QuestView {
    const p = this.sync(playerId);
    const def = this.def(questId);
    assert(def.type === "side", "INVALID_ACTION", "solo se aceptan misiones secundarias; el resto se activan solas");
    assert(!p.quests?.[def.id], "INVALID_STATE", "ya has aceptado esa misión");
    assert(this.isOffered(p, def), "REQUIREMENTS_NOT_MET", def.giver && !p.metNpcs?.includes(def.giver) ? `habla primero con ${this.npcName(def.giver)}` : "aún no cumples los requisitos");
    const state = this.start(p, def);
    return this.view(def, state.status, state.progress);
  }

  claim(playerId: string, questId: string): { quest: QuestView; rewards: QuestView["rewards"] } {
    const p = this.sync(playerId);
    const def = this.def(questId);
    const state = this.stateOf(p, def);
    assert(state?.status === "completed", "INVALID_STATE", state?.status === "claimed" ? "ya reclamaste esta recompensa" : "la misión no está completada");
    const changes = [
      ...Object.entries(def.rewards.items ?? {}).map(([itemId, delta]) => ({ kind: "item" as const, itemId, delta })),
      ...(def.rewards.shards ? [{ kind: "currency" as const, currency: "shards" as const, delta: def.rewards.shards }] : []),
    ];
    if (changes.length) this.inventory.apply(p, changes, "quest_reward", { clampGains: true });
    state.status = "claimed";
    this.ctx.store.savePlayer(p);
    this.sync(playerId); // puede activar la siguiente misión principal
    return { quest: this.view(def, "claimed", state.progress), rewards: this.rewardViews(def) };
  }

  /** El jugador habla con un NPC: progreso de "talk" y misiones que ese NPC ofrece ahora. */
  talk(playerId: string, npc: string): { offers: QuestView[] } {
    assert(this.ctx.data.quests.npcs[npc], "NOT_FOUND", "NPC desconocido");
    const p = this.sync(playerId);
    if (!p.metNpcs?.includes(npc)) {
      p.metNpcs = [...(p.metNpcs ?? []), npc];
      this.ctx.store.savePlayer(p);
    }
    this.ctx.events.emit("npc.talked", { playerId, npc });
    const offers = [...this.ctx.data.questsById.values()].filter((d) => d.giver === npc && d.type === "side" && this.isOffered(p, d) && !p.quests?.[d.id]);
    return { offers: offers.map((d) => this.view(d, "available", d.objectives.map(() => 0))) };
  }

  visit(playerId: string, region: string): void {
    assert(this.ctx.data.environment.regions[region], "NOT_FOUND", "región desconocida");
    this.sync(playerId);
    this.ctx.events.emit("region.visited", { playerId, region });
  }

  // ---------------------------------------------------------------- internos

  /** Activa principales disponibles y asigna/renueva diarias y semanales del periodo. */
  private sync(playerId: string): QuestPlayer {
    const p = requirePlayer(this.ctx, playerId) as QuestPlayer;
    p.quests ??= {};
    let changed = false;
    for (const def of this.ctx.data.questsById.values()) {
      if (def.type === "main" && !p.quests[def.id] && this.requirementsMet(p, def)) {
        this.start(p, def);
        changed = true;
      }
    }
    const now = this.ctx.now();
    for (const kind of ["daily", "weekly"] as const) {
      const period = kind === "daily" ? dayKey(now) : weekKey(now);
      p.periodic ??= {};
      if (p.periodic[kind]?.period === period) continue;
      const pool = [...this.ctx.data.questsById.values()].filter((d) => d.type === kind).map((d) => d.id);
      const rng = new Rng(hash(`${p.id}:${period}`));
      const ids: string[] = [];
      const n = kind === "daily" ? this.ctx.data.quests.dailyCount : this.ctx.data.quests.weeklyCount;
      while (ids.length < n && pool.length) ids.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]!);
      p.periodic[kind] = { period, ids };
      for (const id of ids) this.start(p, this.def(id), period);
      changed = true;
    }
    if (changed) this.ctx.store.savePlayer(p);
    return p;
  }

  private start(p: QuestPlayer, def: QuestDef, period?: string): QuestState {
    const state: QuestState = { status: "active", progress: def.objectives.map(() => 0), acceptedAt: new Date(this.ctx.now()).toISOString(), ...(period ? { period } : {}) };
    p.quests![def.id] = state;
    this.ctx.store.savePlayer(p);
    return state;
  }

  /** Estado vigente: las periódicas solo cuentan si son del periodo actual. */
  private stateOf(p: QuestPlayer, def: QuestDef): QuestState | null {
    const s = p.quests?.[def.id];
    if (!s) return null;
    if (def.type === "daily" || def.type === "weekly") {
      const assigned = p.periodic?.[def.type];
      if (!assigned?.ids.includes(def.id) || s.period !== assigned.period) return null;
    }
    return s;
  }

  private requirementsMet(p: QuestPlayer, def: QuestDef): boolean {
    return (def.requires ?? []).every((id) => ["completed", "claimed"].includes(p.quests?.[id]?.status ?? ""));
  }

  private isOffered(p: QuestPlayer, def: QuestDef): boolean {
    return def.type === "side" && this.requirementsMet(p, def) && (!def.giver || !!p.metNpcs?.includes(def.giver));
  }

  private progress(playerId: string, matches: (o: QuestObjective) => boolean): void {
    const p = this.ctx.store.getPlayer(playerId) as QuestPlayer | undefined;
    if (!p) return;
    this.sync(playerId);
    let changed = false;
    for (const def of this.ctx.data.questsById.values()) {
      const state = this.stateOf(p, def);
      if (!state || state.status !== "active") continue;
      def.objectives.forEach((o, i) => {
        if (state.progress[i]! < count(o) && matches(o)) {
          state.progress[i]! += 1;
          changed = true;
        }
      });
      if (def.objectives.every((o, i) => state.progress[i]! >= count(o))) {
        state.status = "completed";
        changed = true;
        this.ctx.events.emit("quest.completed", { playerId, questId: def.id });
      }
    }
    if (changed) this.ctx.store.savePlayer(p);
  }

  private matchesCreature(o: { species?: readonly string[]; elements?: readonly string[] }, e: DomainEvents["creature.captured"] | DomainEvents["wild.defeated"]): boolean {
    return (!o.species?.length || o.species.includes(e.speciesId)) && (!o.elements?.length || o.elements.some((x) => e.elements.includes(x)));
  }

  private def(id: string): QuestDef {
    const d = this.ctx.data.questsById.get(id);
    if (!d) throw new GameError("NOT_FOUND", "misión desconocida");
    return d;
  }

  private npcName(key: string): string {
    return this.ctx.data.quests.npcs[key]?.name ?? key;
  }

  private view(def: QuestDef, status: QuestStatusView, progress: readonly number[]): QuestView {
    return {
      id: def.id,
      type: def.type,
      title: def.title,
      description: def.description,
      giverName: def.giver ? this.npcName(def.giver) : null,
      status,
      objectives: def.objectives.map((o, i) => ({ text: this.describe(o), progress: Math.min(progress[i] ?? 0, count(o)), count: count(o), done: (progress[i] ?? 0) >= count(o) })),
      rewards: this.rewardViews(def),
    };
  }

  private rewardViews(def: QuestDef): QuestView["rewards"] {
    return [
      ...Object.entries(def.rewards.items ?? {}).map(([id, quantity]) => ({ name: this.ctx.data.items.get(id)!.name, quantity })),
      ...(def.rewards.shards ? [{ name: "Esquirlas", quantity: def.rewards.shards }] : []),
    ];
  }

  /** Texto del objetivo generado desde los datos (los diseñadores no escriben textos duplicados). */
  private describe(o: QuestObjective): string {
    const d = this.ctx.data;
    const names = (ids?: readonly string[]) => ids?.map((s) => d.species.get(s)?.name ?? s).join(" o ");
    const els = (ids?: readonly string[]) => ids?.map((e) => d.elements.get(e)?.name ?? e).join(" o ");
    const region = (r: string) => (r === "cueva" ? "la Cueva de Brezal" : r === "brezal" ? "la Costa de Brezal" : r);
    const time: Record<string, string> = { dawn: "al amanecer", day: "de día", dusk: "al atardecer", night: "de noche" };
    switch (o.type) {
      case "capture": {
        const what = names(o.species) ?? (o.elements?.length ? `Vaelkin de tipo ${els(o.elements)}` : o.count === 1 ? "un Vaelkin" : "Vaelkin");
        const when = o.conditions?.timeOfDay?.length ? ` ${o.conditions.timeOfDay.map((t) => time[t] ?? t).join(" o ")}` : "";
        return `Captura ${o.count > 1 || o.species ? `${o.count} ` : ""}${what}${when}`;
      }
      case "defeat": {
        const what = names(o.species) ?? (o.elements?.length ? `Vaelkin de tipo ${els(o.elements)}` : "Vaelkin salvajes");
        return `Derrota ${o.count} ${what}${o.region ? ` en ${region(o.region)}` : ""}`;
      }
      case "talk":
        return `Habla con ${this.npcName(o.npc)}`;
      case "visit":
        return `Visita ${region(o.region)}`;
      case "evolve":
        return o.species?.length ? `Haz evolucionar a ${names(o.species)}` : `Haz evolucionar ${o.count === 1 ? "a una criatura" : `${o.count} criaturas`}`;
      case "useItem":
        return `Usa ${o.count} ${d.items.get(o.item)?.name ?? o.item}`;
    }
  }
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
