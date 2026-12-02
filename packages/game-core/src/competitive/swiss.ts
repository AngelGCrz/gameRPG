/** Emparejamientos de sistema suizo para torneos: por puntos, evitando revanchas, con descanso (bye). */
export interface SwissEntrant {
  readonly id: string;
  readonly points: number;
  readonly rating: number;
  readonly opponents: readonly string[];
  readonly hadBye: boolean;
}

export interface SwissRound {
  readonly pairs: readonly [string, string][];
  readonly bye: string | null;
}

export function swissPairings(entrants: readonly SwissEntrant[]): SwissRound {
  const pool = [...entrants].sort((a, b) => b.points - a.points || b.rating - a.rating || a.id.localeCompare(b.id));
  let bye: string | null = null;
  if (pool.length % 2 === 1) {
    // El descanso es para el peor clasificado que aún no lo haya tenido.
    for (let i = pool.length - 1; i >= 0; i--) {
      if (!pool[i]!.hadBye) {
        bye = pool.splice(i, 1)[0]!.id;
        break;
      }
    }
    if (bye === null) bye = pool.pop()!.id;
  }
  const pairs = pairUp(pool);
  return { pairs: pairs ?? greedyPairs(pool), bye };
}

/** Backtracking: empareja de arriba abajo evitando revanchas. */
function pairUp(pool: SwissEntrant[]): [string, string][] | null {
  if (pool.length === 0) return [];
  const [first, ...rest] = pool as [SwissEntrant, ...SwissEntrant[]];
  for (let i = 0; i < rest.length; i++) {
    const other = rest[i]!;
    if (first.opponents.includes(other.id)) continue;
    const remaining = [...rest.slice(0, i), ...rest.slice(i + 1)];
    const sub = pairUp(remaining);
    if (sub) return [[first.id, other.id], ...sub];
  }
  return null;
}

/** Si no hay emparejamiento sin revanchas posible, se permiten. */
function greedyPairs(pool: SwissEntrant[]): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 0; i + 1 < pool.length; i += 2) out.push([pool[i]!.id, pool[i + 1]!.id]);
  return out;
}

/** Rondas recomendadas para N jugadores: ⌈log2 N⌉. */
export const swissRounds = (players: number): number => Math.max(1, Math.ceil(Math.log2(Math.max(2, players))));
