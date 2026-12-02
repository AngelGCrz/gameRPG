import { Rng, computeStats, STAT_KEYS, type StatBlock } from "@aetherbound/game-core";
import { buildGameData, defaultGameData, rawGameData } from "@aetherbound/game-data";
import { describe, expect, it } from "vitest";
import { GameServer, InMemoryStore, sequentialIds, type PvpMatchView, type RequestType, type Response } from "../src/index.js";

const T0 = Date.parse("2026-12-01T12:00:00Z"); // dentro de la temporada t1

function setup(players = ["p1", "p2"], data = defaultGameData()) {
  const store = new InMemoryStore();
  let now = T0;
  const server = new GameServer({ data, store, now: () => now, seed: 11, ids: sequentialIds() });
  const call = <K extends RequestType>(type: K, payload: unknown, player: string) => server.handle(player, type, payload) as Response<K>;
  const ok = <K extends RequestType>(type: K, payload: unknown, player: string) => {
    const r = call(type, payload, player);
    if (!r.ok) throw new Error(`${type} (${player}): ${r.error.code} ${r.error.message}`);
    return r.data;
  };
  const teams: Record<string, string[]> = {};
  players.forEach((id, i) => {
    server.ensurePlayer(id);
    ok("player.chooseStarter", { speciesId: ["tallux", "zumbit", "nubri"][i % 3] }, id);
    for (const sp of ["chispel", "brotin", "nocthel"]) {
      const c = server.ctx.factory.create({ speciesId: sp, level: 10 + i, ownerId: id, origin: "gift" }, new Rng(i * 7 + sp.length));
      store.saveCreature(c);
      server.collection.place(id, c.id);
    }
    teams[id] = store.getPlayer(id)!.party.slice(0, 4);
  });
  const errorCode = (r: Response<RequestType>) => (r.ok ? "OK" : r.error.code);
  /** Juega una partida hasta el final: cada jugador usa su primera habilidad pagable o cambia si debe. */
  const autoplay = (matchId: string, maxSteps = 600) => {
    for (let i = 0; i < maxSteps; i++) {
      const m = server.pvp.get(matchId);
      if (m.phase === "over") return;
      for (const pid of m.players) {
        const v = ok("pvp.match", { matchId }, pid);
        if (v.phase === "preview" && v.preview) ok("pvp.pick", { matchId, picks: [0, 1, 2, 3].slice(0, v.picksRequired) }, pid);
        if (v.phase !== "battle" || (v.waitingFor !== "you" && v.waitingFor !== "both")) continue;
        if (v.mustSwitch) {
          ok("pvp.action", { matchId, action: { kind: "switch", index: v.myTeam.findIndex((c, idx) => idx !== v.myActive && c.hp > 0) } }, pid);
        } else {
          const active = v.myTeam[v.myActive]!;
          const ability = active.abilities.find((a) => a.etherCost <= active.ether);
          if (ability) ok("pvp.action", { matchId, action: { kind: "ability", abilityId: ability.id } }, pid);
          else ok("pvp.action", { matchId, action: { kind: "switch", index: v.myTeam.findIndex((c, idx) => idx !== v.myActive && c.hp > 0) } }, pid);
        }
      }
    }
    throw new Error("la partida no terminó");
  };
  const duel = (a = "p1", b = "p2", format = "casual") => {
    const { challengeId } = ok("pvp.challenge", { targetPlayerId: b, format, team: teams[a] }, a);
    return ok("pvp.accept", { challengeId, team: teams[b] }, b);
  };
  return { server, store, call, ok, teams, autoplay, duel, errorCode, setNow: (t: number) => (now = t), now: () => now };
}

