import { buildGameData, defaultGameData, rawGameData } from "@aetherbound/game-data";
import { describe, expect, it } from "vitest";
import {
  Rng,
  battleStart,
  computeDamage,
  computeStats,
  forcedSwitch,
  greedyAi,
  hitChance,
  randomAi,
  resolveTurn,
  seasonReset,
  simulateBattle,
  swissPairings,
  swissRounds,
  toBattleCreature,
  turnOrder,
  updateGlicko,
  weightedAi,
  type BattleCreature,
  type BattleData,
  type BattleSide,
  type CombatConfig,
  type StatBlock,
} from "../src/index.js";

const data = defaultGameData();
const zero: StatBlock = { hp: 0, atk: 0, def: 0, pow: 0, res: 0, spd: 0 };
const bd = (over: Partial<BattleData> = {}): BattleData => ({
  abilities: data.abilities, elements: data.elements, elementRules: data.elementRules, passives: data.passives, synergies: data.synergies, config: data.combat, ...over,
});
const make = (uid: string, speciesId: string, level: number, abilities: string[], passive: string | null = null): BattleCreature => {
  const s = data.species.get(speciesId)!;
  const stats = computeStats(s.baseStats, level, zero, undefined);
  return toBattleCreature({ uid, speciesId, name: s.name, level, elements: s.elements, stats, hp: stats.hp, abilities, passive }, data.combat);
};
const sides = (...teams: BattleCreature[][]): [BattleSide, BattleSide] => [
  { creatures: teams[0]!, active: 0, resonance: null },
  { creatures: teams[1]!, active: 0, resonance: null },
];

describe("orden de turnos", () => {
  it("cambios antes que habilidades, prioridad antes que velocidad", () => {
    const slow = make("a", "tallux", 20, ["sombra-furtiva", "lanzarrocas"]);
    const fast = make("b", "zumbit", 20, ["chispazo"]);
    const s = sides([slow, make("c", "nubri", 20, ["burbuja"])], [fast]);
    expect(turnOrder(s, [{ kind: "ability", abilityId: "lanzarrocas" }, { kind: "ability", abilityId: "chispazo" }], bd(), new Rng(1))).toEqual([1, 0]);
    expect(turnOrder(s, [{ kind: "ability", abilityId: "sombra-furtiva" }, { kind: "ability", abilityId: "chispazo" }], bd(), new Rng(1))).toEqual([0, 1]);
    expect(turnOrder(s, [{ kind: "switch", index: 1 }, { kind: "ability", abilityId: "chispazo" }], bd(), new Rng(1))).toEqual([0, 1]);
  });

  it("la parálisis reduce la Velocidad efectiva", () => {
    const a = make("a", "zumbit", 20, ["chispazo"]);
    const b = make("b", "zumbit", 20, ["chispazo"]);
    a.status = { kind: "paralysis", turns: 0 };
    expect(turnOrder(sides([a], [b]), [{ kind: "ability", abilityId: "chispazo" }, { kind: "ability", abilityId: "chispazo" }], bd(), new Rng(2))).toEqual([1, 0]);
  });
});

describe("daño configurable", () => {
  const atk = make("a", "tallux", 30, ["lanzarrocas"]);
  const def = make("b", "zumbit", 30, ["chispazo"]);
  const rock = data.abilities.get("lanzarrocas")!;
  const fixedVariance = (cfg: CombatConfig): CombatConfig => ({ ...cfg, damage: { ...cfg.damage, varianceMin: 1, varianceMax: 1 }, critical: { ...cfg.critical, chance: 0 } });

  it("las fórmulas salen de la configuración (cambiar el divisor cambia el daño)", () => {
    const base = computeDamage(atk, def, rock, bd({ config: fixedVariance(data.combat) }), new Rng(1)).amount;
    const halved = computeDamage(atk, def, rock, bd({ config: { ...fixedVariance(data.combat), damage: { ...fixedVariance(data.combat).damage, divisor: 100 } } }), new Rng(1)).amount;
    expect(halved).toBeLessThan(base);
    expect(halved).toBeGreaterThanOrEqual(Math.floor(base / 2) - 2);
  });

  it("la ventaja elemental y los críticos multiplican según los datos", () => {
    const cfg = fixedVariance(data.combat);
    const neutral = computeDamage(atk, make("n", "brotin", 30, ["latigo-cepa"]), rock, bd({ config: cfg }), new Rng(1));
    const strong = computeDamage(atk, def, rock, bd({ config: cfg }), new Rng(1));
    expect(strong.eff).toBe(1.5);
    expect(neutral.eff).toBeLessThan(1);
    const alwaysCrit = { ...cfg, critical: { chance: 1, multiplier: 2 } };
    const crit = computeDamage(atk, def, rock, bd({ config: alwaysCrit }), new Rng(1));
    expect(crit.crit).toBe(true);
    expect(crit.amount).toBeGreaterThanOrEqual(strong.amount * 2 - 1);
  });

  it("la quemadura reduce el daño físico según la configuración", () => {
    const cfg = fixedVariance(data.combat);
    const normal = computeDamage(atk, def, rock, bd({ config: cfg }), new Rng(1)).amount;
    const burnt = { ...atk, status: { kind: "burn" as const, turns: 0 } };
    expect(computeDamage(burnt, def, rock, bd({ config: cfg }), new Rng(1)).amount).toBeLessThan(normal);
  });
});

