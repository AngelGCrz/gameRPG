import type { StageKey } from "@aetherbound/game-core";
import type { BattleCreatureView, BattleUpdate, BattleView, PlayerBattleAction, ServerBattleEvent, StagesView } from "@aetherbound/server-core";
import type { GameEventBus } from "../../core/events";
import { ServerError } from "../../net/ServerConnection";
import type { GameClient } from "../../services/GameClient";
import { el } from "../dom";
import { STATUS_LABELS, bar, portraitImg, setBar, type Formatter } from "../format";
import { SyncMinigame } from "./SyncMinigame";

const STEP_MS = 560;
const OUTCOME_TEXT: Record<string, string> = {
  won: "¡Victoria!",
  captured: "¡Captura completada!",
  fled: "Has huido sin problemas.",
  lost: "Tu equipo se ha debilitado. Vuelves con todas tus criaturas recuperadas.",
};
const STAGE_LABELS: Record<StageKey, string> = { atk: "ATQ", def: "DEF", pow: "POD", res: "RES", spd: "VEL", acc: "PRE", eva: "EVA" };
const STAGE_NAMES: Record<StageKey, string> = { atk: "el Ataque", def: "la Defensa", pow: "el Poder", res: "la Resistencia", spd: "la Velocidad", acc: "la Precisión", eva: "la Evasión" };

type Menu = "main" | "abilities" | "seals" | "items" | "switch";
type Side = 0 | 1;

interface CombatantDom {
  readonly root: HTMLElement;
  readonly stage: HTMLElement;
  readonly sprite: HTMLElement;
  readonly hp: HTMLElement;
  readonly ether: HTMLElement | null;
  readonly chips: HTMLElement;
}

/**
 * Pantalla de combate con estética anime. Presentación pura: envía la acción
 * elegida y reproduce los eventos del servidor con animaciones. No calcula
 * daño, precisión, captura ni experiencia: no contiene fórmulas.
 */
export class BattleScreen {
  readonly root = el("div", "battle hidden");
  private readonly field = el("div", "battle-field");
  private readonly turnChip = el("div", "chip turn-chip");
  private readonly resonanceChip = el("div", "chip resonance-chip hidden");
  private readonly banner = el("div", "battle-banner");
  private readonly log = el("div", "battle-log");
  private readonly history = el("ol", "battle-history hidden");
  private readonly menu = el("div", "battle-menu");
  private readonly sync = new SyncMinigame();
  private view: BattleView | null = null;
  private creatureId = "";
  private busy = false;
  private menuState: Menu = "main";
  private dom: [CombatantDom, CombatantDom] | null = null;
  private foeRatio = 1;
  private stages: [Record<string, number>, Record<string, number>] = [{}, {}];

  constructor(
    private readonly bus: GameEventBus,
    private readonly client: GameClient,
    private readonly fmt: Formatter,
    private readonly portrait: (key: string) => Promise<string>,
  ) {
    const top = el("div", "battle-top");
    const logToggle = el("button", "chip log-toggle", "Registro");
    logToggle.addEventListener("click", () => this.history.classList.toggle("hidden"));
    top.append(this.turnChip, this.resonanceChip, logToggle);
    this.root.append(el("div", "battle-sky"), el("div", "battle-lines"), top, this.field, this.banner, this.history, this.log, this.menu, this.sync.root);
    bus.on("battle:start", ({ creatureId, update }) => void this.open(creatureId, update));
    window.addEventListener("keydown", (e) => this.onKey(e));
  }

  private async open(creatureId: string, update: BattleUpdate): Promise<void> {
    this.creatureId = creatureId;
    this.view = update.battle;
    this.history.replaceChildren();
    this.root.classList.remove("hidden");
    this.root.classList.add("intro");
    setTimeout(() => this.root.classList.remove("intro"), 700);
    this.foeRatio = update.battle.wild.hpRatio;
    this.renderCombatants();
    const w = update.battle.wild;
    this.say(`¡Un ${w.variant === "alpha" ? "Alfa " : ""}${w.name}${w.variant === "prisma" ? " Prisma" : ""} salvaje (Nv. ${w.level}) aparece!${w.caughtBefore ? "" : " (nueva especie)"}`);
    this.setBusy(true);
    await wait(STEP_MS);
    await this.play(update.events);
    this.setBusy(false);
    this.showMenu("main");
  }

