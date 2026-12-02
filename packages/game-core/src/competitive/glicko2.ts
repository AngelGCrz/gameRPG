/**
 * Glicko-2 (Glickman, 2012). Calificación con desviación (incertidumbre) y
 * volatilidad. Se actualiza por "periodo": aquí, tras cada partida clasificatoria.
 */
export interface GlickoRating {
  readonly rating: number;
  readonly rd: number;
  readonly volatility: number;
}

export interface GlickoResult {
  readonly opponent: GlickoRating;
  /** 1 = victoria, 0,5 = empate, 0 = derrota. */
  readonly score: number;
}

const SCALE = 173.7178;

export function updateGlicko(player: GlickoRating, results: readonly GlickoResult[], tau = 0.5): GlickoRating {
  const mu = (player.rating - 1500) / SCALE;
  const phi = player.rd / SCALE;
  if (results.length === 0) {
    const phiStar = Math.sqrt(phi * phi + player.volatility * player.volatility);
    return { rating: player.rating, rd: phiStar * SCALE, volatility: player.volatility };
  }
  const g = (p: number) => 1 / Math.sqrt(1 + (3 * p * p) / (Math.PI * Math.PI));
  const E = (m: number, mj: number, pj: number) => 1 / (1 + Math.exp(-g(pj) * (m - mj)));
  let vInv = 0;
  let deltaSum = 0;
  for (const r of results) {
    const mj = (r.opponent.rating - 1500) / SCALE;
    const pj = r.opponent.rd / SCALE;
    const e = E(mu, mj, pj);
    vInv += g(pj) ** 2 * e * (1 - e);
    deltaSum += g(pj) * (r.score - e);
  }
  const v = 1 / vInv;
  const delta = v * deltaSum;

  // Nueva volatilidad (algoritmo de Illinois).
  const a = Math.log(player.volatility ** 2);
  const f = (x: number) => (Math.exp(x) * (delta ** 2 - phi ** 2 - v - Math.exp(x))) / (2 * (phi ** 2 + v + Math.exp(x)) ** 2) - (x - a) / tau ** 2;
  let A = a;
  let B: number;
  if (delta ** 2 > phi ** 2 + v) B = Math.log(delta ** 2 - phi ** 2 - v);
  else {
    let k = 1;
    while (f(a - k * tau) < 0) k++;
    B = a - k * tau;
  }
  let fA = f(A);
  let fB = f(B);
  for (let i = 0; i < 100 && Math.abs(B - A) > 1e-6; i++) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else fA /= 2;
    B = C;
    fB = fC;
  }
  const sigma = Math.exp(A / 2);
  const phiStar = Math.sqrt(phi ** 2 + sigma ** 2);
  const phiNew = 1 / Math.sqrt(1 / phiStar ** 2 + 1 / v);
  const muNew = mu + phiNew ** 2 * deltaSum;
  return { rating: muNew * SCALE + 1500, rd: phiNew * SCALE, volatility: sigma };
}

/** Reinicio suave de temporada: se acerca la calificación a la media y se aumenta la incertidumbre. */
export function seasonReset(r: GlickoRating, initial: number, keepFraction: number, minRd: number): GlickoRating {
  return { rating: initial + (r.rating - initial) * keepFraction, rd: Math.max(r.rd, minRd), volatility: r.volatility };
}
