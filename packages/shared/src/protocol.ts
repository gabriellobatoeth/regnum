import { z } from 'zod';
import type { ClockState, TimeControl } from './clock.ts';
import type { Color, DrawClaim, MoveRecord, Outcome } from './types.ts';

/** Contrato entre navegador e servidor. Toda entrada do cliente passa por estes esquemas. */

export const ROOM_ID = /^[A-Za-z0-9_-]{22}$/;
const square = z.string().regex(/^[a-h][1-8]$/);

export const timeControlSchema = z.object({
  initial: z.number().int().min(0).max(3 * 3600),
  increment: z.number().int().min(0).max(180),
}).strict().refine((t) => t.initial === 0 ? t.increment === 0 : t.initial >= 15, 'Controle de tempo inválido');

export const createRoomSchema = z.object({
  nickname: z.string().min(1).max(80),
  color: z.enum(['w', 'b', 'random']),
  timeControl: timeControlSchema,
}).strict();

export const joinRoomSchema = z.object({ nickname: z.string().min(1).max(80) }).strict();

export const authSchema = z.object({ roomId: z.string().regex(ROOM_ID), token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });

const base = { id: z.string().min(8).max(64) };
const inGame = { ...base, game: z.number().int().min(1) };

export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready'), ...base, ready: z.boolean() }).strict(),
  z.object({
    type: z.literal('move'), ...inGame, ply: z.number().int().min(1).max(20_000),
    from: square, to: square, promotion: z.enum(['q', 'r', 'b', 'n']).optional(),
  }).strict(),
  z.object({ type: z.literal('resign'), ...inGame }).strict(),
  z.object({ type: z.literal('draw-offer'), ...inGame }).strict(),
  z.object({ type: z.literal('draw-accept'), ...inGame }).strict(),
  z.object({ type: z.literal('draw-decline'), ...inGame }).strict(),
  z.object({ type: z.literal('draw-claim'), ...inGame }).strict(),
  z.object({ type: z.literal('claim-abandon'), ...inGame }).strict(),
  z.object({ type: z.literal('rematch-offer'), ...inGame }).strict(),
  z.object({ type: z.literal('rematch-decline'), ...inGame }).strict(),
]);

export type Action = z.infer<typeof actionSchema>;
/** Ação sem o identificador, que o transporte acrescenta. */
export type ActionInput = Action extends infer A ? (A extends Action ? Omit<A, 'id'> : never) : never;

export type RoomPhase = 'waiting' | 'lobby' | 'playing' | 'finished';

export interface PlayerView {
  nickname: string;
  connected: boolean;
  ready: boolean;
  /** Epoch do servidor em que caiu a conexão. */
  disconnectedAt: number | null;
}

export interface RoomView {
  roomId: string;
  phase: RoomPhase;
  /** Número da partida na sala; aumenta a cada revanche. */
  game: number;
  /** Revisão monotônica da sala. */
  rev: number;
  you: Color;
  players: Record<Color, PlayerView | null>;
  timeControl: TimeControl;
  clock: ClockState;
  fen: string;
  ply: number;
  drawOffer: Color | null;
  claimable: DrawClaim | null;
  rematchOffer: Color | null;
  outcome: Outcome | null;
  score: Record<Color, number>;
  startedAt: number | null;
  /** Instante em que o adversário ausente passa a poder ser declarado desistente. */
  abandonAt: number | null;
  serverNow: number;
}

export interface FullState extends RoomView { moves: MoveRecord[] }
export interface UpdateState extends RoomView { move: MoveRecord | null }

export type ErrorCode =
  | 'invalid' | 'unauthorized' | 'not-found' | 'full' | 'not-your-turn' | 'illegal-move' | 'stale'
  | 'wrong-phase' | 'rate-limited' | 'not-allowed' | 'expired' | 'server-busy' | 'origin';

export type Ack = { ok: true; duplicate?: boolean; rev: number } | { ok: false; error: ErrorCode };

export interface ServerEvents {
  state: (s: FullState) => void;
  update: (s: UpdateState) => void;
  closed: (e: { reason: 'expired' }) => void;
}
export interface ClientEvents {
  action: (a: unknown, ack: (r: Ack) => void) => void;
  sync: (ack: (s: FullState) => void) => void;
  time: (ack: (serverNow: number) => void) => void;
}

export interface RoomSummary {
  roomId: string;
  status: 'open' | 'full';
  host: string;
  guestColor: Color;
  timeControl: TimeControl;
}
export interface SeatCredentials { roomId: string; token: string; color: Color }

/** Prazo máximo de guarda de partidas encerradas. Aplicado pelo servidor e citado no aviso de privacidade. */
export const GAME_RETENTION_DAYS = 30;