  // ---------------------------------------------------------------- dibujo

  private renderCombatants(): void {
    const v = this.view;
    if (!v) return;
    this.turnChip.textContent = `Turno ${v.turn + 1}`;
    const res = v.resonance.player ?? null;
    this.resonanceChip.classList.toggle("hidden", !res);
    if (res) {
      const def = this.fmt.data.elements.get(res);
      this.resonanceChip.textContent = `Resonancia: ${def?.name ?? res}`;
      this.resonanceChip.style.borderColor = def?.color ?? "#fff";
    }
    const w = v.wild;
    const a = v.party[v.activeIndex]!;
    this.stages = [{ ...a.stages }, { ...w.stages }];
    const foe = this.combatant("foe", {
      name: w.name, level: w.level, elements: w.elements, rarity: w.rarity, variant: w.variant, status: w.status,
      portraitKey: `creature:${w.speciesId}:${w.variant}`, hpRatio: w.hpRatio, hpLabel: undefined, ether: null, passive: w.passive?.name ?? null,
      passiveDesc: w.passive?.description ?? "", stages: w.stages, party: null,
    });
    const ally = this.combatant("ally", {
      name: a.name, level: a.level, elements: a.elements, rarity: null, variant: a.variant, status: a.status,
      portraitKey: `creature:${a.speciesId}:${a.variant}`, hpRatio: a.hp / a.maxHp, hpLabel: `${a.hp} / ${a.maxHp}`, ether: a.ether,
      passive: a.passive?.name ?? null, passiveDesc: a.passive?.description ?? "", stages: a.stages, party: v.party,
    });
    this.dom = [ally, foe];
    this.field.replaceChildren(foe.root, ally.root);
  }

  private combatant(
    kind: "foe" | "ally",
    c: {
      name: string; level: number; elements: readonly string[]; rarity: string | null; variant: string; status: string | null; portraitKey: string;
      hpRatio: number; hpLabel: string | undefined; ether: number | null; passive: string | null; passiveDesc: string; stages: StagesView; party: readonly BattleCreatureView[] | null;
    },
  ): CombatantDom {
    const root = el("div", `combatant ${kind}`);
    const hud = el("div", "combatant-info");
    const name = el("div", "combatant-name", `${c.name} `);
    name.append(el("small", "", `Nv. ${c.level}`));
    const badges = el("div", "badges");
    c.elements.forEach((e) => badges.append(this.fmt.elementBadge(e)));
    if (c.rarity) badges.append(this.fmt.rarityBadge(c.rarity));
    const vb = this.fmt.variantBadge(c.variant);
    if (vb) badges.append(vb);
    if (c.status) badges.append(el("span", "badge status", STATUS_LABELS[c.status as keyof typeof STATUS_LABELS]));
    const hp = bar("hp", c.hpRatio, c.hpLabel);
    setBar(hp, c.hpRatio, c.hpLabel);
    hud.append(name, badges, hp);
    let ether: HTMLElement | null = null;
    if (c.ether !== null) {
      ether = bar("ether", c.ether / 100, `Éter ${c.ether}`);
      hud.append(ether);
    }
    const chips = el("div", "stage-chips");
    hud.append(chips);
    if (c.passive) {
      const p = el("div", "passive-chip", `✦ ${c.passive}`);
      p.title = c.passiveDesc;
      hud.append(p);
    }
    if (c.party) {
      const dots = el("div", "party-dots");
      for (const m of c.party) dots.append(el("span", `dot${m.hp <= 0 ? " out" : ""}`));
      hud.append(dots);
    }
    const stage = el("div", "combatant-stage");
    const sprite = el("div", "sprite");
    sprite.append(portraitImg(this.portrait(c.portraitKey), `portrait big${kind === "ally" ? " back" : ""}`));
    stage.append(el("div", "platform"), sprite);
    root.append(kind === "foe" ? hud : stage, kind === "foe" ? stage : hud);
    const dom = { root, stage, sprite, hp, ether, chips };
    this.renderChips(dom, c.stages);
    return dom;
  }

