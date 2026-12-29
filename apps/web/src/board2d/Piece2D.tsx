import type { Color, PieceType } from '@regnum/shared';
import shapes from '@/assets/silhouettes.json';

const KEY = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' } as const;
const INK = {
  w: { fill: '#ece3d0', stroke: '#2b2016', trim: '#b8904f' },
  b: { fill: '#1d1c20', stroke: '#c9bda6', trim: '#9a6c43' },
} as const;

/** No 2D as peças menores crescem um pouco a partir da base, para legibilidade. */
const GROW = { p: 1.2, r: 1.14, n: 1.1, b: 1.06, q: 1, k: 1 } as const;

/** Silhueta das próprias peças 3D, projetada a partir dos modelos. */
export function Piece2D({ type, color, className, plain }: { type: PieceType; color: Color; className?: string; plain?: boolean }) {
  const s = shapes[KEY[type]], ink = INK[color];
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden focusable="false">
      <g transform={`translate(50 94) scale(${GROW[type]}) translate(-50 -94)`}>
      <path d={s.body} fill={ink.fill} stroke={ink.stroke} strokeWidth={plain ? 2.4 : 2} strokeLinejoin="round" fillRule="evenodd" paintOrder="stroke" />
      {!plain && s.trim && <path d={s.trim} fill={ink.trim} fillRule="evenodd" />}
      </g>
    </svg>
  );
}
