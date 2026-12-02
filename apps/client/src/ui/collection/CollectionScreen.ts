import { STAT_KEYS } from "@aetherbound/game-core";
import type { CodexEntryView, CodexView, CollectionView, CreatureView } from "@aetherbound/server-core";
import type { GameEventBus } from "../../core/events";
import { ServerError } from "../../net/ServerConnection";
import type { GameClient } from "../../services/GameClient";
import { el } from "../dom";
import { STAT_LABELS, bar, portraitImg, type Formatter } from "../format";
import { EMPTY_QUERY, queryCollection, type CollectionQuery, type SortKey } from "./query";

type Tab = "party" | "storage" | "codex";

/**
 * Colección: equipo (máx. 6), almacén y Códice. Toda modificación se pide al
 * servidor y, al responder, se vuelve a cargar la vista (fuente de verdad única).
 */
export class CollectionScreen {
  readonly root = el("div", "collection hidden");
  private readonly tabs = el("div", "col-tabs");
  private readonly toolbar = el("div", "col-toolbar");
  private readonly list = el("div", "col-list");
  private readonly detail = el("div", "col-detail");
  private tab: Tab = "party";
  private data: CollectionView | null = null;
  private codex: CodexView | null = null;
  private selected: string | null = null;
  private compare: string[] = [];
  private compareMode = false;
  private query: CollectionQuery = EMPTY_QUERY;
  private readonly rarityOrder: ReadonlyMap<string, number>;

  constructor(
    private readonly bus: GameEventBus,
    private readonly client: GameClient,
    private readonly fmt: Formatter,
    private readonly portrait: (key: string) => Promise<string>,
    private readonly region: () => string,
  ) {
    this.rarityOrder = new Map([...fmt.data.rarities.values()].map((r) => [r.id, r.sortOrder]));
    const header = el("div", "col-header");
    const close = el("button", "btn icon", "✕");
    close.title = "Cerrar (Esc)";
    close.addEventListener("click", () => this.close());
    header.append(el("div", "col-title", "Colección"), this.tabs, close);
    const body = el("div", "col-body");
    body.append(this.list, this.detail);
    this.root.append(header, this.toolbar, body);
    this.buildToolbar();
    bus.on("collection:open", () => void this.open());
    window.addEventListener("keydown", (e) => {
      if (this.root.classList.contains("hidden")) return;
      if (e.code === "Escape" || ((e.code === "KeyC" || e.code === "Tab") && !(e.target instanceof HTMLInputElement))) {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      }
    }, true);
  }

  private async open(): Promise<void> {
    this.root.classList.remove("hidden");
    await this.reload();
  }

  private close(): void {
    this.root.classList.add("hidden");
    this.bus.emit("collection:closed", {});
  }

  private async reload(): Promise<void> {
    try {
      [this.data, this.codex] = await Promise.all([this.client.collection(this.region()), this.client.codex()]);
      this.render();
    } catch (error) {
      this.toast(error);
    }
  }

  private buildToolbar(): void {
    const search = el("input", "col-search");
    search.type = "search";
    search.placeholder = "Buscar por nombre, mote o naturaleza…";
    search.addEventListener("input", () => this.setQuery({ text: search.value }));

    const element = el("select", "");
    element.append(new Option("Todos los elementos", ""));
    for (const e of this.fmt.data.elements.values()) element.append(new Option(e.name, e.id));
    element.addEventListener("change", () => this.setQuery({ element: element.value || null }));

    const rarity = el("select", "");
    rarity.append(new Option("Todas las rarezas", ""));
    for (const r of this.fmt.data.rarities.values()) rarity.append(new Option(r.name, r.id));
    rarity.addEventListener("change", () => this.setQuery({ rarity: rarity.value || null }));

    const sort = el("select", "");
    for (const [v, label] of [["recent", "Más recientes"], ["level", "Nivel"], ["name", "Nombre"], ["rarity", "Rareza"], ["species", "Especie"]] as const) sort.append(new Option(label, v));
    sort.addEventListener("change", () => this.setQuery({ sort: sort.value as SortKey }));

    const favLabel = el("label", "col-check");
    const fav = el("input", "");
    fav.type = "checkbox";
    fav.addEventListener("change", () => this.setQuery({ favoritesOnly: fav.checked }));
    favLabel.append(fav, document.createTextNode(" Solo favoritos"));

    const compare = el("button", "btn small", "Comparar");
    compare.addEventListener("click", () => {
      this.compareMode = !this.compareMode;
      this.compare = [];
      compare.classList.toggle("active", this.compareMode);
      this.render();
    });
    this.toolbar.append(search, element, rarity, sort, favLabel, compare);
  }

  private setQuery(patch: Partial<CollectionQuery>): void {
    this.query = { ...this.query, ...patch };
    this.renderList();
  }

