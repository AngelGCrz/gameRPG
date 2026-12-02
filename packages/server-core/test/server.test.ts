import { Rng } from "@aetherbound/game-core";
import { buildGameData, defaultGameData, rawGameData } from "@aetherbound/game-data";
import { describe, expect, it } from "vitest";
import { GameServer, InMemoryStore, sequentialIds, type BattleUpdate, type RequestType, type Response } from "../src/index.js";

const NOON = Date.UTC(2026, 0, 1, 0, 30); // minuto 30 del ciclo de 120: día

function setup(opts: { starter?: string | null; data?: ReturnType<typeof defaultGameData>; seed?: number } = {}) {
  const store = new InMemoryStore();
  let now = NOON;
  const server = new GameServer({ data: opts.data ?? defaultGameData(), store, now: () => now, seed: opts.seed ?? 7, ids: sequentialIds(), allowDebug: true });
  server.ensurePlayer("p1");
  server.ensurePlayer("p2");
  const call = <K extends RequestType>(type: K, payload: unknown = {}, player = "p1") => server.handle(player, type, payload) as Response<K>;
  const ok = <K extends RequestType>(type: K, payload: unknown = {}, player = "p1") => {
    const r = call(type, payload, player);
    if (!r.ok) throw new Error(`${type}: ${r.error.code} ${r.error.message}`);
    return r.data;
  };
  if (opts.starter !== null) ok("player.chooseStarter", { speciesId: opts.starter ?? "tallux" });
  /** Crea una criatura directamente (solo para preparar escenarios de prueba). */
  const give = (speciesId: string, level: number, player = "p1") => {
    const c = server.ctx.factory.create({ speciesId, level, ownerId: player, origin: "gift" }, new Rng(level));
    store.saveCreature(c);
    server.collection.place(player, c.id);
    return c;
  };
  const spawn = (table = "brezal-prado", region = "brezal", player = "p1") => {
    for (let i = 0; i < 50; i++) {
      const w = ok("encounter.spawn", { region, table }, player);
      if (w) return w;
    }
    throw new Error("no apareció nada");
  };
  return { server, store, call, ok, give, spawn, setNow: (t: number) => (now = t) };
}

const errorCode = (r: Response<RequestType>) => (r.ok ? "OK" : r.error.code);

describe("jugador e inicial", () => {
  it("el inicial se elige una sola vez y solo entre las opciones", () => {
    const { call } = setup({ starter: null });
    expect(errorCode(call("player.chooseStarter", { speciesId: "lunafel" }))).toBe("INVALID_ACTION");
    expect(errorCode(call("player.chooseStarter", { speciesId: "nubri" }))).toBe("OK");
    expect(errorCode(call("player.chooseStarter", { speciesId: "zumbit" }))).toBe("STARTER_ALREADY_CHOSEN");
  });
  it("sin inicial no hay encuentros", () => {
    const { call } = setup({ starter: null });
    expect(errorCode(call("encounter.spawn", { region: "brezal", table: "brezal-prado" }))).toBe("NO_STARTER");
  });
});

