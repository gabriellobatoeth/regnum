export type Color = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type PromotionPiece = 'q' | 'r' | 'b' | 'n';

export interface MoveInput {
  from: string;
  to: string;
  promotion?: PromotionPiece;
}

export interface MoveRecord extends MoveInput {
  /** Índice do meio-lance, começando em 1. */
  ply: number;
  san: string;
  piece: PieceType;
  color: Color;
  captured?: PieceType;
  /** Casa da peça capturada (difere de `to` no en passant). */
  capturedSquare?: string;
  castle?: 'k' | 'q';
  check: boolean;
  /** FEN resultante. */
  fen: string;
  /** Tempo restante de quem jogou, após o lance (ms). */
  clock?: number;
}

export type EndReason =
  | 'checkmate' | 'stalemate' | 'dead-position' | 'fivefold' | 'seventyfive'
  | 'threefold' | 'fifty' | 'agreement' | 'resignation'
  | 'timeout' | 'timeout-insufficient' | 'abandonment';

export interface Outcome {
  winner: Color | null;
  reason: EndReason;
}

export type DrawClaim = 'threefold' | 'fifty';

export const opposite = (c: Color): Color => (c === 'w' ? 'b' : 'w');
