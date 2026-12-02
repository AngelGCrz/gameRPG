import { describe, expect, it } from "vitest";
import { buildGameData, defaultGameData, GameDataError, rawGameData } from "../src/index.js";

describe("game-data", () => {
  it("los datos del repositorio son válidos", () => {
    const data = defaultGameData();
    expect(data.species.size).toBeGreaterThanOrEqual(16);
    expect(data.preEvolution.get("monolarch")).toBe("basaltor");
  });

  it("detecta referencias rotas y las lista todas", () => {
    const broken = {
      ...rawGameData,
      species: rawGameData.species.map((s, i) => (i === 0 ? { ...s, rarity: "inexistente", learnset: [...s.learnset, { level: 3, ability: "nada" }] } : s)),
    };
    try {
      buildGameData(broken);
      expect.fail("debía lanzar");
    } catch (e) {
      expect(e).toBeInstanceOf(GameDataError);
      const problems = (e as GameDataError).problems.join("\n");
      expect(problems).toContain('rareza "inexistente"');
      expect(problems).toContain('habilidad "nada"');
    }
  });

  it("añadir una especie solo requiere datos", () => {
    const base = rawGameData.species[0]!;
    const data = buildGameData({ ...rawGameData, species: [...rawGameData.species, { ...base, id: "nueva", name: "Nueva", evolutions: [] }] });
    expect(data.species.get("nueva")?.name).toBe("Nueva");
  });

  it("rechaza tablas de encuentros con especies desconocidas", () => {
    const encounters = { ...rawGameData.encounters, tables: { x: { entries: [{ species: "fantasma", weight: 1, levels: [1, 2] as const }] } } };
    expect(() => buildGameData({ ...rawGameData, encounters })).toThrow(/fantasma/);
  });

  it("rechaza evoluciones sin requisito y objetos evolutivos inexistentes", () => {
    const species = rawGameData.species.map((s) => (s.id === "tallux" ? { ...s, evolutions: [{ to: "basaltor" }, { to: "basaltor", item: "sello-basico" }] } : s));
    expect(() => buildGameData({ ...rawGameData, species })).toThrow(/sin requisito[\s\S]*no es evolutivo/);
  });
});