describe("encuentros", () => {
  const speciesSeen = (s: ReturnType<typeof setup>, n = 300) => {
    const seen = new Set<string>();
    for (let i = 0; i < n; i++) {
      const w = s.ok("encounter.spawn", { region: "brezal", table: "brezal-prado" });
      if (w) {
        seen.add(w.speciesId);
        s.ok("encounter.release", { wildId: w.wildId });
      }
    }
    return seen;
  };

  it("de noche aparecen especies nocturnas y no las diurnas", () => {
    const s = setup();
    s.ok("debug.setEnvironment", { timeOfDay: "night", weather: "clear" });
    const seen = speciesSeen(s);
    expect(seen.has("nocthel")).toBe(true);
    expect(seen.has("brotin")).toBe(false);
    expect(seen.has("chispel")).toBe(false);
  });

  it("de día con cielo despejado no aparecen nocturnas", () => {
    const s = setup();
    s.ok("debug.setEnvironment", { timeOfDay: "day", weather: "clear" });
    const seen = speciesSeen(s);
    expect(seen.has("nocthel")).toBe(false);
    expect(seen.has("chispel")).toBe(true);
  });

  it("los encuentros especiales generan variantes alfa con potencial alto", () => {
    const data = buildGameData({
      ...rawGameData,
      encounters: { ...rawGameData.encounters, tables: { t: { entries: [{ species: "tallux", weight: 1, levels: [5, 5] }], special: [{ species: "tallux", chance: 1, levels: [5, 5], variant: "alpha" }] } } },
    });
    const s = setup({ data });
    const w = s.ok("encounter.spawn", { region: "brezal", table: "t" })!;
    expect(w.variant).toBe("alpha");
    expect(w.level).toBe(5 + data.encounters.global.alphaLevelBonus);
    const record = s.store.getWild(w.wildId)!;
    expect(Object.values(record.potential).filter((v) => v >= 3).length).toBeGreaterThanOrEqual(3);
  });

  it("el cliente solo recibe datos visibles (sin potencial ni naturaleza)", () => {
    const s = setup();
    const w = s.spawn();
    expect(Object.keys(w).sort()).toEqual(["expiresAt", "level", "speciesId", "variant", "wildId"]);
  });

  it("rechaza tablas y regiones desconocidas", () => {
    const s = setup();
    expect(errorCode(s.call("encounter.spawn", { region: "brezal", table: "no-existe" }))).toBe("NOT_FOUND");
    expect(errorCode(s.call("encounter.spawn", { region: "marte", table: "brezal-prado" }))).toBe("NOT_FOUND");
  });
});