  private renderChips(dom: CombatantDom, stages: Readonly<Record<string, number | undefined>>): void {
    dom.chips.replaceChildren();
    for (const [k, v] of Object.entries(stages)) {
      if (!v) continue;
      dom.chips.append(el("span", `stage-chip ${v > 0 ? "up" : "down"}`, `${STAGE_LABELS[k as StageKey]} ${v > 0 ? "▲" : "▼"}${Math.abs(v)}`));
    }
  }

  // ---------------------------------------------------------------- menú

  private showMenu(menu: Menu): void {
    const v = this.view;
    if (!v) return;
    this.menuState = menu;
    this.menu.replaceChildren();
    const active = v.party[v.activeIndex]!;
    const btn = (label: string, onClick: () => void, opts: { disabled?: boolean; sub?: string; color?: string | undefined; key?: string; tag?: string } = {}) => {
      const b = el("button", "btn battle-btn");
      const head = el("span", "battle-btn-head", label);
      if (opts.tag) head.append(el("em", "", opts.tag));
      b.append(head);
      if (opts.sub) b.append(el("small", "", opts.sub));
      if (opts.color) b.style.setProperty("--el", opts.color);
      if (opts.key) b.dataset["key"] = opts.key;
      b.disabled = !!opts.disabled || this.busy;
      b.addEventListener("click", onClick);
      this.menu.append(b);
      return b;
    };
    const back = () => btn("Volver", () => this.showMenu("main"), { key: "Escape" });

    if (v.status === "awaitingSwitch") menu = "switch";
    switch (menu) {
      case "main":
        btn("Habilidades", () => this.showMenu("abilities"), { key: "1" });
        btn("Capturar", () => this.showMenu("seals"), { key: "2", sub: `${this.countSeals()} sellos` });
        btn("Objetos", () => this.showMenu("items"), { key: "3" });
        btn("Cambiar", () => this.showMenu("switch"), { key: "4" });
        btn("Huir", () => void this.send({ kind: "flee" }), { key: "5" });
        break;
      case "abilities":
        active.abilities.forEach((a, i) => {
          const element = this.fmt.data.elements.get(a.element);
          const category = a.category === "physical" ? "Físico" : a.category === "ether" ? "Éter" : "Estado";
          const b = btn(a.name, () => void this.send({ kind: "ability", abilityId: a.id }), {
            sub: `${element?.name ?? a.element} · ${a.category === "status" ? "—" : `Poder ${a.power}`} · Prec. ${a.accuracy} % · Éter ${a.etherCost}`,
            color: element?.color,
            tag: category,
            disabled: active.ether < a.etherCost,
            key: String(i + 1),
          });
          b.classList.add("ability-btn");
          b.title = a.description;
        });
        back();
        break;
      case "seals":
        for (const [id, n] of Object.entries(v.items)) {
          if (this.fmt.data.items.get(id)?.category !== "seal") continue;
          btn(this.fmt.itemName(id), () => void this.send({ kind: "capture", sealId: id }), { sub: `× ${n} · ${this.fmt.data.items.get(id)!.description}` });
        }
        if (this.countSeals() === 0) this.menu.append(el("div", "battle-empty", "No te quedan sellos."));
        back();
        break;
      case "items":
        for (const [id, n] of Object.entries(v.items)) {
          if (this.fmt.data.items.get(id)?.category !== "heal") continue;
          btn(this.fmt.itemName(id), () => void this.send({ kind: "item", itemId: id }), { sub: `× ${n}`, disabled: active.hp >= active.maxHp });
        }
        back();
        break;
      case "switch":
        v.party.forEach((c, i) =>
          btn(c.name, () => void this.send({ kind: "switch", index: i }), {
            sub: `Nv. ${c.level} · ${c.hp}/${c.maxHp}${c.passive ? ` · ${c.passive.name}` : ""}${i === v.activeIndex ? " · en combate" : ""}`,
            disabled: i === v.activeIndex || c.hp <= 0,
          }),
        );
        if (v.status !== "awaitingSwitch") back();
        else this.say("Tu criatura se ha debilitado. Elige otra.");
        break;
    }
  }

