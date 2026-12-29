import { useEffect, useMemo } from 'react';
import { fenAt, legalTargets, probe, tapSquare, useGame } from '@/game/store';
import { t } from '@/i18n';
import { setFx } from '@/three/fx';
import { squareLabel, squaresFor, useGridKeys } from './squares';

/** Grade invisível sobre o 3D: leva teclado e leitores de tela a todas as casas. */
export function KeyboardGrid() {
  const s = useGame();
  const squares = useMemo(() => squaresFor(s.orientation), [s.orientation]);
  const keys = useGridKeys(squares, tapSquare, (sq) => setFx({ cursor: sq }));
  const pieces = new Map(probe(fenAt(s, s.cursor)).pieces().map((p) => [p.square, p]));
  const legal = new Set(legalTargets(s, s.selected).map((m) => m.to));
  useEffect(() => () => setFx({ cursor: null }), []);
  return (
    <div className="sr-only" role="grid" aria-label={t.a11y.board} data-testid="board-3d" data-fen={fenAt(s, s.cursor)} onKeyDown={keys.onKeyDown} onBlur={() => setFx({ cursor: null })}>
      {squares.map((sq) => {
        const p = pieces.get(sq);
        return <button key={sq} type="button" role="gridcell" data-square={sq} tabIndex={keys.active === sq ? 0 : -1} onFocus={() => { keys.setActive(sq); setFx({ cursor: sq }); }} onClick={() => tapSquare(sq)}
          aria-selected={s.selected === sq} aria-label={squareLabel(sq, p && { id: '', tray: null, ...p }, s.selected === sq, legal.has(sq))} />;
      })}
    </div>
  );
}
