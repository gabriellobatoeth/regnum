import { useMemo, useRef, useState, type PointerEvent } from 'react';
import { audio } from '@/audio/engine';
import { attemptMove, canMoveNow, fenAt, legalTargets, patchGame, probe, tapSquare, turnOf, useGame } from '@/game/store';
import { piecesAt } from '@/game/timeline';
import { animationMs, useSettings } from '@/store/settings';
import { t } from '@/i18n';
import { Piece2D } from './Piece2D';
import css from './Board2D.module.css';
import { squareLabel, squaresFor, useGridKeys } from './squares';

/** Tabuleiro 2D completo: mesmo estado e mesmas regras do 3D, em DOM e SVG. */
export function Board2D({ size }: { size: number }) {
  const s = useGame();
  const { hints, coords, animation } = useSettings();
  const squares = useMemo(() => squaresFor(s.orientation), [s.orientation]);
  const pieces = useMemo(() => piecesAt(s.initialFen, s.moves, s.cursor), [s.initialFen, s.moves, s.cursor]);
  const grid = useRef<HTMLDivElement>(null);
  const press = useRef<{ id: number; x: number; y: number; from: string | null; square: string; moved: boolean } | null>(null);
  const [drag, setDrag] = useState<{ from: string; x: number; y: number; over: string | null } | null>(null);
  const keys = useGridKeys(squares, tapSquare);

  const last = s.moves[s.cursor - 1], fen = fenAt(s, s.cursor), match = probe(fen);
  const checked = match.inCheck ? match.kingSquare(turnOf(fen)) : null;
  const from = drag?.from ?? s.selected ?? s.promotion?.from ?? null;
  const legal = new Map(hints ? legalTargets(s, from).map((m) => [m.to, !!m.captured]) : []);
  const bySquare = new Map(pieces.filter((p) => p.square).map((p) => [p.square!, p]));

  const locate = (e: PointerEvent) => {
    const r = grid.current!.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    const inside = x >= 0 && x < 1 && y >= 0 && y < 1;
    return { x, y, square: inside ? squares[Math.floor(y * 8) * 8 + Math.floor(x * 8)]! : null };
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0 || press.current) return;
    const { square } = locate(e);
    if (!square) return;
    const color = canMoveNow(s), p = bySquare.get(square);
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, square, from: color && p?.color === color ? square : null, moved: false };
    grid.current!.setPointerCapture(e.pointerId);
    keys.setActive(square);
  };
  const move = (e: PointerEvent) => {
    const g = press.current;
    if (!g || g.id !== e.pointerId) return;
    if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) > 6) { g.moved = true; if (g.from) { patchGame({ selected: g.from }); audio.play('lift', 0.6); } }
    if (g.moved && g.from) { const l = locate(e); setDrag({ from: g.from, x: l.x, y: l.y, over: l.square }); }
  };
  const up = (e: PointerEvent) => {
    const g = press.current;
    if (!g || g.id !== e.pointerId) return;
    press.current = null; setDrag(null);
    if (e.type === 'pointercancel') return;
    if (!g.moved) { if (tapSquare(g.square) === 'selected') audio.play('lift', 0.4); return; }
    const { square } = locate(e);
    if (g.from && square !== g.from && !(square && attemptMove(g.from, square))) patchGame({ selected: null });
  };

  const inner = size - (coords ? 40 : 10), step = inner / 8, white = s.orientation === 'w';
  return (
    <div className={css.frame} data-coords={coords} style={{ width: size, height: size }}>
      {coords && Array.from({ length: 8 }, (_, i) => [
        <span key={`f${i}`} className={css.coord} style={{ left: 20 + step * i, width: step, bottom: 0, height: 20 }}>{'ABCDEFGH'[white ? i : 7 - i]}</span>,
        <span key={`r${i}`} className={css.coord} style={{ top: 20 + step * i, height: step, left: 0, width: 20 }}>{white ? 8 - i : i + 1}</span>,
      ])}
      <div style={{ position: 'relative', width: inner, height: inner }}>
        <div ref={grid} className={css.grid} role="grid" aria-label={t.a11y.board} data-testid="board-2d" onKeyDown={keys.onKeyDown}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          {squares.map((sq) => {
            const dark = (sq.charCodeAt(0) + Number(sq[1])) % 2 === 0, target = legal.get(sq);
            const cls = [css.square, dark && css.dark, last && (last.from === sq || last.to === sq) && css.last, from === sq && css.selected, checked === sq && css.check,
              target === false && css.legal, target === true && css.capture, drag?.over === sq && drag.from !== sq && css.hover].filter(Boolean).join(' ');
            return <button key={sq} type="button" role="gridcell" tabIndex={keys.active === sq ? 0 : -1} className={cls} style={{ ['--at' as string]: `${(sq.charCodeAt(0) * 37) % 101}% ${(Number(sq[1]) * 53) % 101}%` }} data-square={sq} aria-selected={from === sq}
              aria-label={squareLabel(sq, bySquare.get(sq), from === sq, target !== undefined)} onFocus={() => keys.setActive(sq)} />;
          })}
        </div>
        <div className={css.pieces}>
          {pieces.map((p) => {
            const i = p.square ? squares.indexOf(p.square) : -1, dragging = drag?.from === p.square && p.square !== null;
            const x = dragging ? drag.x * 8 - 0.5 : i % 8, y = dragging ? drag.y * 8 - 0.5 : Math.floor(i / 8);
            const ms = dragging ? 0 : animationMs(animation, 2);
            return <div key={p.id} className={`${css.piece} ${dragging ? css.dragging : ''}`} data-piece={p.square ? `${p.color}${p.type}` : undefined} data-at={p.square ?? undefined}
              style={{ transform: i < 0 ? undefined : `translate(${x * 100}%, ${y * 100}%)`, opacity: i < 0 ? 0 : 1, visibility: i < 0 ? 'hidden' : 'visible', transition: ms ? `transform ${ms}ms cubic-bezier(.45,.05,.3,1), opacity ${ms}ms, visibility 0s ${i < 0 ? ms : 0}ms` : 'none' }}>
              <Piece2D type={p.type} color={p.color} />
            </div>;
          })}
        </div>
      </div>
    </div>
  );
}
