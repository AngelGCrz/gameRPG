/**
 * Simulador de balance: miles de combates con el mismo motor que el servidor,
 * sin cliente gráfico. Uso:
 *
 *   npm run sim -- [--level 50] [--battles 200] [--ai greedy|weighted|random] [--seed 1] [--out reports/balance.md]
 *
 * Condiciones como en el PvP clasificatorio: nivel fijo, potencial máximo,
 * naturaleza neutra, las 4 habilidades más recientes y una pasiva al azar.
 * Las criaturas se comparan dentro de su grupo: todas las formas finales
 * (sin evolución posible, incluidas las de una sola etapa) entre sí, y las
 * formas que aún evolucionan por etapa (básica, intermedia).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  Rng,
  STAT_KEYS,
  computeStats,
  effectiveness,
  greedyAi,
  initialMoves,
  randomAi,
  simulateBattle,
  statTotal,
  toBattleCreature,
  weightedAi,
  type BattleAi,
  type BattleData,
  type BattleSide,
  type SpeciesDef,
  type StatBlock,
} from "@aetherbound/game-core";
import { defaultGameData, type GameData } from "@aetherbound/game-data";

interface Options {
  level: number;
  battles: number;
  ai: string;
  seed: number;
  out: string | null;
}

function parseArgs(argv: string[]): Options {
  const get = (name: string, fallback: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 && argv[i + 1] ? argv[i + 1]! : fallback;
  };
  return { level: Number(get("level", "50")), battles: Number(get("battles", "200")), ai: get("ai", "greedy"), seed: Number(get("seed", "1")), out: argv.includes("--out") ? get("out", "reports/balance.md") : null };
}

const MAX: StatBlock = Object.fromEntries(STAT_KEYS.map((k) => [k, 5])) as unknown as StatBlock;

export interface SpeciesReport {
  readonly id: string;
  readonly name: string;
  readonly stage: number;
  readonly bst: number;
  readonly wins: number;
  readonly losses: number;
  readonly draws: number;
  readonly winRate: number;
  readonly avgTurns: number;
}

export interface BalanceReport {
  readonly options: Options;
  readonly species: SpeciesReport[];
  readonly matchups: Record<string, Record<string, number>>;
  readonly abilities: { id: string; name: string; uses: number; avgDamage: number; misses: number }[];
  readonly synergies: { id: string; name: string; triggers: number }[];
  readonly passives: { id: string; name: string; triggers: number }[];
  readonly crits: number;
  readonly totalBattles: number;
  readonly warnings: string[];
}

/** Grupo de comparación: 0 = forma final; 1, 2… = etapa de las formas que aún evolucionan. */
function stageOf(data: GameData, id: string): number {
  if (data.species.get(id)!.evolutions.length === 0) return 0;
  let stage = 1;
  let cur = id;
  while (data.preEvolution.has(cur)) {
    cur = data.preEvolution.get(cur)!;
    stage++;
  }
  return stage;
}

