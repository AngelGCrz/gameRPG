import type { StatKey, StatusKind, TimeOfDay, Weather } from "@aetherbound/game-core";
import type { GameData } from "@aetherbound/game-data";
import { el } from "./dom";

export const STAT_LABELS: Readonly<Record<StatKey, string>> = { hp: "Vida", atk: "Ataque", def: "Defensa", pow: "Poder", res: "Resistencia", spd: "Velocidad" };
export const STATUS_LABELS: Readonly<Record<StatusKind, string>> = { burn: "Quemado", paralysis: "Paralizado", sleep: "Dormido", poison: "Envenenado" };
export const TIME_LABELS: Readonly<Record<TimeOfDay, string>> = { dawn: "Amanecer", day: "Día", dusk: "Atardecer", night: "Noche" };
export const WEATHER_LABELS: Readonly<Record<Weather, string>> = { clear: "Despejado", rain: "Lluvia", storm: "Tormenta", fog: "Niebla", snow: "Nieve", heat: "Calor", none: "Interior" };

/** Utilidades de presentación que dependen de los datos de juego (nombres y colores). */
export class Formatter {
  constructor(readonly data: GameData) {}

  elementBadge(id: string): HTMLElement {
    const def = this.data.elements.get(id);
    const badge = el("span", "badge element", def?.name ?? id);
    badge.style.background = def?.color ?? "#888";
    return badge;
  }

  rarityBadge(id: string): HTMLElement {
    const def = this.data.rarities.get(id);
    const badge = el("span", "badge rarity", def?.name ?? id);
    badge.style.borderColor = def?.color ?? "#888";
    badge.style.color = def?.color ?? "#888";
    return badge;
  }

  variantBadge(variant: string): HTMLElement | null {
    if (variant === "prisma") return el("span", "badge variant prisma", "Prisma");
    if (variant === "alpha") return el("span", "badge variant alpha", "Alfa");
    return null;
  }

  itemName(id: string): string {
    return this.data.items.get(id)?.name ?? id;
  }

  speciesName(id: string): string {
    return this.data.species.get(id)?.name ?? id;
  }
}

export function bar(className: string, ratio: number, label?: string): HTMLElement {
  const outer = el("div", `bar ${className}`);
  const fill = el("div", "bar-fill");
  fill.style.width = `${Math.max(0, Math.min(1, ratio)) * 100}%`;
  outer.append(fill);
  if (label !== undefined) outer.append(el("span", "bar-label", label));
  return outer;
}

export function setBar(outer: HTMLElement, ratio: number, label?: string): void {
  const fill = outer.querySelector<HTMLElement>(".bar-fill");
  if (fill) {
    fill.style.width = `${Math.max(0, Math.min(1, ratio)) * 100}%`;
    fill.classList.toggle("low", ratio < 0.25);
    fill.classList.toggle("mid", ratio >= 0.25 && ratio < 0.5);
  }
  const text = outer.querySelector(".bar-label");
  if (text && label !== undefined) text.textContent = label;
}

export const portraitImg = (src: Promise<string>, className = "portrait"): HTMLImageElement => {
  const img = el("img", className);
  img.alt = "";
  void src.then((url) => (img.src = url));
  return img;
};