describe("precisión y evasión", () => {
  const rock = data.abilities.get("lanzarrocas")!; // 95 %
  it("la evasión del defensor y la precisión del atacante se compensan", () => {
    const a = make("a", "tallux", 10, ["lanzarrocas"]);
    const d = make("d", "zumbit", 10, ["chispazo"]);
    expect(hitChance(a, d, rock, data.combat)).toBeCloseTo(0.95);
    d.stages.eva = { value: 1, turns: 3 };
    expect(hitChance(a, d, rock, data.combat)).toBeCloseTo(0.95 * 0.75);
    a.stages.acc = { value: 1, turns: 3 };
    expect(hitChance(a, d, rock, data.combat)).toBeCloseTo(0.95);
  });

  it("evadir produce un fallo marcado como evadido", () => {
    const a = make("a", "tallux", 10, ["lanzarrocas"]);
    const d = make("d", "zumbit", 10, ["chispazo"]);
    d.stages.eva = { value: 3, turns: 3 };
    let evaded = 0;
    for (let seed = 0; seed < 60; seed++) {
      const ev = resolveTurn(sides([{ ...a, stages: {} }], [{ ...d, hp: d.stats.hp, stages: { eva: { value: 3, turns: 3 } } }]), [{ kind: "ability", abilityId: "lanzarrocas" }, { kind: "none" }], bd(), new Rng(seed));
      if (ev.some((e) => e.t === "miss" && e.evaded)) evaded++;
    }
    expect(evaded).toBeGreaterThan(20); // ~47 % de fallos esperados
  });
});

describe("estados, mejoras y Éter", () => {
  it("dormido no actúa; sin Éter no se puede usar la habilidad", () => {
    const a = make("a", "zumbit", 30, ["chispazo"]);
    a.status = { kind: "sleep", turns: 2 };
    expect(resolveTurn(sides([a], [make("b", "tallux", 30, ["lanzarrocas"])]), [{ kind: "ability", abilityId: "chispazo" }, { kind: "none" }], bd(), new Rng(1))).toContainEqual({ t: "cantMove", side: 0, reason: "sleep" });
    const c = make("c", "tallux", 30, ["avalancha"]); // cuesta 45, se empieza con 40
    expect(resolveTurn(sides([c], [make("d", "zumbit", 3, ["chispazo"])]), [{ kind: "ability", abilityId: "avalancha" }, { kind: "none" }], bd(), new Rng(1))).toContainEqual({ t: "cantMove", side: 0, reason: "noEther" });
    expect(c.ether).toBe(data.combat.ether.start + data.combat.ether.regen);
  });

  it("las mejoras tienen tope y duran los turnos configurados; se pierden al cambiar", () => {
    const a = make("a", "tallux", 20, ["coraza"]);
    const s = sides([a, make("z", "zumbit", 20, ["chispazo"])], [make("b", "zumbit", 20, ["chispazo"])]);
    for (let i = 0; i < 3; i++) {
      a.ether = 100;
      resolveTurn(s, [{ kind: "ability", abilityId: "coraza" }, { kind: "none" }], bd(), new Rng(i));
    }
    expect(a.stages.def?.value).toBe(data.combat.stages.max);
    resolveTurn(s, [{ kind: "switch", index: 1 }, { kind: "none" }], bd(), new Rng(9));
    expect(a.stages).toEqual({});
  });

  it("el veneno hace daño creciente", () => {
    const a = make("a", "tallux", 30, ["lanzarrocas"]);
    a.status = { kind: "poison", turns: 1 };
    const s = sides([a], [make("b", "zumbit", 30, ["chispazo"])]);
    const dmg = [0, 1, 2].map((i) => resolveTurn(s, [{ kind: "none" }, { kind: "none" }], bd(), new Rng(i)).find((e) => e.t === "statusDamage")!);
    expect(dmg[1]!.t === "statusDamage" && dmg[0]!.t === "statusDamage" && dmg[1]!.amount > dmg[0]!.amount).toBe(true);
  });
});