  private async send(action: PlayerBattleAction): Promise<void> {
    const v = this.view;
    if (!v || this.busy) return;
    this.setBusy(true);
    try {
      let update = await this.client.act(v.id, action);
      await this.play(update.events);
      if (update.battle.challenge) {
        this.view = update.battle;
        const presses = await this.sync.run(update.battle.challenge.pulsesMs);
        update = await this.client.captureSync(v.id, update.battle.challenge.attemptId, presses);
        await this.play(update.events);
      }
      this.view = update.battle;
      this.foeRatio = update.battle.wild.hpRatio;
      this.renderCombatants();
      if (update.battle.status === "over") return this.showOutcome(update.battle.outcome ?? "won");
      this.setBusy(false);
      this.showMenu("main");
    } catch (error) {
      this.say(error instanceof ServerError ? error.message : "Error de conexión con el servidor.");
      this.setBusy(false);
      this.showMenu(this.menuState);
    }
  }

  // ---------------------------------------------------------------- reproducción de eventos

  private async play(events: readonly ServerBattleEvent[]): Promise<void> {
    const v = this.view!;
    const name = (side: Side) => (side === 0 ? v.party[v.activeIndex]!.name : `${v.wild.name} salvaje`);
    for (const e of events) {
      let text: string | null = null;
      let pause = STEP_MS;
      switch (e.t) {
        case "ability": {
          const color = this.fmt.data.elements.get(e.element)?.color ?? "#fff";
          this.anim(e.side, e.side === 0 ? "lunge-ally" : "lunge-foe", 380);
          if (e.category !== "status") this.burst((1 - e.side) as Side, color);
          text = `${name(e.side)} usa ${e.name}.`;
          break;
        }
        case "miss":
          this.float((1 - e.side) as Side, e.evaded ? "¡Esquiva!" : "Fallo", "miss");
          text = e.evaded ? "¡Lo ha esquivado!" : "¡Ha fallado!";
          break;
        case "cantMove": text = `${name(e.side)} ${e.reason === "sleep" ? "está dormido" : e.reason === "paralysis" ? "está paralizado y no puede moverse" : "no tiene Éter suficiente"}.`; break;
        case "damage": {
          this.anim(e.side, "hit", 420);
          if (e.side === 1) {
            const lost = Math.max(0, Math.round((this.foeRatio - e.hp) * 100));
            this.foeRatio = e.hp;
            this.float(1, `−${lost} %`, e.crit ? "crit" : "dmg");
          } else this.float(0, `−${e.amount}`, e.crit ? "crit" : "dmg");
          this.applyHp(e.side, e.hp);
          if (e.crit) this.showBanner("¡CRÍTICO!", "#ffd600");
          text = e.effectiveness > 1 ? "¡Es muy eficaz!" : e.effectiveness < 1 ? "No es muy eficaz…" : null;
          if (e.effectiveness > 1) this.float(e.side, "¡Muy eficaz!", "eff");
          pause = text ? STEP_MS : 380;
          break;
        }
        case "heal":
          this.anim(e.side, "heal", 500);
          this.float(e.side, e.side === 0 ? `+${e.amount}` : "+", "heal");
          this.applyHp(e.side, e.hp);
          text = `${name(e.side)} recupera vida.`;
          break;
        case "statusDamage":
          this.anim(e.side, "hit", 300);
          this.applyHp(e.side, e.hp);
          text = `${name(e.side)} sufre por ${STATUS_LABELS[e.status].toLowerCase()}.`;
          break;
        case "status":
          this.float(e.side, STATUS_LABELS[e.status], "status");
          text = `${name(e.side)} está ${STATUS_LABELS[e.status].toLowerCase()}.`;
          break;
        case "immune": text = `${name(e.side)} es inmune a ese estado.`; break;
        case "statusEnd": text = `${name(e.side)} se despierta.`; break;
        case "stat": {
          this.stages[e.side][e.stat] = e.value;
          if (this.dom) this.renderChips(this.dom[e.side], this.stages[e.side]);
          this.float(e.side, `${STAGE_LABELS[e.stat]} ${e.stages > 0 ? "▲" : "▼"}`, e.stages > 0 ? "up" : "down");
          text = `${name(e.side)}: ${e.stages > 0 ? "sube" : "baja"} ${STAGE_NAMES[e.stat]}.`;
          break;
        }
        case "passive":
          this.float(e.side, `✦ ${e.name}`, "passive");
          text = `Pasiva de ${name(e.side)}: ${e.name}.`;
          pause = 480;
          break;
        case "resonance": {
          if (e.side === 0) {
            const def = this.fmt.data.elements.get(e.element);
            this.resonanceChip.classList.remove("hidden");
            this.resonanceChip.textContent = `Resonancia: ${def?.name ?? e.element}`;
            this.resonanceChip.style.borderColor = def?.color ?? "#fff";
          }
          pause = 0;
          break;
        }
        case "combo":
          this.showBanner(`RESONANCIA · ${e.name.toUpperCase()}`, "#76f7e0");
          if (e.side === 0) this.resonanceChip.classList.add("hidden");
          text = `¡Combo de Resonancia: ${e.name}!`;
          pause = 900;
          break;
        case "buffsCleared":
          this.stages[e.side] = Object.fromEntries(Object.entries(this.stages[e.side]).filter(([, x]) => x < 0));
          if (this.dom) this.renderChips(this.dom[e.side], this.stages[e.side]);
          text = `¡Las mejoras de ${name(e.side)} se desvanecen!`;
          break;
        case "faint":
          this.anim(e.side, "fainted", 900, true);
          text = `¡${name(e.side)} se ha debilitado!`;
          break;
        case "switch": text = `¡Adelante, ${e.name}!`; break;
        case "item": this.applyHp(0, e.hp); this.float(0, `+${e.amount}`, "heal"); text = `Usas ${e.name}: +${e.amount} de vida.`; break;
        case "captureStart": text = `Lanzas un ${e.sealName}…`; break;
        case "capture":
          this.anim(1, "sealed", 400, true);
          for (let i = 0; i < e.shakes; i++) {
            this.say("•".repeat(i + 1));
            this.anim(1, "shake", 400);
            await wait(STEP_MS * 0.8);
          }
          if (!e.success) this.anim(1, "sealed", 1, false);
          text = e.success
            ? `¡${v.wild.name} capturado! ${e.storedIn === "storage" ? "Se ha enviado al almacén." : "Se une a tu equipo."}`
            : "¡Oh, no! Se ha liberado del sello.";
          if (e.success) this.showBanner("¡CAPTURADO!", "#f4d03f");
          break;
        case "flee": text = e.success ? "Escapas sin problemas." : "¡No puedes escapar!"; break;
        case "xp":
          text = `${e.result.name} gana ${e.result.amount} XP.`;
          if (e.result.toLevel > e.result.fromLevel) text += ` ¡Sube al nivel ${e.result.toLevel}!`;
          if (e.result.learned.length) text += ` Aprende ${e.result.learned.join(", ")}.`;
          if (e.result.evolutionReady) text += ` ¡Puede evolucionar a ${e.result.evolutionReady}! (ver Colección)`;
          break;
        case "reward":
          text = `Recompensa: ${e.shards} Esquirlas${e.items.length ? ` y ${e.items.map((i) => i.name).join(", ")}` : ""}.`;
          break;
        case "end": pause = 0; break;
      }
      if (text) this.say(text);
      if (pause) await wait(pause);
    }
  }