describe("equipos y formatos", () => {
  it("valida tamaño, duplicados y propiedad del equipo", () => {
    const s = setup();
    const t = s.teams["p1"]!;
    expect(s.errorCode(s.call("pvp.queue", { format: "casual", team: t.slice(0, 2) }, "p1"))).toBe("BAD_REQUEST");
    expect(s.errorCode(s.call("pvp.queue", { format: "casual", team: [t[0], t[0], t[1], t[2]] }, "p1"))).toBe("BAD_REQUEST");
    expect(s.errorCode(s.call("pvp.queue", { format: "casual", team: s.teams["p2"] }, "p1"))).toBe("NOT_FOUND");
    expect(s.errorCode(s.call("pvp.queue", { format: "inventado", team: t }, "p1"))).toBe("NOT_FOUND");
  });

  it("aplica las rarezas vetadas del formato", () => {
    const data = buildGameData({ ...rawGameData, pvp: { ...rawGameData.pvp, formats: { ...rawGameData.pvp.formats, casual: { ...rawGameData.pvp.formats["casual"]!, bannedRarities: ["common"] } } } });
    const s = setup(["p1", "p2"], data);
    expect(s.errorCode(s.call("pvp.queue", { format: "casual", team: s.teams["p1"] }, "p1"))).toBe("INVALID_ACTION");
  });

  it("los duelos no pueden ser clasificatorios", () => {
    const s = setup();
    expect(s.errorCode(s.call("pvp.challenge", { targetPlayerId: "p2", format: "clasificatorio", team: s.teams["p1"] }, "p1"))).toBe("INVALID_ACTION");
  });
});

