import type { Color, MoveRecord, PieceType } from '@regnum/shared';

export interface PieceState {
  /** Identidade estável da peça ao longo da partida (sua casa de origem). */
  id: string;
  type: PieceType;
  color: Color;
  square: string | null;
  /** Ordem de captura entre as peças da mesma cor; `null` se está em jogo. */
  tray: number | null;
}

function fromFen(fen: string): PieceState[] {
  const out: PieceState[] = [];
  fen.split(' ')[0]!.split('/').forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') { f += Number(ch); continue; }
      const square = 'abcdefgh'[f]! + (8 - r);
      const type = ch.toLowerCase() as PieceType;
      out.push({ id: `${ch}${square}`, type, color: ch === type ? 'b' : 'w', square, tray: null });
      f++;
    }
  });
  return out;
}

/** Peças após `ply` meios-lances, com identidade preservada para animação e bandeja de capturas. */
export function piecesAt(initialFen: string, moves: readonly MoveRecord[], ply: number): PieceState[] {
  const pieces = fromFen(initialFen);
  const at = new Map(pieces.map((p) => [p.square!, p]));
  const taken: Record<Color, number> = { w: 0, b: 0 };
  const relocate = (from: string, to: string) => {
    const p = at.get(from)!;
    at.delete(from); at.set(to, p); p.square = to;
    return p;
  };
  for (const m of moves.slice(0, ply)) {
    if (m.capturedSquare) {
      const victim = at.get(m.capturedSquare)!;
      at.delete(m.capturedSquare);
      victim.square = null;
      victim.tray = taken[victim.color]++;
    }
    const p = relocate(m.from, m.to);
    if (m.promotion) p.type = m.promotion;
    if (m.castle) {
      const rank = m.from[1]!;
      if (m.castle === 'k') relocate(`h${rank}`, `f${rank}`); else relocate(`a${rank}`, `d${rank}`);
    }
  }
  return pieces;
}

const ORDER: Record<PieceType, number> = { q: 0, r: 1, b: 2, n: 3, p: 4, k: 5 };
export function capturedBy(pieces: PieceState[], color: Color): PieceState[] {
  return pieces.filter((p) => p.tray !== null && p.color !== color).sort((a, b) => ORDER[a.type] - ORDER[b.type]);
}
