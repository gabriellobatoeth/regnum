import { Chess, validateFen, type Square } from 'chess.js';
import { canPossiblyMate, isBlockedPawnFortress, isMaterialDead, type Grid } from './deadPosition.ts';
import { opposite, type Color, type DrawClaim, type MoveInput, type MoveRecord, type Outcome, type PieceType } from './types.ts';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export interface PlacedPiece { square: string; type: PieceType; color: Color }

/**
 * Motor de regras do REGNUM. chess.js valida os lances; esta classe acrescenta
 * a distinção FIDE entre empates automáticos (9.6) e reivindicáveis (9.2, 9.3),
 * posições mortas por bloqueio e a análise de mate possível em queda de seta.
 */
export class Match {
  readonly initialFen: string;
  private chess: Chess;
  private records: MoveRecord[] = [];
  private keys: string[] = [];

  constructor(initialFen: string = START_FEN) {
    this.chess = new Chess(initialFen);
    this.initialFen = this.chess.fen();
    this.keys.push(this.positionKey());
  }

  static replay(initialFen: string, moves: MoveInput[]): Match {
    const m = new Match(initialFen);
    for (const mv of moves) if (!m.move(mv)) throw new Error(`Lance inválido no histórico: ${mv.from}${mv.to}`);
    return m;
  }

  private positionKey() { return this.chess.fen().split(' ').slice(0, 4).join(' '); }

  get fen() { return this.chess.fen(); }
  get turn(): Color { return this.chess.turn(); }
  get ply() { return this.records.length; }
  get history(): readonly MoveRecord[] { return this.records; }
  get grid(): Grid { return this.chess.board() as Grid; }
  get inCheck() { return this.chess.inCheck(); }
  get halfmoveClock() { return Number(this.chess.fen().split(' ')[4]); }
  get repetitions() {
    const last = this.keys[this.keys.length - 1];
    return this.keys.reduce((n, k) => n + (k === last ? 1 : 0), 0);
  }

  pieces(): PlacedPiece[] {
    return this.chess.board().flat().filter((p) => p !== null).map((p) => ({ square: p.square, type: p.type, color: p.color }));
  }

  kingSquare(color: Color): string | null {
    return this.pieces().find((p) => p.type === 'k' && p.color === color)?.square ?? null;
  }

  legalMoves(from?: string): { from: string; to: string; captured: boolean; promotion: boolean }[] {
    const moves = from ? this.chess.moves({ square: from as Square, verbose: true }) : this.chess.moves({ verbose: true });
    const seen = new Set<string>();
    const out: { from: string; to: string; captured: boolean; promotion: boolean }[] = [];
    for (const m of moves) {
      const key = m.from + m.to;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ from: m.from, to: m.to, captured: !!m.captured, promotion: !!m.promotion });
    }
    return out;
  }

  isLegal(input: MoveInput): boolean {
    return this.chess.moves({ square: input.from as Square, verbose: true })
      .some((m) => m.to === input.to && (m.promotion ?? undefined) === (input.promotion ?? undefined));
  }

  /** Aplica o lance; devolve `null` se for ilegal (inclusive promoção sem peça escolhida). */
  move(input: MoveInput): MoveRecord | null {
    if (!this.isLegal(input)) return null;
    const m = this.chess.move({ from: input.from, to: input.to, promotion: input.promotion });
    const record: MoveRecord = {
      ply: this.records.length + 1, san: m.san, from: m.from, to: m.to, piece: m.piece, color: m.color,
      check: this.chess.inCheck(), fen: this.chess.fen(),
    };
    if (m.promotion) record.promotion = m.promotion as MoveRecord['promotion'];
    if (m.captured) {
      record.captured = m.captured;
      record.capturedSquare = m.isEnPassant() ? m.to[0]! + m.from[1]! : m.to;
    }
    if (m.isKingsideCastle()) record.castle = 'k';
    if (m.isQueensideCastle()) record.castle = 'q';
    this.records.push(record);
    this.keys.push(this.positionKey());
    return record;
  }

  undo(): MoveRecord | null {
    if (!this.records.length) return null;
    this.chess.undo();
    this.keys.pop();
    return this.records.pop()!;
  }

  /** Término que não depende de reivindicação. Mate prevalece sobre os 75 lances. */
  automaticOutcome(): Outcome | null {
    if (this.chess.isCheckmate()) return { winner: opposite(this.turn), reason: 'checkmate' };
    if (this.chess.isStalemate()) return { winner: null, reason: 'stalemate' };
    if (this.isDeadPosition()) return { winner: null, reason: 'dead-position' };
    if (this.repetitions >= 5) return { winner: null, reason: 'fivefold' };
    if (this.halfmoveClock >= 150) return { winner: null, reason: 'seventyfive' };
    return null;
  }

  isDeadPosition(): boolean {
    const grid = this.grid;
    return isMaterialDead(grid) || isBlockedPawnFortress(grid, this.fen.split(' ')[3] !== '-');
  }

  /** Empate que o jogador da vez pode reivindicar na posição atual. */
  claimableDraw(): DrawClaim | null {
    if (this.repetitions >= 3) return 'threefold';
    if (this.halfmoveClock >= 100) return 'fifty';
    return null;
  }

  /** Resultado quando a seta de `loser` cai. */
  timeoutOutcome(loser: Color): Outcome {
    const winner = opposite(loser);
    return canPossiblyMate(this.grid, winner) && !this.isDeadPosition()
      ? { winner, reason: 'timeout' }
      : { winner: null, reason: 'timeout-insufficient' };
  }

  clone(): Match { return Match.replay(this.initialFen, this.records); }
}

export function checkFen(fen: string): { ok: true; fen: string } | { ok: false; error: string } {
  const text = fen.trim().replace(/\s+/g, ' ');
  // Aceita FEN abreviado (apenas a posição), comum em sites de problemas.
  const parts = text.split(' ');
  const full = [parts[0] ?? '', parts[1] ?? 'w', parts[2] ?? '-', parts[3] ?? '-', parts[4] ?? '0', parts[5] ?? '1'].join(' ');
  const v = validateFen(full);
  if (!v.ok) return { ok: false, error: v.error ?? 'FEN inválido' };
  try {
    const c = new Chess(full);
    // O lado que não joga não pode estar em xeque.
    const flipped = full.split(' ');
    flipped[1] = c.turn() === 'w' ? 'b' : 'w';
    flipped[3] = '-';
    if (new Chess(flipped.join(' ')).inCheck()) return { ok: false, error: 'O rei do lado que não tem a vez está em xeque.' };
    return { ok: true, fen: c.fen() };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'FEN inválido' };
  }
}

const VALUES: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Diferença de material do ponto de vista das brancas. */
export function materialBalance(fen: string): number {
  let sum = 0;
  for (const ch of fen.split(' ')[0]!) {
    const v = VALUES[ch.toLowerCase() as PieceType];
    if (v) sum += ch === ch.toLowerCase() ? -v : v;
  }
  return sum;
}
