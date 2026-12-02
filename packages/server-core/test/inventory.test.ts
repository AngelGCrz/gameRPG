import { Rng } from "@aetherbound/game-core";
import { buildGameData, defaultGameData, rawGameData } from "@aetherbound/game-data";
import { describe, expect, it } from "vitest";
import { GameServer, InMemoryStore, sequentialIds, type RequestType, type Response } from "../src/index.js";

function setup(data = defaultGameData()) {
  const store = new InMemoryStore();
  const server = new GameServer({ data, store, now: () => Date.UTC(2026, 11, 1, 12), seed: 5, ids: sequentialIds() });
  server.ensurePlayer("p1");
  server.ensurePlayer("p2");
  const call = <K extends RequestType>(type: K, payload: unknown, player = "p1") => server.handle(player, type, payload) as Response<K>;
  const ok = <K extends RequestType>(type: K, payload: unknown, player = "p1") => {
    const r = call(type, payload, player);
    if (!r.ok) throw new Error(`${type}: ${r.error.code} ${r.error.message}`);
    return r.data;
  };
  ok("player.chooseStarter", { speciesId: "tallux" });
  const code = (r: Response<RequestType>) => (r.ok ? "OK" : r.error.code);
  const player = () => store.getPlayer("p1")!;
  return { server, store, call, ok, code, player };
}

describe("InventoryService: única puerta de objetos y monedas", () => {
  it("el jugador nuevo recibe los objetos iniciales y queda registrado en el libro mayor", () => {
    const s = setup();
    const inv = s.ok("inventory.get", {});
    expect(inv.items.find((i) => i.itemId === "sello-basico")?.quantity).toBe(defaultGameData().progression.newPlayer.items["sello-basico"]);
    expect(s.ok("inventory.ledger", {}).at(-1)).toMatchObject({ reason: "new_player" });
  });

  it("los cambios son atómicos: si uno falla, no se aplica ninguno", () => {
    const s = setup();
    const before = structuredClone(s.player().items);
    expect(() =>
      s.server.inventory.apply(s.player(), [
        { kind: "item", itemId: "balsamo", delta: -1 },
        { kind: "item", itemId: "sello-basico", delta: -999 },
      ], "item_use"),
    ).toThrow(/no te quedan/);
    expect(s.player().items).toEqual(before);
    expect(() => s.server.inventory.apply(s.player(), [{ kind: "item", itemId: "inventado", delta: 1 }], "battle_reward")).toThrow(/desconocido/);
    expect(() => s.server.inventory.apply(s.player(), [{ kind: "currency", currency: "shards", delta: -1 }], "item_use")).toThrow(/Esquirlas/);
  });

  it("respeta el máximo por pila: rechaza o recorta las ganancias según la operación", () => {
    const data = buildGameData({ ...rawGameData, progression: { ...rawGameData.progression, inventory: { maxStack: 12, ledgerRetention: 200 } } });
    const s = setup(data);
    expect(() => s.server.inventory.apply(s.player(), [{ kind: "item", itemId: "sello-basico", delta: 5 }], "battle_reward")).toThrow(/más de 12/);
    const entry = s.server.inventory.apply(s.player(), [{ kind: "item", itemId: "sello-basico", delta: 5 }], "battle_reward", { clampGains: true });
    expect(s.player().items["sello-basico"]).toBe(12);
    expect(entry.changes).toEqual([{ kind: "item", itemId: "sello-basico", delta: 2 }]);
  });

  it("el libro mayor conserva como mucho la retención configurada, los más recientes primero", () => {
    const data = buildGameData({ ...rawGameData, progression: { ...rawGameData.progression, inventory: { maxStack: 999, ledgerRetention: 3 } } });
    const s = setup(data);
    for (let i = 0; i < 5; i++) s.server.inventory.apply(s.player(), [{ kind: "currency", currency: "shards", delta: i + 1 }], "battle_reward");
    const ledger = s.ok("inventory.ledger", {});
    expect(ledger.length).toBe(3);
    expect(ledger[0]!.changes[0]).toEqual({ kind: "currency", currency: "shards", delta: 5 });
  });

  it("el combate consume sellos y objetos con su motivo", () => {
    const s = setup();
    let wild = null;
    for (let i = 0; i < 50 && !wild; i++) wild = s.ok("encounter.spawn", { region: "brezal", table: "brezal-prado" });
    const b = s.ok("battle.startWild", { wildId: wild!.wildId }).battle;
    s.ok("battle.action", { battleId: b.id, action: { kind: "capture", sealId: "sello-basico" } });
    expect(s.ok("inventory.ledger", { limit: 1 })[0]).toMatchObject({ reason: "capture_seal", changes: [{ itemId: "sello-basico", delta: -1 }] });
  });

  it("la persistencia conserva el libro mayor", () => {
    const s = setup();
    const restored = InMemoryStore.fromSnapshot(JSON.parse(JSON.stringify(s.store.snapshot())));
    expect(restored.ledgerOf("p1", 10).length).toBeGreaterThan(0);
    // Las partidas guardadas antes del libro mayor siguen cargando.
    const { ledger: _omit, ...old } = s.store.snapshot();
    expect(() => InMemoryStore.fromSnapshot(old)).not.toThrow();
  });
});

