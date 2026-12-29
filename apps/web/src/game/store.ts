import { create } from 'zustand';
import {
  Match, START_FEN, opposite,
  type ClockState, type Color, type DrawClaim, type MoveInput, type MoveRecord, type Outcome, type PromotionPiece, type RoomPhase, type TimeControl,
} from '@regnum/shared';

export type Mode = 'local' | 'ai' | 'online' | 'analysis';
export interface PlayerInfo { name: string; kind: 'human' | 'engine' | 'remote'; connected: boolean; disconnectedAt: number | null; ready: boolean }

/** O que cada modalidade precisa saber fazer. A interface e o tabuleiro só conhecem este contrato. */
export interface Controller {
  move(input: MoveInput): void;
  resign?(): void;
  offerDraw?(): void;
  acceptDraw?(): void;
  declineDraw?(): void;
  claimDraw?(): void;
  claimAbandon?(): void;
  offerRematch?(): void;
  declineRematch?(): void;
  undo?(): void;
  /** Nova partida com as mesmas condições. */
  again?(): void;
  dispose(): void;
}

export interface GameState {
  mode: Mode | null;
  /** Muda a cada nova partida: dispara a introdução e zera estados visuais. */
  session: number;
  initialFen: string;
  moves: readonly MoveRecord[];
  /** Meio-lance exibido. Igual a `moves.length` quando ao vivo. */
  cursor: number;
  orientation: Color;
  /** Lado que este navegador controla. */
  control: Color | 'both' | null;
  autoFlip: boolean;
  players: Record<Color, PlayerInfo>;
  timeControl: TimeControl;
  clock: ClockState | null;
  /** Diferença estimada entre o relógio do servidor e o local (ms). */
  clockOffset: number;
  startsAt: number | null;
  outcome: Outcome | null;
  /** Tela de encerramento dispensada para ver o tabuleiro. */
  outcomeDismissed: boolean;
  drawOffer: Color | null;
  claimable: DrawClaim | null;
  rematchOffer: Color | null;
  abandonAt: number | null;
  score: Record<Color, number> | null;
  phase: RoomPhase | null;
  roomId: string | null;
  connection: 'online' | 'reconnecting';
  thinking: boolean;
  /** Lance enviado, aguardando o servidor. */
  pending: MoveInput | null;
  selected: string | null;
  promotion: { from: string; to: string } | null;
}

const player = (name = ''): PlayerInfo => ({ name, kind: 'human', connected: true, disconnectedAt: null, ready: false });
export const blankGame: GameState = {
  mode: null, session: 0, initialFen: START_FEN, moves: [], cursor: 0, orientation: 'w', control: null, autoFlip: false,
  players: { w: player(), b: player() }, timeControl: { initial: 0, increment: 0 }, clock: null, clockOffset: 0, startsAt: null,
  outcome: null, outcomeDismissed: false, drawOffer: null, claimable: null, rematchOffer: null, abandonAt: null, score: null, phase: null, roomId: null,
  connection: 'online', thinking: false, pending: null, selected: null, promotion: null,
};

export const useGame = create<GameState>()(() => blankGame);
export const patchGame = (p: Partial<GameState>) => useGame.setState(p);

let controller: Controller | null = null;
export const getController = () => controller;
export function setController(c: Controller | null) { controller?.dispose(); controller = c; }

export function newSession(p: Partial<GameState>) {
  useGame.setState({ ...blankGame, session: useGame.getState().session + 1, ...p }, true);
}
export function endSession() {
  setController(null);
  useGame.setState({ ...blankGame, session: useGame.getState().session }, true);
}

// ── Seletores ────────────────────────────────────────────────────────────────

export const fenAt = (s: Pick<GameState, 'initialFen' | 'moves'>, ply: number) => (ply === 0 ? s.initialFen : s.moves[ply - 1]!.fen);
export const isLive = (s: GameState) => s.cursor === s.moves.length;
export const turnOf = (fen: string): Color => (fen.split(' ')[1] === 'b' ? 'b' : 'w');
export const gameNow = () => Date.now() + useGame.getState().clockOffset;

const cache = new Map<string, Match>();
/** Motor posicionado em uma FEN, para consultas de lances legais. */
export function probe(fen: string): Match {
  let m = cache.get(fen);
  if (!m) {
    m = new Match(fen);
    if (cache.size > 24) cache.delete(cache.keys().next().value!);
    cache.set(fen, m);
  }
  return m;
}

export function canMoveNow(s: GameState): Color | null {
  if (!s.mode || s.pending || s.promotion) return null;
  if (s.mode !== 'analysis' && (s.outcome || !isLive(s))) return null;
  if (s.mode === 'online' && s.phase !== 'playing') return null;
  const turn = turnOf(fenAt(s, s.cursor));
  return s.control === 'both' || s.control === turn ? turn : null;
}

export function legalTargets(s: GameState, from: string | null) {
  if (!from || !canMoveNow(s)) return [];
  return probe(fenAt(s, s.cursor)).legalMoves(from);
}

// ── Interação com o tabuleiro (comum a 2D e 3D) ──────────────────────────────

/** Tenta jogar de `from` a `to`. Devolve se o destino é legal. */
export function attemptMove(from: string, to: string): boolean {
  const s = useGame.getState();
  const target = legalTargets(s, from).find((m) => m.to === to);
  if (!target) return false;
  if (target.promotion) patchGame({ promotion: { from, to }, selected: null });
  else { patchGame({ selected: null }); controller?.move({ from, to }); }
  return true;
}
export function choosePromotion(piece: PromotionPiece | null) {
  const p = useGame.getState().promotion;
  patchGame({ promotion: null });
  if (p && piece) controller?.move({ ...p, promotion: piece });
}

/** Toque em uma casa: seleciona, troca a seleção ou joga. */
export function tapSquare(square: string): 'moved' | 'selected' | 'cleared' | 'none' {
  const s = useGame.getState();
  const color = canMoveNow(s);
  if (!color) { if (s.selected) patchGame({ selected: null }); return 'none'; }
  if (s.selected && s.selected !== square && attemptMove(s.selected, square)) return 'moved';
  const own = probe(fenAt(s, s.cursor)).pieces().some((p) => p.square === square && p.color === color);
  const next = own && s.selected !== square ? square : null;
  if (next !== s.selected) patchGame({ selected: next });
  return next ? 'selected' : s.selected ? 'cleared' : 'none';
}

export function seek(ply: number) {
  const s = useGame.getState();
  patchGame({ cursor: Math.max(0, Math.min(s.moves.length, ply)), selected: null, promotion: null });
}
export const flipBoard = () => patchGame({ orientation: opposite(useGame.getState().orientation) });
