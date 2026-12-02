import type { CreatureView } from "@aetherbound/server-core";

export type SortKey = "recent" | "level" | "name" | "rarity" | "species";

export interface CollectionQuery {
  readonly text: string;
  readonly element: string | null;
  readonly rarity: string | null;
  readonly favoritesOnly: boolean;
  readonly sort: SortKey;
}

export const EMPTY_QUERY: CollectionQuery = { text: "", element: null, rarity: null, favoritesOnly: false, sort: "recent" };

const normalize = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/**
 * Filtra, busca y ordena criaturas ya enviadas por el servidor. Es solo
 * presentación (no cambia nada), por eso se hace en el cliente.
 * La búsqueda ignora mayúsculas y tildes, y mira mote, especie y naturaleza.
 */
export function queryCollection(list: readonly CreatureView[], q: CollectionQuery, rarityOrder: ReadonlyMap<string, number>): CreatureView[] {
  const text = normalize(q.text.trim());
  const filtered = list.filter((c) => {
    if (q.favoritesOnly && !c.favorite) return false;
    if (q.element && !c.elements.includes(q.element)) return false;
    if (q.rarity && c.rarity !== q.rarity) return false;
    if (text && !normalize(`${c.displayName} ${c.speciesName} ${c.nature.name}`).includes(text)) return false;
    return true;
  });
  const cmp: Record<SortKey, (a: CreatureView, b: CreatureView) => number> = {
    recent: (a, b) => b.caughtAt.localeCompare(a.caughtAt),
    level: (a, b) => b.level - a.level || a.displayName.localeCompare(b.displayName),
    name: (a, b) => a.displayName.localeCompare(b.displayName, "es"),
    rarity: (a, b) => (rarityOrder.get(b.rarity) ?? 0) - (rarityOrder.get(a.rarity) ?? 0) || b.level - a.level,
    species: (a, b) => a.speciesName.localeCompare(b.speciesName, "es") || b.level - a.level,
  };
  return [...filtered].sort((a, b) => (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || cmp[q.sort](a, b));
}
