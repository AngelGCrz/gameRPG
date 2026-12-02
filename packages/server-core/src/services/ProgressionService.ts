import { abilitiesLearnedAt, computeStats, evolutionBlockers, levelForXp, type CreatureInstance } from "@aetherbound/game-core";
import { GameError, assert } from "../errors.js";
import { requireNotInBattle, requireOwnCreature, requirePlayer, type ServerContext } from "../context.js";
import { statsOf } from "./CreatureFactory.js";
import type { InventoryService } from "./InventoryService.js";

export interface XpResult {
  readonly creatureId: string;
  readonly name: string;
  readonly amount: number;
  readonly fromLevel: number;
  readonly toLevel: number;
  readonly learned: readonly string[];
  readonly evolutionReady: string | null;
}

/** Experiencia, niveles, habilidades, evoluciones y especializaciones (Sendas). */
export class ProgressionService {
  constructor(
    private readonly ctx: ServerContext,
    private readonly inventory: InventoryService,
  ) {}

  /** Concede XP (llamado solo por otros servicios del servidor, nunca desde el cliente). */
  grantXp(c: CreatureInstance, amount: number, region: string): XpResult {
    const { data } = this.ctx;
    const species = data.species.get(c.speciesId)!;
    const fromLevel = c.level;
    const before = statsOf(data, c).hp;
    c.xp += Math.max(0, Math.floor(amount));
    c.level = Math.max(c.level, levelForXp(c.xp, species.xpGroup, data.progression)); // el nivel nunca baja
    const learned: string[] = [];
    for (let lv = fromLevel + 1; lv <= c.level; lv++) {
      for (const id of abilitiesLearnedAt(species, lv)) {
        if (c.learned.includes(id)) continue;
        c.learned.push(id);
        if (c.equipped.length < 4) c.equipped.push(id);
        learned.push(data.abilities.get(id)!.name);
      }
    }
    // Al subir de nivel la vida máxima crece; se conserva el daño recibido.
    if (c.level > fromLevel) c.hp = Math.max(1, c.hp + (statsOf(data, c).hp - before));
    const env = this.ctx.env.context(region);
    const player = this.ctx.store.getPlayer(c.ownerId);
    const held = new Set(Object.entries(player?.items ?? {}).filter(([, n]) => n > 0).map(([k]) => k));
    const ready = species.evolutions.find((e) => evolutionBlockers(c, e, { ...env, heldItems: held }).length === 0);
    return { creatureId: c.id, name: c.nickname ?? species.name, amount, fromLevel, toLevel: c.level, learned, evolutionReady: ready ? data.species.get(ready.to)!.name : null };
  }

  evolve(playerId: string, creatureId: string, targetSpeciesId: string, region: string): { from: string; to: string; learned: string[] } {
    const { data, store } = this.ctx;
    const player = requirePlayer(this.ctx, playerId);
    requireNotInBattle(player);
    const c = requireOwnCreature(this.ctx, player, creatureId);
    const species = data.species.get(c.speciesId)!;
    const env = this.ctx.env.context(region);
    const held = new Set(Object.entries(player.items).filter(([, n]) => n > 0).map(([k]) => k));
    const paths = species.evolutions.filter((e) => e.to === targetSpeciesId);
    if (paths.length === 0) throw new GameError("INVALID_ACTION", `${species.name} no evoluciona a ${targetSpeciesId}`);
    const path = paths.find((e) => evolutionBlockers(c, e, { ...env, heldItems: held }).length === 0);
    assert(path, "REQUIREMENTS_NOT_MET", "no se cumplen los requisitos de evolución");
    if (path.item) this.inventory.consume(player, path.item, "evolution");
    const hpRatio = c.hp / statsOf(data, c).hp;
    c.speciesId = path.to;
    const next = data.species.get(path.to)!;
    const learned: string[] = [];
    for (const l of next.learnset) {
      if (l.level <= c.level && !c.learned.includes(l.ability)) {
        c.learned.push(l.ability);
        if (c.equipped.length < 4) c.equipped.push(l.ability);
        learned.push(data.abilities.get(l.ability)!.name);
      }
    }
    if (c.pathId && !next.paths.includes(c.pathId)) c.pathId = null;
    const maxHp = computeStats(next.baseStats, c.level, c.potential, data.natures.get(c.natureId), c.pathId ? data.paths.get(c.pathId) : null).hp;
    c.hp = Math.max(1, Math.round(maxHp * hpRatio));
    player.codex.seen[next.id] ??= new Date(this.ctx.now()).toISOString();
    player.codex.caught[next.id] ??= new Date(this.ctx.now()).toISOString();
    store.savePlayer(player);
    store.saveCreature(c);
    this.ctx.events.emit("creature.evolved", { playerId: player.id, speciesId: next.id });
    return { from: species.name, to: next.name, learned };
  }

  choosePath(playerId: string, creatureId: string, pathId: string): void {
    const { data, store } = this.ctx;
    const player = requirePlayer(this.ctx, playerId);
    requireNotInBattle(player);
    const c = requireOwnCreature(this.ctx, player, creatureId);
    const species = data.species.get(c.speciesId)!;
    assert(c.level >= data.progression.pathUnlockLevel, "REQUIREMENTS_NOT_MET", `las Sendas se desbloquean al nivel ${data.progression.pathUnlockLevel}`);
    assert(species.paths.includes(pathId), "INVALID_ACTION", `${species.name} no puede seguir esa Senda`);
    const hpRatio = c.hp / statsOf(data, c).hp;
    c.pathId = pathId;
    c.hp = Math.max(1, Math.round(statsOf(data, c).hp * hpRatio));
    store.saveCreature(c);
  }

  setEquipped(playerId: string, creatureId: string, abilityIds: readonly string[]): void {
    const player = requirePlayer(this.ctx, playerId);
    requireNotInBattle(player);
    const c = requireOwnCreature(this.ctx, player, creatureId);
    assert(abilityIds.length >= 1 && abilityIds.length <= 4, "BAD_REQUEST", "equipa entre 1 y 4 habilidades");
    assert(new Set(abilityIds).size === abilityIds.length, "BAD_REQUEST", "habilidades repetidas");
    assert(abilityIds.every((id) => c.learned.includes(id)), "INVALID_ACTION", "solo puedes equipar habilidades aprendidas");
    c.equipped = [...abilityIds];
    this.ctx.store.saveCreature(c);
  }
}
