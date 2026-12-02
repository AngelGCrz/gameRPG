import { Rng } from "@aetherbound/game-core";
import { buildGameData, defaultGameData, rawGameData } from "@aetherbound/game-data";
import { describe, expect, it } from "vitest";
import { GameServer, InMemoryStore, dayKey, sequentialIds, weekKey, type RequestType, type Response } from "../src/index.js";

function setup(opts: { data?: ReturnType<typeof defaultGameData>; now?: number } = {}) {
  const store = new InMemoryStore();
  let now = opts.now ?? Date.UTC(2026, 11, 2, 10); // miércoles 2 de diciembre de 2026, día
  const server = new GameServer({ data: opts.data ?? defaultGameData(), store, now: () => now, seed: 9, ids: sequentialIds(), allowDebug: true });
  server.ensurePlayer("p1");
  const call = <K extends RequestType>(type: K, payload: unknown, player = "p1") => server.handle(player, type, payload) as Response<K>;
  const ok = <K extends RequestType>(type: K, payload: unknown, player = "p1") => {
    const r = call(type, payload, player);
    if (!r.ok) throw new Error(`${type}: ${r.error.code} ${r.error.message}`);
    return r.data;
  };
  ok("player.chooseStarter", { speciesId: "tallux" });
  const quest = (id: string) => ok("quest.log", {}).quests.find((q) => q.id === id);
  const code = (r: Response<RequestType>) => (r.ok ? "OK" : r.error.code);
  /** Hechos de dominio tal y como los publican los servicios reales. */
  const capture = (speciesId: string, extra: Partial<{ timeOfDay: "night" | "day"; region: string }> = {}) =>
    server.ctx.events.emit("creature.captured", { playerId: "p1", speciesId, elements: defaultGameData().species.get(speciesId)!.elements, region: extra.region ?? "brezal", timeOfDay: extra.timeOfDay ?? "day", weather: "clear" });
  const defeat = (speciesId: string, region = "brezal") =>
    server.ctx.events.emit("wild.defeated", { playerId: "p1", speciesId, elements: defaultGameData().species.get(speciesId)!.elements, region });
  return { server, store, ok, call, code, quest, capture, defeat, setNow: (t: number) => (now = t) };
}

describe("claves de periodo", () => {
  it("semanas ISO correctas, incluido el cambio de año", () => {
    expect(weekKey(Date.UTC(2026, 11, 2))).toBe("2026-W49");
    expect(weekKey(Date.UTC(2026, 0, 1))).toBe("2026-W01"); // jueves
    expect(weekKey(Date.UTC(2027, 0, 1))).toBe("2026-W53"); // viernes de la semana 53 de 2026
    expect(weekKey(Date.UTC(2021, 0, 3))).toBe("2020-W53");
    expect(dayKey(Date.UTC(2026, 11, 2, 23, 59))).toBe("2026-12-02");
  });
});

describe("misiones principales", () => {
  it("la primera se activa sola y avanza por eventos reales del servidor", () => {
    const s = setup();
    expect(s.quest("m1-primeros-pasos")?.status).toBe("active");
    expect(s.quest("m2-ecos-cueva")).toBeUndefined();
    s.ok("quest.talk", { npc: "oriel" });
    expect(s.quest("m1-primeros-pasos")?.objectives.map((o) => o.done)).toEqual([true, false]);

    s.capture("zumbit"); // la captura real en combate se prueba en "integración con el combate real"
    expect(s.quest("m1-primeros-pasos")?.status).toBe("completed");
  });

  it("reclamar entrega las recompensas por InventoryService y activa la siguiente", () => {
    const s = setup();
    s.ok("quest.talk", { npc: "oriel" });
    s.capture("zumbit");
    const before = s.ok("inventory.get", {});
    const r = s.ok("quest.claim", { questId: "m1-primeros-pasos" });
    expect(r.rewards).toContainEqual({ name: "Esquirlas", quantity: 50 });
    const after = s.ok("inventory.get", {});
    expect(after.shards).toBe(before.shards + 50);
    expect(s.ok("inventory.ledger", { limit: 1 })[0]!.reason).toBe("quest_reward");
    expect(s.quest("m2-ecos-cueva")?.status).toBe("active");
    expect(s.code(s.call("quest.claim", { questId: "m1-primeros-pasos" }))).toBe("INVALID_STATE");
  });

  it("visitar regiones y derrotar en una región concreta", () => {
    const s = setup();
    s.ok("quest.talk", { npc: "oriel" });
    s.capture("zumbit");
    s.ok("quest.claim", { questId: "m1-primeros-pasos" });
    s.ok("quest.visit", { region: "cueva" });
    s.ok("quest.talk", { npc: "doran" });
    s.ok("quest.claim", { questId: "m2-ecos-cueva" });
    s.defeat("tallux", "brezal"); // no cuenta: otra región
    expect(s.quest("m3-canto-cristal")?.objectives[0]!.progress).toBe(0);
    for (let i = 0; i < 4; i++) s.defeat("tallux", "cueva");
    expect(s.quest("m3-canto-cristal")?.objectives[0]).toMatchObject({ progress: 3, count: 3, done: true });
    expect(s.code(s.call("quest.visit", { region: "marte" }))).toBe("NOT_FOUND");
  });
});