describe("combate y captura", () => {
  const start = (s: ReturnType<typeof setup>, table = "brezal-prado") => {
    const w = s.spawn(table);
    return s.ok("battle.startWild", { wildId: w.wildId });
  };

  it("valida propietario, duplicados y caducidad de la criatura salvaje", () => {
    const s = setup();
    s.ok("player.chooseStarter", { speciesId: "zumbit" }, "p2");
    const w = s.spawn();
    expect(errorCode(s.call("battle.startWild", { wildId: w.wildId }, "p2"))).toBe("WILD_UNAVAILABLE");
    s.ok("battle.startWild", { wildId: w.wildId });
    expect(errorCode(s.call("battle.startWild", { wildId: s.spawn().wildId }))).toBe("IN_BATTLE");
    const s2 = setup();
    const old = s2.spawn();
    s2.setNow(NOON + 11 * 60 * 1000);
    expect(errorCode(s2.call("battle.startWild", { wildId: old.wildId }))).toBe("WILD_UNAVAILABLE");
  });

  it("no se puede combatir con todo el equipo debilitado", () => {
    const s = setup();
    for (const c of s.store.creaturesOf("p1")) s.store.saveCreature({ ...c, hp: 0 });
    expect(errorCode(s.call("battle.startWild", { wildId: s.spawn().wildId }))).toBe("NO_HEALTHY_CREATURE");
  });

  it("rechaza habilidades no equipadas, sin Éter suficiente y payloads mal formados", () => {
    const s = setup();
    const b = start(s).battle;
    expect(errorCode(s.call("battle.action", { battleId: b.id, action: { kind: "ability", abilityId: "rayo-tormenta" } }))).toBe("INVALID_ACTION");
    const creature = s.store.getBattle(b.id)!.sides[0].creatures[0]!;
    creature.ether = 5;
    expect(errorCode(s.call("battle.action", { battleId: b.id, action: { kind: "ability", abilityId: "coraza" } }))).toBe("NOT_ENOUGH_ETHER");
    expect(errorCode(s.call("battle.action", { battleId: b.id, action: { kind: "teleport" } }))).toBe("BAD_REQUEST");
    expect(errorCode(s.call("battle.action", { battleId: "otro", action: { kind: "flee" } }))).toBe("NOT_FOUND");
  });

  it("la captura consume el sello, exige la Sintonía y calcula la probabilidad en el servidor", () => {
    const s = setup();
    const b = start(s).battle;
    const sealsBefore = s.server.ctx.store.getPlayer("p1")!.items["sello-basico"]!;
    const step1 = s.ok("battle.action", { battleId: b.id, action: { kind: "capture", sealId: "sello-basico" } });
    expect(step1.battle.challenge?.pulsesMs.length).toBe(3);
    expect(s.server.ctx.store.getPlayer("p1")!.items["sello-basico"]).toBe(sealsBefore - 1);
    // No se puede hacer otra acción ni usar un id de intento falso.
    expect(errorCode(s.call("battle.action", { battleId: b.id, action: { kind: "flee" } }))).toBe("INVALID_STATE");
    expect(errorCode(s.call("battle.captureSync", { battleId: b.id, attemptId: "falso", pressesMs: [] }))).toBe("INVALID_STATE");
    const res = s.ok("battle.captureSync", { battleId: b.id, attemptId: step1.battle.challenge!.attemptId, pressesMs: [...step1.battle.challenge!.pulsesMs] });
    const cap = res.events.find((e) => e.t === "capture")!;
    expect(cap.t === "capture" && cap.chance > 0 && cap.chance <= 0.98).toBe(true);
  });

  it("sin sellos no hay captura y los sellos no pueden ser otro objeto", () => {
    const s = setup();
    const b = start(s).battle;
    s.store.getPlayer("p1")!.items["sello-superior"] = 0;
    expect(errorCode(s.call("battle.action", { battleId: b.id, action: { kind: "capture", sealId: "sello-superior" } }))).toBe("ITEM_MISSING");
    expect(errorCode(s.call("battle.action", { battleId: b.id, action: { kind: "capture", sealId: "balsamo" } }))).toBe("INVALID_ACTION");
  });

  it("una captura exitosa conserva los datos ocultos del salvaje, registra el Códice y usa el almacén si el equipo está lleno", () => {
    // Probabilidad forzada al máximo: rareza con catchBase 1.
    const data = buildGameData({ ...rawGameData, rarities: rawGameData.rarities.map((r) => ({ ...r, catchBase: 1 })) });
    const s = setup({ data });
    for (let i = 0; i < 5; i++) s.give("zumbit", 5);
    const w = s.spawn();
    const hidden = s.store.getWild(w.wildId)!;
    const b = s.ok("battle.startWild", { wildId: w.wildId }).battle;
    const step = s.ok("battle.action", { battleId: b.id, action: { kind: "capture", sealId: "sello-superior" } });
    let res: BattleUpdate = s.ok("battle.captureSync", { battleId: b.id, attemptId: step.battle.challenge!.attemptId, pressesMs: [...step.battle.challenge!.pulsesMs] });
    let cap = res.events.find((e) => e.t === "capture");
    for (let i = 0; i < 10 && cap?.t === "capture" && !cap.success; i++) {
      const again = s.ok("battle.action", { battleId: b.id, action: { kind: "capture", sealId: "sello-basico" } });
      res = s.ok("battle.captureSync", { battleId: b.id, attemptId: again.battle.challenge!.attemptId, pressesMs: [...again.battle.challenge!.pulsesMs] });
      cap = res.events.find((e) => e.t === "capture");
    }
    expect(cap?.t === "capture" && cap.success).toBe(true);
    if (cap?.t !== "capture" || !cap.creatureId) throw new Error("sin captura");
    expect(cap.storedIn).toBe("storage");
    const caught = s.store.getCreature(cap.creatureId)!;
    expect(caught.potential).toEqual(hidden.potential);
    expect(caught.natureId).toBe(hidden.natureId);
    expect(caught.ownerId).toBe("p1");
    expect(s.ok("codex.get").entries.find((e) => e.speciesId === hidden.speciesId)?.status).toBe("caught");
    expect(s.store.getWild(w.wildId)).toBeUndefined();
    expect(s.ok("player.get").inBattle).toBe(false);
  });

  it("ganar da experiencia, sube de nivel, aprende habilidades y aumenta el vínculo", () => {
    const s = setup({ starter: "tallux" });
    const lead = s.store.creaturesOf("p1")[0]!;
    s.store.saveCreature({ ...lead, level: 8, xp: 725, hp: 999 }); // nivel 9 = 729 XP (grupo lento)
    const b = start(s).battle;
    const bc = s.store.getBattle(b.id)!;
    bc.sides[1].creatures[0]!.hp = 1;
    // Varios intentos: Lanzarrocas tiene un 95 % de precisión.
    let res = s.ok("battle.action", { battleId: b.id, action: { kind: "ability", abilityId: "lanzarrocas" } });
    for (let i = 0; i < 5 && res.battle.status !== "over"; i++) res = s.ok("battle.action", { battleId: b.id, action: { kind: "ability", abilityId: "lanzarrocas" } });
    expect(res.events.some((e) => e.t === "end" && e.outcome === "won")).toBe(true);
    expect(res.events.some((e) => e.t === "reward")).toBe(true);
    const xp = res.events.find((e) => e.t === "xp");
    expect(xp?.t === "xp" && xp.result.amount > 0).toBe(true);
    const after = s.store.getCreature(lead.id)!;
    expect(after.xp).toBeGreaterThan(725);
    expect(after.bond).toBe(1);
    expect(after.level).toBeGreaterThanOrEqual(9);
    expect(after.learned).toContain("garra-ferrea");
  });

  it("perder cura al equipo y cierra el combate; huir libera a la criatura", () => {
    const s = setup();
    const b = start(s).battle;
    const bc = s.store.getBattle(b.id)!;
    const mine = bc.sides[0].creatures[0]!;
    mine.hp = 1;
    // Preparación del escenario: criatura salvaje desproporcionadamente fuerte.
    const foe = bc.sides[1].creatures[0]!;
    bc.sides[1].creatures[0] = { ...foe, stats: { ...foe.stats, atk: 999, pow: 999, spd: 999 } };
    let res: BattleUpdate | null = null;
    for (let i = 0; i < 10; i++) {
      const r = s.call("battle.action", { battleId: b.id, action: { kind: "ability", abilityId: "coraza" } });
      if (!r.ok) break;
      res = r.data;
      if (res.battle.status === "over") break;
    }
    expect(res?.battle.outcome).toBe("lost");
    const lead = s.store.creaturesOf("p1")[0]!;
    expect(lead.hp).toBeGreaterThan(1);
    expect(s.ok("player.get").inBattle).toBe(false);

    const s2 = setup();
    const b2 = start(s2).battle;
    let fled = false;
    for (let i = 0; i < 10 && !fled; i++) {
      const r = s2.ok("battle.action", { battleId: b2.id, action: { kind: "flee" } });
      fled = r.events.some((e) => e.t === "flee" && e.success);
      if (r.battle.status === "over" && !fled) break;
    }
    expect(fled).toBe(true);
    expect(s2.store.getWild(b2.id)).toBeUndefined();
  });

  it("el resultado es determinista para la misma semilla", () => {
    const run = () => {
      const s = setup({ seed: 99 });
      const b = start(s).battle;
      return s.ok("battle.action", { battleId: b.id, action: { kind: "ability", abilityId: "lanzarrocas" } }).events;
    };
    expect(run()).toEqual(run());
  });
});