export function runBalance(data: GameData, options: Options): BalanceReport {
  const battleData: BattleData = { abilities: data.abilities, elements: data.elements, elementRules: data.elementRules, passives: data.passives, synergies: data.synergies, config: data.combat };
  const ai: BattleAi = options.ai === "random" ? randomAi : options.ai === "weighted" ? weightedAi : greedyAi;
  const rng = new Rng(options.seed);
  const neutral = [...data.natures.values()].find((n) => n.up === null);
  const make = (s: SpeciesDef) => {
    const stats = computeStats(s.baseStats, options.level, MAX, neutral);
    return toBattleCreature(
      { uid: s.id, speciesId: s.id, name: s.name, level: options.level, elements: s.elements, stats, hp: stats.hp, abilities: initialMoves(s, options.level).equipped, passive: rng.pick(s.passives) },
      data.combat,
    );
  };
  const species = [...data.species.values()];
  const byStage = new Map<number, SpeciesDef[]>();
  for (const s of species) {
    const st = stageOf(data, s.id);
    byStage.set(st, [...(byStage.get(st) ?? []), s]);
  }

  const record = new Map(species.map((s) => [s.id, { wins: 0, losses: 0, draws: 0, turns: 0, battles: 0 }]));
  const matchups: Record<string, Record<string, number>> = {};
  const abilityStats = new Map<string, { uses: number; damage: number; hits: number; misses: number }>();
  const synergyCount = new Map<string, number>();
  const passiveCount = new Map<string, number>();
  let crits = 0;
  let total = 0;

  for (const group of byStage.values()) {
    for (const a of group) {
      for (const b of group) {
        if (a.id >= b.id) continue;
        let aWins = 0;
        for (let i = 0; i < options.battles; i++) {
          // Alterna quién es el bando 0 para neutralizar empates de velocidad.
          const flip = i % 2 === 1;
          const sides: [BattleSide, BattleSide] = [
            { creatures: [make(flip ? b : a)], active: 0, resonance: null },
            { creatures: [make(flip ? a : b)], active: 0, resonance: null },
          ];
          const r = simulateBattle(sides, battleData, rng, [ai, ai]);
          total++;
          const winnerId = r.winner === null ? null : (r.winner === 0) !== flip ? a.id : b.id;
          for (const id of [a.id, b.id]) {
            const rec = record.get(id)!;
            rec.battles++;
            rec.turns += r.turns;
            if (winnerId === null) rec.draws++;
            else if (winnerId === id) rec.wins++;
            else rec.losses++;
          }
          if (winnerId === a.id) aWins++;
          let lastAbility: string | null = null;
          for (const e of r.events) {
            if (e.t === "ability") {
              lastAbility = e.abilityId;
              const st = abilityStats.get(e.abilityId) ?? { uses: 0, damage: 0, hits: 0, misses: 0 };
              st.uses++;
              abilityStats.set(e.abilityId, st);
            } else if (e.t === "damage" && lastAbility) {
              const st = abilityStats.get(lastAbility)!;
              st.damage += e.amount;
              st.hits++;
              if (e.crit) crits++;
            } else if (e.t === "miss" && lastAbility) abilityStats.get(lastAbility)!.misses++;
            else if (e.t === "combo") synergyCount.set(e.synergyId, (synergyCount.get(e.synergyId) ?? 0) + 1);
            else if (e.t === "passive") passiveCount.set(e.passiveId, (passiveCount.get(e.passiveId) ?? 0) + 1);
          }
        }
        (matchups[a.id] ??= {})[b.id] = aWins / options.battles;
        (matchups[b.id] ??= {})[a.id] = 1 - aWins / options.battles;
      }
    }
  }

  const reports: SpeciesReport[] = species
    .map((s) => {
      const r = record.get(s.id)!;
      const decided = r.wins + r.losses;
      return { id: s.id, name: s.name, stage: stageOf(data, s.id), bst: statTotal(s.baseStats), wins: r.wins, losses: r.losses, draws: r.draws, winRate: decided ? r.wins / decided : 0.5, avgTurns: r.battles ? r.turns / r.battles : 0 };
    })
    .sort((x, y) => (x.stage || 9) - (y.stage || 9) || y.winRate - x.winRate);

  const warnings: string[] = [];
  for (const r of reports) {
    if (r.wins + r.losses === 0) continue;
    if (r.winRate > 0.62) warnings.push(`${r.name} (forma ${groupName(r.stage)}) gana el ${pct(r.winRate)} de sus duelos: posible exceso de poder.`);
    if (r.winRate < 0.38) warnings.push(`${r.name} (forma ${groupName(r.stage)}) solo gana el ${pct(r.winRate)}: posiblemente débil.`);
  }
  for (const [a, row] of Object.entries(matchups)) {
    for (const [b, w] of Object.entries(row)) {
      const elA = data.species.get(a)!.elements;
      const elB = data.species.get(b)!.elements;
      const advantage = elA.some((e) => effectiveness(e, elB, data.elements, data.elementRules) > 1);
      if (w >= 0.95 && !advantage) warnings.push(`${data.species.get(a)!.name} gana el ${pct(w)} contra ${data.species.get(b)!.name} sin ventaja elemental.`);
    }
  }
  for (const ab of data.abilities.values()) if (!abilityStats.has(ab.id)) warnings.push(`La habilidad ${ab.name} no se usó en ningún combate simulado (nivel ${options.level}).`);

  return {
    options,
    species: reports,
    matchups,
    abilities: [...abilityStats.entries()]
      .map(([id, s]) => ({ id, name: data.abilities.get(id)!.name, uses: s.uses, avgDamage: s.hits ? s.damage / s.hits : 0, misses: s.misses }))
      .sort((x, y) => y.uses - x.uses),
    synergies: data.synergies.map((s) => ({ id: s.id, name: s.name, triggers: synergyCount.get(s.id) ?? 0 })),
    passives: [...data.passives.values()].map((p) => ({ id: p.id, name: p.name, triggers: passiveCount.get(p.id) ?? 0 })),
    crits,
    totalBattles: total,
    warnings,
  };
}