describe("misiones secundarias", () => {
  it("aparecen tras hablar con su NPC y hay que aceptarlas", () => {
    const s = setup();
    expect(s.quest("s-nilo-chispas")).toBeUndefined();
    expect(s.code(s.call("quest.accept", { questId: "s-nilo-chispas" }))).toBe("REQUIREMENTS_NOT_MET");
    const talk = s.ok("quest.talk", { npc: "nilo" });
    expect(talk.offers.map((q) => q.id)).toEqual(["s-nilo-chispas"]);
    expect(s.quest("s-nilo-chispas")?.status).toBe("available");
    s.capture("zumbit"); // antes de aceptar no cuenta
    s.ok("quest.accept", { questId: "s-nilo-chispas" });
    expect(s.quest("s-nilo-chispas")?.objectives[0]!.progress).toBe(0);
    s.capture("tallux"); // otra especie
    s.capture("zumbit");
    s.capture("zumbit");
    expect(s.quest("s-nilo-chispas")?.status).toBe("completed");
    expect(s.ok("quest.talk", { npc: "nilo" }).offers).toEqual([]);
  });

  it("respeta requisitos, filtros por elemento y evolución, y rechaza misiones inexistentes", () => {
    const s = setup();
    s.ok("quest.talk", { npc: "oriel" });
    expect(s.code(s.call("quest.accept", { questId: "s-crecer-juntos" }))).toBe("REQUIREMENTS_NOT_MET"); // requiere m1
    s.ok("quest.talk", { npc: "bera" });
    s.ok("quest.accept", { questId: "s-bera-orilla" });
    s.capture("tallux");
    expect(s.quest("s-bera-orilla")?.status).toBe("active");
    s.capture("nubri");
    expect(s.quest("s-bera-orilla")?.status).toBe("completed");
    expect(s.code(s.call("quest.accept", { questId: "m2-ecos-cueva" }))).toBe("INVALID_ACTION");
    expect(s.code(s.call("quest.accept", { questId: "inventada" }))).toBe("NOT_FOUND");
    expect(s.code(s.call("quest.talk", { npc: "fantasma" }))).toBe("NOT_FOUND");
  });

  it("evolucionar de verdad completa la misión de evolución", () => {
    const s = setup();
    s.ok("quest.talk", { npc: "oriel" });
    s.capture("zumbit");
    s.ok("quest.claim", { questId: "m1-primeros-pasos" });
    s.ok("quest.accept", { questId: "s-crecer-juntos" });
    const c = s.store.creaturesOf("p1")[0]!;
    s.store.saveCreature({ ...c, level: 16 });
    s.ok("creature.evolve", { creatureId: c.id, to: "basaltor", region: "brezal" });
    expect(s.quest("s-crecer-juntos")?.status).toBe("completed");
  });
});