  private applyHp(side: Side, hp: number): void {
    const v = this.view!;
    const dom = this.dom?.[side];
    if (!dom) return;
    if (side === 1) return setBar(dom.hp, hp);
    const a = v.party[v.activeIndex]!;
    setBar(dom.hp, hp / a.maxHp, `${hp} / ${a.maxHp}`);
  }

  // ---------------------------------------------------------------- efectos visuales (solo CSS)

  private anim(side: Side, cls: string, ms: number, keep = false): void {
    const sprite = this.dom?.[side].sprite;
    if (!sprite) return;
    sprite.classList.remove(cls);
    void sprite.offsetWidth;
    sprite.classList.add(cls);
    if (!keep) setTimeout(() => sprite.classList.remove(cls), ms);
  }

  private burst(side: Side, color: string): void {
    const stage = this.dom?.[side].stage;
    if (!stage) return;
    const fx = el("div", "fx-burst");
    fx.style.setProperty("--fx", color);
    stage.append(fx);
    setTimeout(() => fx.remove(), 600);
  }

  private float(side: Side, text: string, kind: string): void {
    const stage = this.dom?.[side].stage;
    if (!stage) return;
    const f = el("div", `fx-float ${kind}`, text);
    f.style.left = `${40 + Math.random() * 20}%`;
    stage.append(f);
    setTimeout(() => f.remove(), 1100);
  }

