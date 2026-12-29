import type { Color, PieceType } from './types.ts';

/** Tabuleiro 8×8 indexado por [fileira 8→1][coluna a→h], como em chess.js `board()`. */
export type Grid = ({ type: PieceType; color: Color } | null)[][];

const on = (r: number, f: number) => r >= 0 && r < 8 && f >= 0 && f < 8;
const isDark = (r: number, f: number) => (r + f) % 2 === 1;
const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

interface Census { p: number; n: number; r: number; q: number; bLight: number; bDark: number; total: number }

function census(grid: Grid, color: Color): Census {
  const c: Census = { p: 0, n: 0, r: 0, q: 0, bLight: 0, bDark: 0, total: 0 };
  grid.forEach((row, r) => row.forEach((sq, f) => {
    if (!sq || sq.color !== color || sq.type === 'k') return;
    c.total++;
    if (sq.type === 'b') isDark(r, f) ? c.bDark++ : c.bLight++;
    else c[sq.type]++;
  }));
  return c;
}

/**
 * Há alguma sequência de lances legais em que `color` dá mate? (FIDE 6.9 / 5.2.2)
 * Usado para decidir se a queda de seta do adversário vale vitória ou empate.
 */
export function canPossiblyMate(grid: Grid, color: Color): boolean {
  const own = census(grid, color);
  const opp = census(grid, other(color));
  if (own.p || own.r || own.q) return true;
  if (own.total === 0) return false;
  if (own.n) {
    // Cavalo solitário só dá mate se o adversário tiver peça capaz de bloquear o próprio rei (a dama não serve).
    return own.total > 1 || opp.p + opp.n + opp.r + opp.bLight + opp.bDark > 0;
  }
  // Apenas bispos.
  if (own.bLight && own.bDark) return true;
  if (opp.p || opp.n) return true;
  return own.bLight ? opp.bDark > 0 : opp.bLight > 0;
}

/** Material com o qual nenhum dos lados pode dar mate. */
export function isMaterialDead(grid: Grid): boolean {
  return !canPossiblyMate(grid, 'w') && !canPossiblyMate(grid, 'b');
}

/**
 * Posição morta por bloqueio: apenas reis e peões, todos os peões travados,
 * nenhuma captura de peão possível e nenhum rei capaz de alcançar um peão capturável.
 *
 * O critério é conservador: só devolve `true` quando a morte da posição é demonstrável.
 */
export function isBlockedPawnFortress(grid: Grid, enPassantAvailable: boolean): boolean {
  if (enPassantAvailable) return false;
  const pawns: { r: number; f: number; color: Color }[] = [];
  const kings: Partial<Record<Color, { r: number; f: number }>> = {};
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const sq = grid[r]![f];
    if (!sq) continue;
    if (sq.type === 'p') pawns.push({ r, f, color: sq.color });
    else if (sq.type === 'k') kings[sq.color] = { r, f };
    else return false;
  }
  if (!pawns.length || !kings.w || !kings.b) return false;

  const attacked: Record<Color, Set<number>> = { w: new Set(), b: new Set() };
  for (const p of pawns) {
    const dir = p.color === 'w' ? -1 : 1;
    // Um rei à frente pode sair: só outro peão trava definitivamente.
    if (grid[p.r + dir]?.[p.f]?.type !== 'p') return false;
    for (const df of [-1, 1]) {
      if (!on(p.r + dir, p.f + df)) continue;
      const target = grid[p.r + dir]![p.f + df];
      if (target?.type === 'p' && target.color !== p.color) return false;
      attacked[p.color].add((p.r + dir) * 8 + p.f + df);
    }
  }

  for (const color of ['w', 'b'] as const) {
    const start = kings[color]!;
    const enemyAttacks = attacked[other(color)];
    const seen = new Set([start.r * 8 + start.f]);
    const stack = [start];
    while (stack.length) {
      const { r, f } = stack.pop()!;
      for (let dr = -1; dr <= 1; dr++) for (let df = -1; df <= 1; df++) {
        const nr = r + dr, nf = f + df, key = nr * 8 + nf;
        if (!on(nr, nf) || seen.has(key) || enemyAttacks.has(key)) continue;
        const sq = grid[nr]![nf];
        if (sq?.type === 'p') {
          if (sq.color !== color) return false; // peão indefeso alcançável
          continue;
        }
        seen.add(key);
        stack.push({ r: nr, f: nf });
      }
    }
  }
  return true;
}
