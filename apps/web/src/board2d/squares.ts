import type { Color, PieceType } from '@regnum/shared';
import { useCallback, useState, type KeyboardEvent } from 'react';
import { t } from '@/i18n';
import type { PieceState } from '@/game/timeline';

/** Casas em ordem de leitura para a orientação dada. */
export const squaresFor = (o: Color): string[] => {
  const out: string[] = [];
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) out.push('abcdefgh'[o === 'w' ? f : 7 - f]! + (o === 'w' ? 8 - r : r + 1));
  return out;
};
export const pieceName = (type: PieceType, color: Color) => `${t.pieces[type]} ${color === 'w' ? t.common.white : t.common.black}`;
export function squareLabel(sq: string, piece: PieceState | undefined, selected: boolean, legal: boolean) {
  return [sq, piece ? pieceName(piece.type, piece.color) : t.a11y.empty, selected && t.a11y.selected, legal && t.a11y.legal].filter(Boolean).join(', ');
}

/** Navegação por setas com foco único (roving tabindex). */
export function useGridKeys(squares: string[], onPick: (sq: string) => void, onFocus?: (sq: string | null) => void) {
  const [active, setActive] = useState(squares[squares.length - 4]!);
  const onKeyDown = useCallback((e: KeyboardEvent<HTMLElement>) => {
    const i = squares.indexOf(active), step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[e.key];
    if (step !== undefined) {
      e.preventDefault(); e.stopPropagation();
      const n = i + step;
      if (n < 0 || n > 63 || (Math.abs(step) === 1 && Math.floor(n / 8) !== Math.floor(i / 8))) return;
      setActive(squares[n]!); onFocus?.(squares[n]!);
      (e.currentTarget.children[n] as HTMLElement | undefined)?.focus();
    } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onPick(active); }
  }, [active, squares, onPick, onFocus]);
  return { active: squares.includes(active) ? active : squares[0]!, setActive, onKeyDown };
}