  private render(): void {
    this.renderTabs();
    this.toolbar.classList.toggle("hidden", this.tab === "codex");
    this.renderList();
    this.renderDetail();
  }

  private renderTabs(): void {
    const d = this.data;
    const c = this.codex;
    this.tabs.replaceChildren();
    const tab = (id: Tab, label: string) => {
      const b = el("button", `col-tab${this.tab === id ? " active" : ""}`, label);
      b.addEventListener("click", () => {
        this.tab = id;
        this.selected = null;
        this.render();
      });
      this.tabs.append(b);
    };
    tab("party", `Equipo ${d ? `${d.party.length}/${d.partySize}` : ""}`);
    tab("storage", `Almacén ${d ? d.storage.length : ""}`);
    tab("codex", `Códice ${c ? `${c.caught}/${c.total}` : ""}`);
  }

  private renderList(): void {
    this.list.replaceChildren();
    if (this.tab === "codex") return this.renderCodexList();
    const d = this.data;
    if (!d) return;
    const source = this.tab === "party" ? d.party : d.storage;
    const items = queryCollection(source, this.query, this.rarityOrder);
    if (items.length === 0) this.list.append(el("div", "col-empty", source.length ? "Ninguna criatura coincide con los filtros." : this.tab === "storage" ? "El almacén está vacío. Las capturas con el equipo lleno llegan aquí." : "Tu equipo está vacío."));
    for (const c of items) {
      const card = el("button", `col-card${this.selected === c.id ? " selected" : ""}${this.compare.includes(c.id) ? " comparing" : ""}`);
      card.dataset["id"] = c.id;
      card.append(portraitImg(this.portrait(`creature:${c.speciesId}:${c.variant}`)));
      const info = el("div", "col-card-info");
      const title = el("div", "col-card-name", c.displayName);
      if (c.favorite) title.prepend(el("span", "fav", "★ "));
      const badges = el("div", "badges");
      c.elements.forEach((e) => badges.append(this.fmt.elementBadge(e)));
      const vb = this.fmt.variantBadge(c.variant);
      if (vb) badges.append(vb);
      info.append(title, el("div", "col-card-sub", `Nv. ${c.level} · ${c.speciesName}`), badges, bar("hp mini", c.hp / c.stats.hp));
      if (c.evolutions.some((e) => e.ready)) info.append(el("div", "col-card-ready", "¡Puede evolucionar!"));
      card.append(info);
      card.addEventListener("click", () => this.select(c.id));
      this.list.append(card);
    }
  }

  private select(id: string): void {
    if (this.compareMode) {
      this.compare = this.compare.includes(id) ? this.compare.filter((x) => x !== id) : [...this.compare, id].slice(-2);
    } else {
      this.selected = id;
    }
    this.renderList();
    this.renderDetail();
  }