describe("usar objetos fuera de combate", () => {
  const hurt = (s: ReturnType<typeof setup>) => {
    const c = s.store.creaturesOf("p1")[0]!;
    s.store.saveCreature({ ...c, hp: 1 });
    return c.id;
  };

  it("el Bálsamo cura según su fracción, consume una unidad y se registra", () => {
    const s = setup();
    const id = hurt(s);
    const before = s.player().items["balsamo"]!;
    const r = s.ok("inventory.use", { itemId: "balsamo", creatureId: id });
    expect(r.hp).toBe(1 + r.healed);
    expect(r.healed).toBe(Math.min(r.maxHp - 1, Math.floor(r.maxHp * 0.4)));
    expect(s.player().items["balsamo"]).toBe(before - 1);
    expect(s.ok("inventory.ledger", { limit: 1 })[0]!.reason).toBe("item_use");
  });

  it("valida objeto, propiedad, vida llena, existencias y combate activo", () => {
    const s = setup();
    const id = s.store.creaturesOf("p1")[0]!.id;
    expect(s.code(s.call("inventory.use", { itemId: "balsamo", creatureId: id }))).toBe("INVALID_ACTION"); // vida llena
    hurt(s);
    expect(s.code(s.call("inventory.use", { itemId: "sello-basico", creatureId: id }))).toBe("INVALID_ACTION");
    expect(s.code(s.call("inventory.use", { itemId: "piedra-lunar", creatureId: id }))).toBe("INVALID_ACTION");
    s.ok("player.chooseStarter", { speciesId: "zumbit" }, "p2");
    const theirs = s.store.creaturesOf("p2")[0]!;
    s.store.saveCreature({ ...theirs, hp: 1 });
    expect(s.code(s.call("inventory.use", { itemId: "balsamo", creatureId: theirs.id }))).toBe("NOT_FOUND");
    s.server.inventory.apply(s.player(), [{ kind: "item", itemId: "balsamo", delta: -s.player().items["balsamo"]! }], "item_use");
    expect(s.code(s.call("inventory.use", { itemId: "balsamo", creatureId: id }))).toBe("ITEM_MISSING");
  });

  it("no se puede usar durante un combate", () => {
    const s = setup();
    const id = hurt(s);
    const c = s.server.ctx.factory.create({ speciesId: "zumbit", level: 5, ownerId: "p1", origin: "gift" }, new Rng(1));
    s.store.saveCreature(c);
    s.server.collection.place("p1", c.id);
    let wild = null;
    for (let i = 0; i < 50 && !wild; i++) wild = s.ok("encounter.spawn", { region: "brezal", table: "brezal-prado" });
    s.ok("battle.startWild", { wildId: wild!.wildId });
    expect(s.code(s.call("inventory.use", { itemId: "balsamo", creatureId: id }))).toBe("IN_BATTLE");
  });
});