describe("habilidades pasivas", () => {
  const cfg: CombatConfig = { ...data.combat, damage: { ...data.combat.damage, varianceMin: 1, varianceMax: 1 }, critical: { chance: 0, multiplier: 1.5 } };
  it("Coraza Pétrea reduce el daño físico recibido", () => {
    const atk = make("a", "chispel", 30, ["zarpazo-igneo"]);
    const plain = computeDamage(atk, make("d", "tallux", 30, []), data.abilities.get("zarpazo-igneo")!, bd({ config: cfg }), new Rng(1));
    const armored = computeDamage(atk, make("d", "tallux", 30, [], "coraza-petrea"), data.abilities.get("zarpazo-igneo")!, bd({ config: cfg }), new Rng(1));
    expect(armored.amount).toBeLessThan(plain.amount);
    expect(armored.passives).toContainEqual({ side: "defender", id: "coraza-petrea" });
  });

  it("Brasa Interior solo se activa con poca vida", () => {
    const atk = make("a", "chispel", 30, ["ascua"], "brasa-interior");
    const ascua = data.abilities.get("ascua")!;
    const full = computeDamage(atk, make("d", "brotin", 30, []), ascua, bd({ config: cfg }), new Rng(1));
    atk.hp = Math.floor(atk.stats.hp * 0.2);
    const low = computeDamage(atk, make("d", "brotin", 30, []), ascua, bd({ config: cfg }), new Rng(1));
    expect(low.amount).toBeGreaterThan(full.amount);
  });

  it("inmunidad a estados, efecto al entrar y curación por turno", () => {
    const wet = make("w", "nubri", 20, ["burbuja"], "pelaje-humedo");
    const fire = make("f", "chispel", 20, ["llamarada"]);
    fire.ether = 100;
    let immune = false;
    for (let seed = 0; seed < 40 && !immune; seed++) {
      wet.hp = wet.stats.hp;
      immune = resolveTurn(sides([fire], [wet]), [{ kind: "ability", abilityId: "llamarada" }, { kind: "none" }], bd(), new Rng(seed)).some((e) => e.t === "immune");
      fire.ether = 100;
    }
    expect(immune).toBe(true);
    expect(wet.status).toBeNull();

    const glare = make("g", "escarchin", 20, ["escarcha"], "mirada-glacial");
    const foe = make("x", "zumbit", 20, ["chispazo"]);
    const ev = battleStart(sides([glare], [foe]), bd());
    expect(ev).toContainEqual({ t: "passive", side: 0, passiveId: "mirada-glacial", name: "Mirada Glacial" });
    expect(foe.stages.spd?.value).toBe(-1);

    const plant = make("p", "brotin", 20, ["latigo-cepa"], "fotosintesis");
    plant.hp = 10;
    resolveTurn(sides([plant], [make("q", "tallux", 2, ["coraza"])]), [{ kind: "none" }, { kind: "none" }], bd(), new Rng(1));
    expect(plant.hp).toBeGreaterThan(10);
  });

  it("Carga Estática puede paralizar a quien golpea físicamente", () => {
    let paralyzed = 0;
    for (let seed = 0; seed < 60; seed++) {
      const atk = make("a", "tallux", 30, ["lanzarrocas"]);
      const s = sides([atk], [make("z", "zumbit", 40, ["chispazo"], "carga-estatica")]);
      resolveTurn(s, [{ kind: "ability", abilityId: "lanzarrocas" }, { kind: "none" }], bd(), new Rng(seed));
      if (atk.status?.kind === "paralysis") paralyzed++;
    }
    expect(paralyzed).toBeGreaterThan(5);
    expect(paralyzed).toBeLessThan(35);
  });

  it("Conductor regenera Éter extra", () => {
    const a = make("a", "zumbit", 20, ["chispazo"], "conductor");
    resolveTurn(sides([a], [make("b", "tallux", 20, ["coraza"])]), [{ kind: "none" }, { kind: "none" }], bd(), new Rng(1));
    expect(a.ether).toBe(data.combat.ether.start + data.combat.ether.regen + 5);
  });
});