  private renderDetail(): void {
    this.detail.replaceChildren();
    if (this.tab === "codex") return this.renderCodexDetail();
    if (this.compareMode) return this.renderCompare();
    const c = this.find(this.selected);
    if (!c) {
      this.detail.append(el("div", "col-empty", "Selecciona una criatura para ver su ficha."));
      return;
    }
    const head = el("div", "detail-head");
    head.append(portraitImg(this.portrait(`creature:${c.speciesId}:${c.variant}`), "portrait big"));
    const titles = el("div", "");
    const name = el("div", "detail-name", c.displayName);
    const badges = el("div", "badges");
    c.elements.forEach((e) => badges.append(this.fmt.elementBadge(e)));
    badges.append(this.fmt.rarityBadge(c.rarity));
    const vb = this.fmt.variantBadge(c.variant);
    if (vb) badges.append(vb);
    titles.append(name, el("div", "detail-sub", `${c.speciesName} · Nv. ${c.level} · Naturaleza ${c.nature.name}${c.nature.up ? ` (+${STAT_LABELS[c.nature.up as keyof typeof STAT_LABELS]}, −${STAT_LABELS[c.nature.down as keyof typeof STAT_LABELS]})` : ""}`), badges);
    head.append(titles);
    this.detail.append(head);

    const xpRatio = c.xpNextLevel ? (c.xp - c.xpLevelStart) / (c.xpNextLevel - c.xpLevelStart) : 1;
    this.detail.append(bar("hp", c.hp / c.stats.hp, `Vida ${c.hp} / ${c.stats.hp}`), bar("xp", xpRatio, c.xpNextLevel ? `XP ${c.xp} / ${c.xpNextLevel}` : "Nivel máximo"));

    // Stats con potencial (estrellas 0–5)
    const table = el("table", "stats");
    for (const k of STAT_KEYS) {
      const row = el("tr", "");
      const nat = c.nature.up === k ? " up" : c.nature.down === k ? " down" : "";
      row.append(el("td", `stat-name${nat}`, STAT_LABELS[k]), el("td", "stat-value", String(c.stats[k])), el("td", "stat-pot", "★".repeat(c.potential[k]) + "☆".repeat(5 - c.potential[k])));
      table.append(row);
    }
    this.detail.append(el("h4", "", "Estadísticas"), table);

    if (c.passive) {
      const passive = el("div", "detail-passive");
      passive.append(el("strong", "", `✦ ${c.passive.name}: `), document.createTextNode(c.passive.description));
      this.detail.append(el("h4", "", "Habilidad pasiva"), passive);
    }

    // Habilidades: equipar hasta 4
    this.detail.append(el("h4", "", "Habilidades (equipa hasta 4)"));
    const abilities = el("div", "abilities");
    const equipped = new Set(c.equipped);
    for (const a of c.learned) {
      const label = el("label", "ability");
      const box = el("input", "");
      box.type = "checkbox";
      box.checked = equipped.has(a.id);
      box.addEventListener("change", () => {
        if (box.checked) equipped.add(a.id);
        else equipped.delete(a.id);
        save.disabled = equipped.size < 1 || equipped.size > 4;
      });
      const color = this.fmt.data.elements.get(a.element)?.color ?? "#888";
      const text = el("span", "", `${a.name} · ${a.category === "status" ? "estado" : `poder ${a.power}`} · Éter ${a.etherCost}`);
      text.style.borderLeft = `4px solid ${color}`;
      text.title = a.description;
      label.append(box, text);
      abilities.append(label);
    }
    const save = el("button", "btn small", "Guardar habilidades");
    save.addEventListener("click", () => void this.run(() => this.client.setAbilities(c.id, [...equipped])));
    abilities.append(save);
    this.detail.append(abilities);

    // Senda (especialización)
    this.detail.append(el("h4", "", "Senda"));
    if (c.canChoosePath) {
      const paths = el("div", "paths");
      for (const p of c.availablePaths) {
        const b = el("button", `btn small${c.path?.id === p.id ? " active" : ""}`, p.name);
        b.title = p.description;
        b.disabled = c.path?.id === p.id;
        b.addEventListener("click", () => void this.run(() => this.client.choosePath(c.id, p.id), `${c.displayName} sigue ahora la Senda ${p.name}.`));
        paths.append(b);
      }
      this.detail.append(paths);
    } else {
      this.detail.append(el("div", "muted", c.path ? c.path.name : `Se desbloquea al nivel ${this.fmt.data.progression.pathUnlockLevel}. Opciones: ${c.availablePaths.map((p) => p.name).join(", ") || "ninguna"}.`));
    }

    // Evoluciones
    if (c.evolutions.length) {
      this.detail.append(el("h4", "", "Evolución"));
      for (const evo of c.evolutions) {
        const row = el("div", "evo");
        row.append(el("span", "", `${evo.toName}: ${evo.requirement}`));
        const b = el("button", "btn small primary", "Evolucionar");
        b.disabled = !evo.ready;
        b.title = evo.ready ? "" : "Aún no se cumplen los requisitos";
        b.addEventListener("click", () => void this.run(async () => {
          const r = await this.client.evolve(c.id, evo.to, this.region());
          this.bus.emit("toast", { text: `¡${r.from} ha evolucionado a ${r.to}!${r.learned.length ? ` Aprende ${r.learned.join(", ")}.` : ""}`, kind: "success" });
        }));
        row.append(b);
        this.detail.append(row);
      }
    }

    this.detail.append(el("div", "muted small", `Obtenida el ${new Date(c.caughtAt).toLocaleDateString("es")} a nivel ${c.caughtLevel} (${({ wild: "captura", starter: "inicial", gift: "regalo" } as const)[c.origin]}) · Vínculo ${c.bond}/${this.fmt.data.progression.maxBond}`));

    // Acciones
    const actions = el("div", "detail-actions");
    const fav = el("button", "btn small", c.favorite ? "★ Quitar favorito" : "☆ Favorito");
    fav.addEventListener("click", () => void this.run(() => this.client.setFavorite(c.id, !c.favorite)));
    const rename = el("button", "btn small", "Cambiar mote");
    rename.addEventListener("click", () => {
      const nick = window.prompt("Nuevo mote (vacío para quitarlo):", c.nickname ?? "");
      if (nick !== null) void this.run(() => this.client.rename(c.id, nick.trim() || null));
    });
    const move = el("button", "btn small", c.location === "party" ? "Enviar al almacén" : "Pasar al equipo");
    move.addEventListener("click", () => void this.run(() => (c.location === "party" ? this.client.moveToStorage(c.id) : this.client.moveToParty(c.id))));
    actions.append(fav, rename, move);
    this.detail.append(actions);
  }