describe("colección", () => {
  it("equipo de máximo 6 y mínimo 1", () => {
    const s = setup();
    const extra = Array.from({ length: 6 }, () => s.give("zumbit", 5));
    const p = s.store.getPlayer("p1")!;
    expect(p.party.length).toBe(6);
    expect(p.storage.length).toBe(1);
    expect(errorCode(s.call("collection.moveToParty", { creatureId: extra[5]!.id }))).toBe("PARTY_FULL");
    for (const id of p.party.slice(1)) s.ok("collection.moveToStorage", { creatureId: id });
    expect(errorCode(s.call("collection.moveToStorage", { creatureId: p.party[0] }))).toBe("PARTY_MIN");
  });

  it("intercambia, reordena, marca favoritos y valida motes", () => {
    const s = setup();
    const a = s.give("zumbit", 5);
    const p = s.store.getPlayer("p1")!;
    s.ok("collection.moveToStorage", { creatureId: a.id });
    s.ok("collection.swap", { partyCreatureId: p.party[0], storageCreatureId: a.id });
    expect(s.store.getPlayer("p1")!.party[0]).toBe(a.id);
    expect(errorCode(s.call("collection.reorderParty", { order: ["x"] }))).toBe("BAD_REQUEST");
    s.ok("collection.setFavorite", { creatureId: a.id, favorite: true });
    expect(s.store.getCreature(a.id)!.favorite).toBe(true);
    expect(errorCode(s.call("collection.rename", { creatureId: a.id, nickname: "<script>" }))).toBe("BAD_REQUEST");
    s.ok("collection.rename", { creatureId: a.id, nickname: "Chispa" });
    expect(s.ok("collection.get", { region: "brezal" }).party[0]!.displayName).toBe("Chispa");
  });

  it("no se puede modificar la criatura de otro jugador", () => {
    const s = setup();
    s.ok("player.chooseStarter", { speciesId: "zumbit" }, "p2");
    const theirs = s.store.creaturesOf("p2")[0]!;
    expect(errorCode(s.call("collection.setFavorite", { creatureId: theirs.id, favorite: true }))).toBe("NOT_FOUND");
    expect(errorCode(s.call("creature.evolve", { creatureId: theirs.id, to: "voltaris", region: "brezal" }))).toBe("NOT_FOUND");
  });

  it("las vistas incluyen stats calculadas en servidor y requisitos de evolución", () => {
    const s = setup();
    const view = s.ok("collection.get", { region: "brezal" }).party[0]!;
    expect(view.stats.hp).toBeGreaterThan(0);
    expect(view.evolutions[0]).toMatchObject({ to: "basaltor", ready: false, missing: ["level"] });
  });
});