const pct = (x: number) => `${(x * 100).toFixed(0)} %`;
const groupName = (stage: number) => (stage === 0 ? "final" : stage === 1 ? "básica" : "intermedia");

export function toMarkdown(r: BalanceReport, data: GameData): string {
  const lines: string[] = [];
  lines.push(`# Informe de balance`, ``, `${r.totalBattles} combates · nivel ${r.options.level} · IA ${r.options.ai} · semilla ${r.options.seed} · potencial máximo, naturaleza neutra`, ``);
  lines.push(`## Avisos`, ``, ...(r.warnings.length ? r.warnings.map((w) => `- ${w}`) : ["- Ninguno."]), ``);
  lines.push(`## Especies (por grupo de comparación)`, ``, `| Grupo | Especie | Stats base | Victorias | Derrotas | Empates | % victorias | Turnos medios |`, `| --- | --- | --- | --- | --- | --- | --- | --- |`);
  for (const s of r.species) lines.push(`| ${groupName(s.stage)} | ${s.name} | ${s.bst} | ${s.wins} | ${s.losses} | ${s.draws} | ${pct(s.winRate)} | ${s.avgTurns.toFixed(1)} |`);
  lines.push(``, `## Emparejamientos (fila gana a columna)`, ``);
  const stages = [...new Set(r.species.map((s) => s.stage))];
  for (const st of stages) {
    const ids = r.species.filter((s) => s.stage === st).map((s) => s.id);
    if (ids.length < 2) continue;
    lines.push(`Formas ${groupName(st)}s:`, ``, `| | ${ids.map((i) => data.species.get(i)!.name).join(" | ")} |`, `| --- | ${ids.map(() => "---").join(" | ")} |`);
    for (const a of ids) lines.push(`| ${data.species.get(a)!.name} | ${ids.map((b) => (a === b ? "—" : pct(r.matchups[a]?.[b] ?? 0.5))).join(" | ")} |`);
    lines.push(``);
  }
  lines.push(`## Habilidades`, ``, `| Habilidad | Usos | Daño medio por impacto | Fallos |`, `| --- | --- | --- | --- |`);
  for (const a of r.abilities) lines.push(`| ${a.name} | ${a.uses} | ${a.avgDamage.toFixed(1)} | ${a.misses} |`);
  lines.push(``, `## Sinergias de Resonancia`, ``, `| Combo | Activaciones |`, `| --- | --- |`, ...r.synergies.map((s) => `| ${s.name} | ${s.triggers} |`));
  lines.push(``, `## Pasivas`, ``, `| Pasiva | Activaciones |`, `| --- | --- |`, ...r.passives.map((p) => `| ${p.name} | ${p.triggers} |`));
  lines.push(``, `Golpes críticos: ${r.crits}.`, ``);
  return lines.join("\n");
}

// Ejecución directa por línea de comandos.
if (process.argv[1]?.includes("simulate")) {
  const options = parseArgs(process.argv.slice(2));
  const data = defaultGameData();
  const started = Date.now();
  const report = runBalance(data, options);
  const md = toMarkdown(report, data);
  if (options.out) {
    mkdirSync(dirname(options.out), { recursive: true });
    writeFileSync(options.out, md);
    console.log(`Informe escrito en ${options.out}`);
  }
  console.log(`\n${report.totalBattles} combates en ${((Date.now() - started) / 1000).toFixed(1)} s\n`);
  for (const s of report.species) console.log(`${groupName(s.stage).padEnd(10)} ${s.name.padEnd(11)} ${pct(s.winRate).padStart(5)}  (${s.wins}-${s.losses}-${s.draws})  turnos ${s.avgTurns.toFixed(1)}`);
  console.log(`\nAvisos:\n${report.warnings.map((w) => `  - ${w}`).join("\n") || "  ninguno"}`);
}