  private showBanner(text: string, color: string): void {
    this.banner.textContent = text;
    this.banner.style.setProperty("--banner", color);
    this.banner.classList.remove("show");
    void this.banner.offsetWidth;
    this.banner.classList.add("show");
  }

  private showOutcome(outcome: string): void {
    this.menu.replaceChildren();
    this.say(OUTCOME_TEXT[outcome] ?? "Fin del combate.");
    if (outcome === "won") this.showBanner("¡VICTORIA!", "#66bb6a");
    const done = el("button", "btn battle-btn primary", "Continuar");
    done.dataset["key"] = "Enter";
    done.addEventListener("click", () => this.close(outcome));
    this.menu.append(done);
    done.focus();
  }

  private close(outcome: string): void {
    this.root.classList.add("hidden");
    this.view = null;
    this.setBusy(false);
    this.bus.emit("battle:end", { creatureId: this.creatureId, outcome });
  }

  private setBusy(busy: boolean): void {
    this.busy = busy;
    this.menu.querySelectorAll("button").forEach((b) => (b.disabled = busy || b.disabled));
  }

  private countSeals(): number {
    const v = this.view;
    if (!v) return 0;
    return Object.entries(v.items).reduce((s, [id, n]) => s + (this.fmt.data.items.get(id)?.category === "seal" ? n : 0), 0);
  }

  private say(text: string): void {
    this.log.textContent = text;
    if (text.startsWith("•")) return;
    const li = el("li", "", text);
    this.history.append(li);
    li.scrollIntoView({ block: "nearest" });
  }

  /** Atajos: 1–5 para las opciones, Esc para volver, Enter para continuar. */
  private onKey(e: KeyboardEvent): void {
    if (this.root.classList.contains("hidden") || !this.sync.root.classList.contains("hidden")) return;
    const key = e.key === "Escape" ? "Escape" : e.key === "Enter" ? "Enter" : e.key;
    const target = this.menu.querySelector<HTMLButtonElement>(`button[data-key="${CSS.escape(key)}"]`);
    if (target && !target.disabled) {
      e.preventDefault();
      target.click();
    }
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