describe("progresión", () => {
  it("evolución por nivel: bloqueada antes, aplicada después", () => {
    const s = setup();
    const c = s.store.creaturesOf("p1")[0]!;
    expect(errorCode(s.call("creature.evolve", { creatureId: c.id, to: "basaltor", region: "brezal" }))).toBe("REQUIREMENTS_NOT_MET");
    s.store.saveCreature({ ...c, level: 16 });
    expect(s.ok("creature.evolve", { creatureId: c.id, to: "basaltor", region: "brezal" })).toMatchObject({ from: "Tallux", to: "Basaltor" });
    expect(s.store.getCreature(c.id)!.speciesId).toBe("basaltor");
    expect(errorCode(s.call("creature.evolve", { creatureId: c.id, to: "fulgurath", region: "brezal" }))).toBe("INVALID_ACTION");
  });

  it("evolución por objeto y hora: consume el objeto y solo de noche", () => {
    const s = setup();
    const n = s.give("nocthel", 10);
    s.ok("debug.setEnvironment", { timeOfDay: "day" });
    expect(errorCode(s.call("creature.evolve", { creatureId: n.id, to: "lunafel", region: "brezal" }))).toBe("REQUIREMENTS_NOT_MET");
    s.ok("debug.setEnvironment", { timeOfDay: "night" });
    s.ok("creature.evolve", { creatureId: n.id, to: "lunafel", region: "brezal" });
    expect(s.server.inventory.quantity(s.store.getPlayer("p1")!, "piedra-lunar")).toBe(0);
    expect(s.ok("inventory.ledger", { limit: 1 })[0]).toMatchObject({ reason: "evolution", changes: [{ kind: "item", itemId: "piedra-lunar", delta: -1 }] });
  });

  it("evolución alternativa por clima (Voltaris en tormenta desde el nivel 30)", () => {
    const s = setup();
    const v = s.give("voltaris", 31);
    s.ok("debug.setEnvironment", { weather: "clear" });
    expect(errorCode(s.call("creature.evolve", { creatureId: v.id, to: "fulgurath", region: "brezal" }))).toBe("REQUIREMENTS_NOT_MET");
    s.ok("debug.setEnvironment", { weather: "storm" });
    expect(errorCode(s.call("creature.evolve", { creatureId: v.id, to: "fulgurath", region: "brezal" }))).toBe("OK");
  });

  it("evolución por vínculo", () => {
    const s = setup();
    const b = s.give("brotin", 20);
    expect(errorCode(s.call("creature.evolve", { creatureId: b.id, to: "frondal", region: "brezal" }))).toBe("REQUIREMENTS_NOT_MET");
    s.store.saveCreature({ ...s.store.getCreature(b.id)!, bond: 3 });
    expect(errorCode(s.call("creature.evolve", { creatureId: b.id, to: "frondal", region: "brezal" }))).toBe("OK");
  });

  it("Sendas: nivel mínimo y solo las de la especie", () => {
    const s = setup();
    const c = s.give("tallux", 29);
    expect(errorCode(s.call("creature.choosePath", { creatureId: c.id, pathId: "guardian" }))).toBe("REQUIREMENTS_NOT_MET");
    s.store.saveCreature({ ...s.store.getCreature(c.id)!, level: 30 });
    expect(errorCode(s.call("creature.choosePath", { creatureId: c.id, pathId: "tactico" }))).toBe("INVALID_ACTION");
    const before = s.ok("collection.get", { region: "brezal" }).party.find((x) => x.id === c.id)!.stats.def;
    s.ok("creature.choosePath", { creatureId: c.id, pathId: "guardian" });
    const after = s.ok("collection.get", { region: "brezal" }).party.find((x) => x.id === c.id)!.stats.def;
    expect(after).toBeGreaterThan(before);
  });

  it("solo se equipan habilidades aprendidas, entre 1 y 4", () => {
    const s = setup();
    const c = s.store.creaturesOf("p1")[0]!;
    expect(errorCode(s.call("creature.setAbilities", { creatureId: c.id, abilities: ["rayo-tormenta"] }))).toBe("INVALID_ACTION");
    expect(errorCode(s.call("creature.setAbilities", { creatureId: c.id, abilities: [] }))).toBe("BAD_REQUEST");
    expect(errorCode(s.call("creature.setAbilities", { creatureId: c.id, abilities: ["coraza"] }))).toBe("OK");
  });
});

