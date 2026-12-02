import { defaultGameData } from "@aetherbound/game-data";
import { describe, expect, it } from "vitest";
import { runBalance, toMarkdown } from "./simulate";

describe("simulador de balance", () => {
  it("ejecuta combates por grupo, es determinista y genera el informe", () => {
    const data = defaultGameData();
    const opts = { level: 30, battles: 6, ai: "greedy", seed: 3, out: null };
    const a = runBalance(data, opts);
    const b = runBalance(data, opts);
    expect(a.totalBattles).toBeGreaterThan(0);
    expect(a.species.length).toBe(data.species.size);
    expect(a.species.map((s) => s.winRate)).toEqual(b.species.map((s) => s.winRate));
    for (const s of a.species) expect(s.wins + s.losses + s.draws).toBeGreaterThan(0);
    expect(toMarkdown(a, data)).toContain("# Informe de balance");
  });
});
