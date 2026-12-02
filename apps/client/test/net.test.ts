import { CollisionGrid, IsoProjection, type Axis } from "@aetherbound/game-core";
import { describe, expect, it } from "vitest";
import { GameModeStore, createEventBus } from "../src/core/events";
import type { InputManager } from "../src/input/InputManager";
import { InterpolationBuffer } from "../src/net/InterpolationBuffer";
import { LocalAuthority } from "../src/net/LocalAuthority";
import { PlayerActor } from "../src/world/Entity";
import { PlayerController } from "../src/world/systems/PlayerController";
import type { World } from "../src/world/World";

describe("InterpolationBuffer", () => {
  it("interpola entre snapshots con retraso", () => {
    const buf = new InterpolationBuffer<{ x: number; y: number }>(100);
    buf.push(0, { x: 0, y: 0 });
    buf.push(100, { x: 10, y: 0 });
    expect(buf.sample(150)?.x).toBeCloseTo(5);
    expect(buf.sample(1000)?.x).toBe(10);
  });

  it("descarta snapshots fuera de orden", () => {
    const buf = new InterpolationBuffer<{ x: number; y: number }>(0);
    buf.push(100, { x: 1, y: 0 });
    buf.push(50, { x: 99, y: 0 });
    expect(buf.sample(100)?.x).toBe(1);
  });
});

describe("predicción y reconciliación", () => {
  it("con 200 ms de latencia, cliente y servidor acaban en la misma posición sin correcciones", () => {
    const step = 1 / 60;
    const grid = CollisionGrid.fromRows(Array.from({ length: 30 }, (_, y) => (y === 0 || y === 29 ? "#".repeat(30) : "#" + ".".repeat(28) + "#")));
    const world = { grid, iso: new IsoProjection(64, 32), player: new PlayerActor(15, 15) } as unknown as World;
    const mode = new GameModeStore(createEventBus());
    mode.set("explore");
    let axes: { dx: Axis; dy: Axis; run: boolean } = { dx: 1, dy: 0, run: false };
    const input = { axes: () => axes } as unknown as InputManager;
    const authority = new LocalAuthority(step, 200);
    let lastAck = { x: 0, y: 0 };
    authority.onAck((ack) => (lastAck = ack.state));
    const controller = new PlayerController(world, input, authority, mode, step);

    for (let i = 0; i < 300; i++) {
      if (i === 120) axes = { dx: 0, dy: -1, run: true };
      if (i === 200) axes = { dx: 0, dy: 0, run: false };
      authority.update(step);
      controller.fixedUpdate(step);
    }
    for (let i = 0; i < 30; i++) {
      authority.update(step);
      controller.fixedUpdate(step);
    }
    expect(controller.corrections).toBe(0);
    expect(lastAck.x).toBeCloseTo(world.player.x, 9);
    expect(lastAck.y).toBeCloseTo(world.player.y, 9);
  });
});