describe("sinergias de Resonancia", () => {
  it("Marea seguida de Volt del mismo bando activa Electrocución y consume la Resonancia", () => {
    const water = make("w", "nubri", 25, ["burbuja"]);
    const volt = make("v", "zumbit", 25, ["chispazo"]);
    const target = make("t", "monolarch", 40, ["coraza"]);
    const s = sides([water, volt], [target]);
    const t1 = resolveTurn(s, [{ kind: "ability", abilityId: "burbuja" }, { kind: "none" }], bd(), new Rng(1));
    expect(t1).toContainEqual({ t: "resonance", side: 0, element: "marea" });
    resolveTurn(s, [{ kind: "switch", index: 1 }, { kind: "none" }], bd(), new Rng(2));
    const t3 = resolveTurn(s, [{ kind: "ability", abilityId: "chispazo" }, { kind: "none" }], bd(), new Rng(3));
    expect(t3).toContainEqual({ t: "combo", side: 0, synergyId: "electrocucion", name: "Electrocución" });
    expect(s[0].resonance).toBeNull();
  });

  it("la Resonancia caduca tras los turnos configurados", () => {
    const water = make("w", "nubri", 25, ["burbuja", "marea-calma"]);
    const s = sides([water], [make("t", "monolarch", 40, ["coraza"])]);
    resolveTurn(s, [{ kind: "ability", abilityId: "burbuja" }, { kind: "none" }], bd(), new Rng(1));
    for (let i = 0; i < data.combat.resonance.turns; i++) resolveTurn(s, [{ kind: "none" }, { kind: "none" }], bd(), new Rng(i + 2));
    expect(s[0].resonance).toBeNull();
  });

  it("el combo aplica su multiplicador de daño", () => {
    const cfg: CombatConfig = { ...data.combat, damage: { ...data.combat.damage, varianceMin: 1, varianceMax: 1 }, critical: { chance: 0, multiplier: 1.5 } };
    const volt = make("v", "zumbit", 25, ["chispazo"]);
    const target = make("t", "monolarch", 40, []);
    const chispazo = data.abilities.get("chispazo")!;
    const combo = data.synergies.find((x) => x.id === "electrocucion")!;
    const plain = computeDamage(volt, target, chispazo, bd({ config: cfg }), new Rng(1)).amount;
    const boosted = computeDamage(volt, target, chispazo, bd({ config: cfg }), new Rng(1), combo).amount;
    expect(boosted).toBeGreaterThan(plain);
  });
});