describe("protocolo y persistencia", () => {
  it("rechaza peticiones desconocidas, payloads inválidos y depuración deshabilitada", () => {
    const s = setup();
    expect(errorCode(s.server.handle("p1", "nada" as RequestType, {}))).toBe("UNKNOWN_REQUEST");
    expect(errorCode(s.call("collection.setFavorite", { creatureId: 5, favorite: "sí" }))).toBe("BAD_REQUEST");
    const prod = new GameServer({ data: defaultGameData(), store: new InMemoryStore(), ids: sequentialIds() });
    prod.ensurePlayer("x");
    expect(errorCode(prod.handle("x", "debug.setEnvironment", { timeOfDay: "night" }))).toBe("DEBUG_DISABLED");
  });

  it("snapshot y restauración conservan jugadores y criaturas", () => {
    const s = setup();
    s.give("nubri", 12);
    const restored = InMemoryStore.fromSnapshot(JSON.parse(JSON.stringify(s.store.snapshot())));
    expect(restored.creaturesOf("p1").map((c) => c.speciesId).sort()).toEqual(["nubri", "tallux"]);
    expect(restored.getPlayer("p1")!.starterChosen).toBe(true);
  });
});

describe("información oculta", () => {
  it("los eventos no revelan la vida exacta de la criatura salvaje", () => {
    const s = setup({ seed: 3 });
    const w = s.spawn();
    const b = s.ok("battle.startWild", { wildId: w.wildId }).battle;
    const res = s.ok("battle.action", { battleId: b.id, action: { kind: "ability", abilityId: "lanzarrocas" } });
    for (const e of res.events) {
      if ((e.t === "damage" || e.t === "heal" || e.t === "statusDamage") && e.side === 1) {
        expect(e.amount).toBe(0);
        expect(e.hp).toBeGreaterThanOrEqual(0);
        expect(e.hp).toBeLessThanOrEqual(1);
      }
    }
    expect(JSON.stringify(res.battle.wild)).not.toMatch(/potential|nature|abilities/);
  });
});