describe("diarias y semanales", () => {
  it("se asignan por periodo de forma determinista y se renuevan", () => {
    const s = setup();
    const dailies = () => s.ok("quest.log", {}).quests.filter((q) => q.type === "daily").map((q) => q.id).sort();
    const today = dailies();
    expect(today.length).toBe(defaultGameData().quests.dailyCount);
    expect(dailies()).toEqual(today);
    expect(s.ok("quest.log", {}).quests.filter((q) => q.type === "weekly").length).toBe(defaultGameData().quests.weeklyCount);
    s.setNow(Date.UTC(2026, 11, 3, 10));
    const tomorrow = s.ok("quest.log", {}).quests.filter((q) => q.type === "daily");
    expect(tomorrow.every((q) => q.status === "active" && q.objectives.every((o) => o.progress === 0))).toBe(true);
  });

  it("el progreso de ayer no cuenta hoy y las condiciones horarias se respetan", () => {
    const data = buildGameData({ ...rawGameData, quests: { ...rawGameData.quests, dailyCount: 4 } });
    const s = setup({ data });
    s.capture("zumbit", { timeOfDay: "day" });
    expect(s.quest("d-nocturna")?.objectives[0]!.progress).toBe(0);
    s.capture("zumbit", { timeOfDay: "night" });
    expect(s.quest("d-nocturna")?.status).toBe("completed");
    expect(s.quest("d-capturas")?.objectives[0]!.progress).toBe(2);
    s.setNow(Date.UTC(2026, 11, 3, 10));
    expect(s.quest("d-capturas")?.objectives[0]!.progress).toBe(0);
    expect(s.quest("d-nocturna")?.status).toBe("active");
  });

  it("usar un Bálsamo (fuera de combate) cuenta para la diaria de cuidados", () => {
    const data = buildGameData({ ...rawGameData, quests: { ...rawGameData.quests, dailyCount: 4 } });
    const s = setup({ data });
    const c = s.store.creaturesOf("p1")[0]!;
    s.store.saveCreature({ ...c, hp: 1 });
    s.ok("inventory.use", { itemId: "balsamo", creatureId: c.id });
    expect(s.quest("d-cuidados")?.status).toBe("completed");
  });
});

describe("integración con el combate real", () => {
  it("una captura en combate hace avanzar las misiones", () => {
    const data = buildGameData({ ...rawGameData, rarities: rawGameData.rarities.map((r) => ({ ...r, catchBase: 1 })) });
    const s = setup({ data });
    s.ok("quest.talk", { npc: "oriel" });
    const extra = s.server.ctx.factory.create({ speciesId: "zumbit", level: 30, ownerId: "p1", origin: "gift" }, new Rng(2));
    s.store.saveCreature(extra);
    s.server.collection.place("p1", extra.id);
    let wild = null;
    for (let i = 0; i < 50 && !wild; i++) wild = s.ok("encounter.spawn", { region: "brezal", table: "brezal-prado" });
    const b = s.ok("battle.startWild", { wildId: wild!.wildId }).battle;
    let captured = false;
    for (let i = 0; i < 10 && !captured; i++) {
      const step = s.ok("battle.action", { battleId: b.id, action: { kind: "capture", sealId: "sello-basico" } });
      const r = s.ok("battle.captureSync", { battleId: b.id, attemptId: step.battle.challenge!.attemptId, pressesMs: [...step.battle.challenge!.pulsesMs] });
      captured = r.events.some((e) => e.t === "capture" && e.success);
    }
    expect(captured).toBe(true);
    expect(s.quest("m1-primeros-pasos")?.status).toBe("completed");
  });
});

describe("validación de datos de misiones", () => {
  it("detecta referencias rotas y ciclos de requisitos", () => {
    const q = rawGameData.quests;
    const broken = (quests: typeof q.quests) => () => buildGameData({ ...rawGameData, quests: { ...q, quests } });
    expect(broken([...q.quests, { ...q.quests[0]!, id: "x", objectives: [{ type: "capture", count: 1, species: ["nada"] }] }])).toThrow(/especie "nada"/);
    expect(broken([...q.quests, { ...q.quests[0]!, id: "a", requires: ["b"] }, { ...q.quests[0]!, id: "b", requires: ["a"] }])).toThrow(/ciclo/);
    expect(broken([...q.quests, { ...q.quests[0]!, id: "y", giver: "desconocido" }])).toThrow(/no registrado/);
    const daily = q.quests.find((x) => x.type === "daily")!;
    expect(broken([...q.quests, { ...daily, id: "z", requires: ["m1-primeros-pasos"] }])).toThrow(/diarias\/semanales no tienen requisitos/);
    expect(broken([...q.quests, { ...q.quests[0]!, id: "w", type: "side", requires: [daily.id] }])).toThrow(/periódica/);
  });
});