describe("IA y simulación", () => {
  it("la IA salvaje solo usa habilidades pagables", () => {
    const w = make("w", "zumbit", 40, ["rayo-tormenta", "chispazo"]);
    w.ether = 10;
    const s = sides([w], [make("f", "tallux", 5, ["lanzarrocas"])]);
    for (let i = 0; i < 30; i++) expect(weightedAi(s[0], s[1], bd(), new Rng(i))).toEqual({ kind: "ability", abilityId: "chispazo" });
  });

  it("la IA voraz elige la habilidad con ventaja y cambia ante un emparejamiento malo", () => {
    const n = make("n", "nubri", 20, ["burbuja", "marea-calma"]);
    const s = sides([n], [make("c", "chispel", 20, ["ascua"])]);
    expect(greedyAi(s[0], s[1], bd(), new Rng(1))).toEqual({ kind: "ability", abilityId: "burbuja" });
    const weak = make("z", "zumbit", 20, ["chispazo"]);
    const strong = make("t", "tallux", 20, ["lanzarrocas"]);
    const s2 = sides([weak, strong], [make("v", "escarchin", 20, ["escarcha"])]);
    // Zumbit (Volt) contra Escarcha es neutral; Tallux tiene la misma situación: no debe cambiar sin ventaja clara.
    expect(greedyAi(s2[0], s2[1], bd(), new Rng(1)).kind).toBe("ability");
  });

  it("simula combates completos de forma determinista y siempre terminan", () => {
    const team = () => [make("a", "tallux", 20, ["lanzarrocas", "coraza"]), make("b", "zumbit", 20, ["chispazo", "rafaga"])];
    const foes = () => [make("c", "nubri", 20, ["burbuja", "marea-calma"]), make("d", "chispel", 20, ["ascua", "zarpazo-igneo"])];
    const r1 = simulateBattle(sides(team(), foes()), bd(), new Rng(5), [greedyAi, weightedAi]);
    const r2 = simulateBattle(sides(team(), foes()), bd(), new Rng(5), [greedyAi, weightedAi]);
    expect(r1).toEqual(r2);
    expect(r1.winner).not.toBeNull();
    expect(r1.turns).toBeLessThan(data.combat.maxTurns);
  });

  it("un equipo de nivel muy superior gana casi siempre (cordura del balance)", () => {
    let wins = 0;
    for (let seed = 0; seed < 50; seed++) {
      const r = simulateBattle(sides([make("a", "tallux", 40, ["lanzarrocas", "garra-ferrea"])], [make("b", "tallux", 15, ["lanzarrocas", "garra-ferrea"])]), bd(), new Rng(seed), [randomAi, randomAi]);
      if (r.winner === 0) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(48);
  });

  it("forcedSwitch activa la pasiva de entrada", () => {
    const fainted = make("a", "tallux", 10, ["lanzarrocas"]);
    fainted.hp = 0;
    const s = sides([fainted, make("b", "nocthel", 10, ["destello"], "alas-silenciosas")], [make("c", "zumbit", 10, ["chispazo"])]);
    const ev = forcedSwitch(s, 0, 1, bd());
    expect(ev.map((e) => e.t)).toEqual(["switch", "passive", "stat"]);
  });
});

describe("competitivo: Glicko-2 y suizo", () => {
  it("reproduce el ejemplo del artículo de Glickman", () => {
    const r = updateGlicko({ rating: 1500, rd: 200, volatility: 0.06 }, [
      { opponent: { rating: 1400, rd: 30, volatility: 0.06 }, score: 1 },
      { opponent: { rating: 1550, rd: 100, volatility: 0.06 }, score: 0 },
      { opponent: { rating: 1700, rd: 300, volatility: 0.06 }, score: 0 },
    ]);
    expect(r.rating).toBeCloseTo(1464.06, 1);
    expect(r.rd).toBeCloseTo(151.52, 1);
    expect(r.volatility).toBeCloseTo(0.05999, 4);
  });

  it("ganar sube la calificación y el reinicio de temporada la acerca a la media", () => {
    const base = { rating: 1500, rd: 350, volatility: 0.06 };
    const win = updateGlicko(base, [{ opponent: base, score: 1 }]);
    expect(win.rating).toBeGreaterThan(1500);
    expect(win.rd).toBeLessThan(350);
    expect(seasonReset({ rating: 1900, rd: 60, volatility: 0.06 }, 1500, 0.5, 200)).toEqual({ rating: 1700, rd: 200, volatility: 0.06 });
  });

  it("los emparejamientos suizos evitan revanchas y dan descanso al último", () => {
    const e = (id: string, points: number, opponents: string[] = []) => ({ id, points, rating: 1500, opponents, hadBye: false });
    const r = swissPairings([e("a", 3, ["b"]), e("b", 3, ["a"]), e("c", 0, ["d"]), e("d", 0, ["c"]), e("e", 0)]);
    expect(r.bye).toBe("e");
    for (const [x, y] of r.pairs) expect([["a", "b"], ["b", "a"], ["c", "d"], ["d", "c"]]).not.toContainEqual([x, y]);
    expect(swissRounds(8)).toBe(3);
    expect(swissRounds(9)).toBe(4);
  });
});

describe("validación de los datos de combate", () => {
  it("rechaza fórmulas y sinergias inválidas", () => {
    expect(() => buildGameData({ ...rawGameData, combat: { ...rawGameData.combat, damage: { ...rawGameData.combat.damage, divisor: 0 } } })).toThrow(/fórmula de daño/);
    expect(() => buildGameData({ ...rawGameData, synergies: [...rawGameData.synergies, { ...rawGameData.synergies[0]!, id: "otra" }] })).toThrow(/duplicado/);
    expect(() => buildGameData({ ...rawGameData, species: rawGameData.species.map((s, i) => (i === 0 ? { ...s, passives: ["nada"] } : s)) })).toThrow(/pasiva "nada"/);
  });
});