  private renderCompare(): void {
    const [a, b] = this.compare.map((id) => this.find(id));
    if (!a) {
      this.detail.append(el("div", "col-empty", "Modo comparación: selecciona dos criaturas."));
      return;
    }
    const table = el("table", "stats compare");
    const head = el("tr", "");
    head.append(el("th", ""), el("th", "", `${a.displayName} (Nv. ${a.level})`), el("th", "", b ? `${b.displayName} (Nv. ${b.level})` : "—"));
    table.append(head);
    const rows: [string, (c: CreatureView) => number][] = [...STAT_KEYS.map((k) => [STAT_LABELS[k], (c: CreatureView) => c.stats[k]] as [string, (c: CreatureView) => number]), ["Potencial total", (c) => STAT_KEYS.reduce((s, k) => s + c.potential[k], 0)], ["Vínculo", (c) => c.bond]];
    for (const [label, get] of rows) {
      const row = el("tr", "");
      const va = get(a);
      const vb = b ? get(b) : null;
      row.append(el("td", "stat-name", label), el("td", `stat-value${vb !== null && va > vb ? " better" : ""}`, String(va)), el("td", `stat-value${vb !== null && vb > va ? " better" : ""}`, vb === null ? "—" : String(vb)));
      table.append(row);
    }
    this.detail.append(table);
  }

  private renderCodexList(): void {
    const codex = this.codex;
    if (!codex) return;
    this.list.append(el("div", "codex-summary", `Vistas ${codex.seen} · Capturadas ${codex.caught} · Total ${codex.total}`));
    for (const e of codex.entries) {
      const card = el("button", `col-card codex ${e.status}${this.selected === e.speciesId ? " selected" : ""}`);
      card.append(e.status === "unknown" ? el("div", "portrait unknown", "?") : portraitImg(this.portrait(`creature:${e.speciesId}:normal`), `portrait${e.status === "seen" ? " silhouette" : ""}`));
      const info = el("div", "col-card-info");
      info.append(el("div", "col-card-name", `#${String(e.number).padStart(3, "0")} ${e.name ?? "???"}`));
      const badges = el("div", "badges");
      e.elements.forEach((x) => badges.append(this.fmt.elementBadge(x)));
      info.append(badges, el("div", "col-card-sub", e.status === "caught" ? `Capturada${e.owned ? ` · tienes ${e.owned}` : ""}` : e.status === "seen" ? "Vista" : "Sin descubrir"));
      card.append(info);
      card.addEventListener("click", () => {
        this.selected = e.speciesId;
        this.renderList();
        this.renderDetail();
      });
      this.list.append(card);
    }
  }

  private renderCodexDetail(): void {
    const e: CodexEntryView | undefined = this.codex?.entries.find((x) => x.speciesId === this.selected);
    if (!e) {
      this.detail.append(el("div", "col-empty", "Selecciona una entrada del Códice."));
      return;
    }
    if (e.status === "unknown") {
      this.detail.append(el("div", "col-empty", "Todavía no has visto esta criatura."));
      return;
    }
    const head = el("div", "detail-head");
    head.append(portraitImg(this.portrait(`creature:${e.speciesId}:normal`), `portrait big${e.status === "seen" ? " silhouette" : ""}`));
    const titles = el("div", "");
    const badges = el("div", "badges");
    e.elements.forEach((x) => badges.append(this.fmt.elementBadge(x)));
    if (e.rarity) badges.append(this.fmt.rarityBadge(e.rarity));
    titles.append(el("div", "detail-name", `#${String(e.number).padStart(3, "0")} ${e.name}`), badges);
    head.append(titles);
    this.detail.append(head);
    this.detail.append(el("p", "", e.description ?? "Captúrala para completar su entrada."));
    if (e.habitats.length) this.detail.append(el("div", "muted", `Hábitats: ${e.habitats.join(", ")}`));
    if (e.evolvesFrom) this.detail.append(el("div", "muted", `Evoluciona de ${e.evolvesFrom}`));
    if (e.firstSeenAt) this.detail.append(el("div", "muted small", `Vista por primera vez: ${new Date(e.firstSeenAt).toLocaleString("es")}`));
  }

  private find(id: string | null): CreatureView | undefined {
    if (!id || !this.data) return undefined;
    return [...this.data.party, ...this.data.storage].find((c) => c.id === id);
  }

  private async run(op: () => Promise<unknown>, successText?: string): Promise<void> {
    try {
      await op();
      if (successText) this.bus.emit("toast", { text: successText, kind: "success" });
    } catch (error) {
      this.toast(error);
    }
    await this.reload();
  }

  private toast(error: unknown): void {
    this.bus.emit("toast", { text: error instanceof ServerError ? error.message : "Error de conexión con el servidor.", kind: "error" });
  }
}
