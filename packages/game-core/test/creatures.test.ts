import { defaultGameData } from "@aetherbound/game-data";
import { describe, expect, it } from "vitest";
import {
  Rng,
  captureChance,
  computeStats,
  conditionsMet,
  effectiveness,
  evolutionBlockers,
  levelForXp,
  rollCapture,
  sealMultiplier,
  syncMultiplier,
  xpForLevel,
  type CreatureInstance,
  type StatBlock,
} from "../src/index.js";

const data = defaultGameData();
const zero: StatBlock = { hp: 0, atk: 0, def: 0, pow: 0, res: 0, spd: 0 };
const five: StatBlock = { hp: 5, atk: 5, def: 5, pow: 5, res: 5, spd: 5 };

describe("elementos", () => {
  const eff = (a: string, d: string[]) => effectiveness(a, d, data.elements, data.elementRules);
  it("ventaja, resistencia y neutro", () => {
    expect(eff("igneo", ["flora"])).toBe(1.5);
    expect(eff("igneo", ["marea"])).toBe(0.67);
    expect(eff("igneo", ["volt"])).toBe(1);
  });
  it("doble tipo con tope ×2 y suelo 0,45 (sin inmunidades)", () => {
    expect(eff("volt", ["marea", "viento"])).toBe(2);
    expect(eff("igneo", ["marea", "roca"])).toBe(0.45);
    expect(eff("marea", ["roca", "metal"])).toBe(1.5);
  });
});

describe("estadísticas", () => {
  const tallux = data.species.get("tallux")!;
  it("crecen con el nivel y el potencial", () => {
    const l5 = computeStats(tallux.baseStats, 5, zero, undefined);
    const l50 = computeStats(tallux.baseStats, 50, zero, undefined);
    const l50p = computeStats(tallux.baseStats, 50, five, undefined);
    expect(l50.def).toBeGreaterThan(l5.def);
    expect(l50p.def / l50.def).toBeCloseTo(1.1, 1);
  });
  it("la naturaleza aplica +10 % / −10 %", () => {
    const neutral = computeStats(tallux.baseStats, 50, zero, data.natures.get("seria"));
    const firme = computeStats(tallux.baseStats, 50, zero, data.natures.get("firme"));
    expect(firme.atk / neutral.atk).toBeCloseTo(1.1, 1);
    expect(firme.pow / neutral.pow).toBeCloseTo(0.9, 1);
    expect(firme.hp).toBe(neutral.hp);
  });
  it("la senda modifica las stats", () => {
    const base = computeStats(tallux.baseStats, 40, zero, undefined);
    const guard = computeStats(tallux.baseStats, 40, zero, undefined, data.paths.get("guardian"));
    expect(guard.def).toBeGreaterThan(base.def);
    expect(guard.spd).toBeLessThan(base.spd);
  });
});

describe("experiencia y niveles", () => {
  const rules = data.progression;
  it("la curva es creciente y levelForXp es su inversa", () => {
    for (let l = 2; l <= rules.levelCap; l++) {
      expect(xpForLevel(l, "medium", rules)).toBeGreaterThan(xpForLevel(l - 1, "medium", rules));
      expect(levelForXp(xpForLevel(l, "medium", rules), "medium", rules)).toBe(l);
      expect(levelForXp(xpForLevel(l, "medium", rules) - 1, "medium", rules)).toBe(l - 1);
    }
  });
  it("respeta el nivel máximo", () => {
    expect(levelForXp(10 ** 9, "fast", rules)).toBe(rules.levelCap);
  });
});

describe("captura", () => {
  const base = { catchBase: 0.4, hp: 100, maxHp: 100, status: null, sealMultiplier: 1, syncMultiplier: 1, failedAttempts: 0 } as const;
  it("menos vida, estados y mejores sellos aumentan la probabilidad", () => {
    const full = captureChance(base);
    expect(full).toBeCloseTo(0.2);
    expect(captureChance({ ...base, hp: 10 })).toBeGreaterThan(full);
    expect(captureChance({ ...base, status: "sleep" })).toBeCloseTo(full * 2);
    expect(captureChance({ ...base, sealMultiplier: 1.5 })).toBeCloseTo(full * 1.5);
  });
  it("se limita a [0, 0,98] y la bonificación por intentos no pasa de +25 %", () => {
    expect(captureChance({ ...base, hp: 1, sealMultiplier: 10 })).toBe(0.98);
    expect(captureChance({ ...base, failedAttempts: 50 })).toBeCloseTo(0.2 * 1.25);
  });
  it("Sintonía: perfecto ×1,5, sin pulsaciones ×0,8", () => {
    expect(syncMultiplier([700, 1300, 1900], [705, 1290, 1910])).toBeCloseTo(1.5);
    expect(syncMultiplier([700, 1300, 1900], [])).toBeCloseTo(0.8);
    expect(syncMultiplier([700], [850])).toBeCloseTo(0.8 + 0.7 * 0.6);
  });
  it("los bonos de sello dependen del objetivo y del mundo", () => {
    const night = data.items.get("sello-nocturno")!;
    const tide = data.items.get("sello-marea")!;
    expect(sealMultiplier(night, ["roca"], { timeOfDay: "night", weather: "clear" })).toBe(2.5);
    expect(sealMultiplier(night, ["roca"], { timeOfDay: "day", weather: "clear" })).toBe(1);
    expect(sealMultiplier(tide, ["marea"], { timeOfDay: "day", weather: "rain" })).toBe(2.5);
    expect(sealMultiplier(tide, ["volt"], { timeOfDay: "day", weather: "rain" })).toBe(1);
  });
  it("rollCapture acierta con la frecuencia esperada", () => {
    const rng = new Rng(42);
    let ok = 0;
    for (let i = 0; i < 20000; i++) if (rollCapture(0.3, () => rng.next()).success) ok++;
    expect(ok / 20000).toBeCloseTo(0.3, 1);
  });
});

describe("condiciones y evolución", () => {
  it("las condiciones vacías no restringen", () => {
    expect(conditionsMet(undefined, { timeOfDay: "day", weather: "clear" })).toBe(true);
    expect(conditionsMet({ timeOfDay: ["night"] }, { timeOfDay: "day", weather: "clear" })).toBe(false);
  });
  it("informa de cada requisito pendiente", () => {
    const c = { level: 10, bond: 0 } as CreatureInstance;
    const ctx = { timeOfDay: "day", weather: "clear", heldItems: new Set<string>() } as const;
    expect(evolutionBlockers(c, { to: "x", minLevel: 16 }, ctx)).toEqual(["level"]);
    expect(evolutionBlockers(c, { to: "x", item: "piedra-lunar", conditions: { timeOfDay: ["night"] } }, ctx)).toEqual(["item", "conditions"]);
    expect(evolutionBlockers({ ...c, bond: 3 }, { to: "x", minLevel: 5, minBond: 3 }, ctx)).toEqual([]);
  });
});