describe("partida PvP", () => {
  it("vista previa: cada jugador ve las especies del rival y elige 4", () => {
    const s = setup();
    const v = s.duel();
    expect(v.phase).toBe("preview");
    expect(v.preview?.theirs.length).toBe(4);
    expect(v.preview?.theirs[0]).not.toHaveProperty("abilities");
    s.ok("pvp.pick", { matchId: v.id, picks: [3, 2, 1, 0] }, "p2");
    expect(s.ok("pvp.match", { matchId: v.id }, "p2").phase).toBe("preview");
    expect(s.errorCode(s.call("pvp.pick", { matchId: v.id, picks: [0, 0, 1, 2] }, "p1"))).toBe("BAD_REQUEST");
    const started = s.ok("pvp.pick", { matchId: v.id, picks: [0, 1, 2, 3] }, "p1");
    expect(started.phase).toBe("battle");
  });

  it("normaliza nivel 50 y potencial máximo, con la vida llena", () => {
    const s = setup();
    const v = s.duel();
    s.ok("pvp.pick", { matchId: v.id, picks: [0, 1, 2, 3] }, "p1");
    const b = s.ok("pvp.pick", { matchId: v.id, picks: [0, 1, 2, 3] }, "p2");
    const mine = b.myTeam[0]!;
    expect(mine.level).toBe(50);
    expect(mine.hp).toBe(mine.maxHp);
    const c = s.store.getCreature(mine.uid)!;
    const max = Object.fromEntries(STAT_KEYS.map((k) => [k, 5])) as unknown as StatBlock;
    expect(mine.maxHp).toBe(computeStats(defaultGameData().species.get(c.speciesId)!.baseStats, 50, max, defaultGameData().natures.get(c.natureId)).hp);
  });

  it("turnos simultáneos: se resuelven cuando actúan los dos y se validan las acciones", () => {
    const s = setup();
    const v = s.duel();
    s.ok("pvp.pick", { matchId: v.id, picks: [0, 1, 2, 3] }, "p1");
    const b = s.ok("pvp.pick", { matchId: v.id, picks: [0, 1, 2, 3] }, "p2");
    const ability = b.myTeam[0]!.abilities[0]!.id;
    expect(s.errorCode(s.call("pvp.action", { matchId: v.id, action: { kind: "ability", abilityId: "rayo-tormenta" } }, "p2"))).toBe("INVALID_ACTION");
    const after = s.ok("pvp.action", { matchId: v.id, action: { kind: "ability", abilityId: ability } }, "p2");
    expect(after.waitingFor).toBe("opponent");
    expect(after.turn).toBe(0);
    expect(s.errorCode(s.call("pvp.action", { matchId: v.id, action: { kind: "ability", abilityId: ability } }, "p2"))).toBe("NOT_YOUR_TURN");
    const p1 = s.ok("pvp.match", { matchId: v.id }, "p1");
    const resolved = s.ok("pvp.action", { matchId: v.id, action: { kind: "ability", abilityId: p1.myTeam[0]!.abilities[0]!.id } }, "p1");
    expect(resolved.turn).toBe(1);
    expect(resolved.lastEvents.length).toBeGreaterThan(0);
  });

  it("cada jugador ve los eventos desde su perspectiva y sin la vida exacta del rival", () => {
    const s = setup();
    const v = s.duel();
    s.autoplay(v.id);
    for (const pid of ["p1", "p2"]) {
      const view = s.ok("pvp.match", { matchId: v.id }, pid);
      for (const e of view.lastEvents) {
        if ((e.t === "damage" || e.t === "heal" || e.t === "statusDamage") && e.side === 1) {
          expect(e.amount).toBe(0);
          expect(e.hp).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("el servidor decide el ganador y reparte Gloria; no se puede combatir en salvaje durante la partida", () => {
    const s = setup();
    const v = s.duel();
    expect(s.errorCode(s.call("battle.startWild", { wildId: "x" }, "p1"))).toBe("IN_BATTLE");
    s.autoplay(v.id);
    const a = s.ok("pvp.match", { matchId: v.id }, "p1");
    const b = s.ok("pvp.match", { matchId: v.id }, "p2");
    expect(a.result).not.toBeNull();
    expect(a.result!.winner).not.toBe(b.result!.winner);
    expect(s.ok("player.get", {}, "p1").glory).toBe(defaultGameData().rewards.pvp.casualGlory);
  });

  it("rendirse da la victoria al rival", () => {
    const s = setup();
    const v = s.duel();
    const r = s.ok("pvp.forfeit", { matchId: v.id }, "p1");
    expect(r.result).toEqual({ winner: "opponent", reason: "forfeit" });
  });

  it("vista previa agotada: selección automática; reserva agotada: derrota por tiempo", () => {
    const s = setup();
    const v = s.duel();
    const turn = defaultGameData().pvp.turn;
    s.setNow(T0 + turn.previewSeconds * 1000 + 1);
    s.server.tick();
    const started = s.ok("pvp.match", { matchId: v.id }, "p1");
    expect(started.phase).toBe("battle");
    s.ok("pvp.action", { matchId: v.id, action: { kind: "ability", abilityId: started.myTeam[0]!.abilities[0]!.id } }, "p1");
    s.setNow(s.now() + (turn.seconds + turn.reserveSeconds) * 1000 + 1000);
    s.server.tick();
    expect(s.ok("pvp.match", { matchId: v.id }, "p1").result).toEqual({ winner: "you", reason: "timeout" });
  });

  it("actuar tarde consume la reserva de tiempo", () => {
    const s = setup();
    const v = s.duel();
    s.ok("pvp.pick", { matchId: v.id, picks: [0, 1, 2, 3] }, "p1");
    const b = s.ok("pvp.pick", { matchId: v.id, picks: [0, 1, 2, 3] }, "p2");
    s.setNow(s.now() + 60_000); // 15 s más allá del turno
    const after = s.ok("pvp.action", { matchId: v.id, action: { kind: "ability", abilityId: b.myTeam[0]!.abilities[0]!.id } }, "p2");
    expect(after.reserveMs.mine).toBe(defaultGameData().pvp.turn.reserveSeconds * 1000 - 15_000);
  });
});

describe("clasificatorio, temporadas y ligas", () => {
  it("la cola empareja, el resultado actualiza Glicko-2 y la clasificación", () => {
    const s = setup();
    expect(s.ok("pvp.queue", { format: "clasificatorio", team: s.teams["p1"] }, "p1").matchId).toBeNull();
    const q = s.ok("pvp.queue", { format: "clasificatorio", team: s.teams["p2"] }, "p2");
    expect(q.matchId).not.toBeNull();
    s.autoplay(q.matchId!);
    const view = s.ok("pvp.match", { matchId: q.matchId! }, "p1");
    const winner = view.result!.winner === "you" ? "p1" : "p2";
    const loser = winner === "p1" ? "p2" : "p1";
    const rw = s.ok("pvp.rating", { format: "clasificatorio" }, winner);
    const rl = s.ok("pvp.rating", { format: "clasificatorio" }, loser);
    expect(rw.rating).toBeGreaterThan(1500);
    expect(rl.rating).toBeLessThan(1500);
    expect(rw.wins).toBe(1);
    expect(rl.losses).toBe(1);
    expect(rw.rank).toBe(1);
    const board = s.ok("pvp.leaderboard", { format: "clasificatorio" }, "p1");
    expect(board.map((e) => e.playerId)).toEqual([winner, loser]);
    expect(s.ok("player.get", {}, winner).glory).toBe(defaultGameData().rewards.pvp.rankedWinGlory);
  });

  it("la ventana de emparejamiento crece con la espera hasta un máximo", () => {
    const s = setup();
    const set = (id: string, rating: number) => {
      s.server.ranking.ratingOf(id, "clasificatorio").rating = rating;
    };
    set("p1", 1500);
    set("p2", 1800);
    s.ok("pvp.queue", { format: "clasificatorio", team: s.teams["p1"] }, "p1");
    expect(s.ok("pvp.queue", { format: "clasificatorio", team: s.teams["p2"] }, "p2").matchId).toBeNull();
    s.setNow(T0 + 30_000); // ventana 100 + 5·30 = 250 < 300
    s.server.tick();
    expect(s.server.pvp.activeMatchOf("p1")).toBeUndefined();
    s.setNow(T0 + 45_000); // ventana 325 ≥ 300
    s.server.tick();
    expect(s.server.pvp.activeMatchOf("p1")).toBeDefined();
  });

  it("al cerrar la temporada se reparten recompensas por liga y la siguiente empieza con reinicio suave", () => {
    const s = setup();
    const r = s.server.ranking.ratingOf("p1", "clasificatorio");
    Object.assign(r, { rating: 1650, rd: 80, wins: 10, losses: 2 });
    const season1 = defaultGameData().pvp.seasons[0]!;
    s.setNow(Date.parse(season1.end) + 1000);
    s.server.tick();
    const p = s.ok("player.get", {}, "p1");
    expect(p.glory).toBe(defaultGameData().pvp.seasonRewards["platino"]!.glory);
    expect(p.titles.some((t) => t.includes("Platino"))).toBe(true);
    s.server.tick(); // idempotente
    expect(s.ok("player.get", {}, "p1").glory).toBe(p.glory);
    const next = s.ok("pvp.rating", { format: "clasificatorio" }, "p1");
    expect(next.season).toBe("t2");
    expect(next.rating).toBeCloseTo(1500 + (1650 - 1500) * 0.5);
    expect(next.rd).toBe(200);
  });

  it("las ligas dependen de la calificación y la liga superior del puesto", () => {
    const s = setup();
    expect(s.server.ranking.leagueFor(1250, 3000).id).toBe("plata");
    expect(s.server.ranking.leagueFor(2100, 3).id).toBe("resonante");
    expect(s.server.ranking.leagueFor(2100, 900).id).toBe("maestro");
  });
});

describe("torneos suizos", () => {
  it("4 jugadores: 2 rondas, sin revanchas, clasificación final y premios", () => {
    const players = ["p1", "p2", "p3", "p4"];
    const s = setup(players);
    const t = s.ok("tournament.create", { name: "Copa Brezal", format: "casual", maxPlayers: 8 }, "p1");
    for (const p of players) s.ok("tournament.join", { tournamentId: t.id, team: s.teams[p] }, p);
    expect(s.errorCode(s.call("tournament.start", { tournamentId: t.id }, "p2"))).toBe("FORBIDDEN");
    const started = s.ok("tournament.start", { tournamentId: t.id }, "p1");
    expect(started.rounds).toBe(2);
    expect(started.currentMatches.length).toBe(2);
    const seen = new Set<string>();
    for (let round = 1; round <= 2; round++) {
      const tour = s.ok("tournament.get", { tournamentId: t.id }, "p1");
      expect(tour.round).toBe(round);
      for (const id of tour.currentMatches) {
        const m = s.server.pvp.get(id);
        const key = [...m.players].sort().join("-");
        expect(seen.has(key)).toBe(false);
        seen.add(key);
        s.autoplay(id);
      }
    }
    const final = s.ok("tournament.get", { tournamentId: t.id }, "p1");
    expect(final.status).toBe("finished");
    expect(final.standings.map((x) => x.place)).toEqual([1, 2, 3, 4]);
    expect(final.standings[0]!.points).toBe(6);
    const champion = s.ok("player.get", {}, final.standings[0]!.playerId);
    expect(champion.glory).toBeGreaterThanOrEqual(defaultGameData().pvp.tournament.rewards[0]!.glory);
  });

  it("con número impar hay descanso que suma puntos", () => {
    const s = setup(["p1", "p2", "p3"]);
    const t = s.ok("tournament.create", { name: "Impar", format: "casual", maxPlayers: 4 }, "p1");
    for (const p of ["p1", "p2", "p3"]) s.ok("tournament.join", { tournamentId: t.id, team: s.teams[p] }, p);
    const started = s.ok("tournament.start", { tournamentId: t.id }, "p1");
    expect(started.currentMatches.length).toBe(1);
    expect(started.standings.some((x) => x.points === defaultGameData().pvp.tournament.byePoints)).toBe(true);
  });
});

export type { PvpMatchView };
