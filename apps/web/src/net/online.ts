import { io, type Socket } from 'socket.io-client';
import { Match, type Ack, type ActionInput, type ClientEvents, type FullState, type MoveInput, type MoveRecord, type RoomView, type ServerEvents, type UpdateState } from '@regnum/shared';
import { newSession, patchGame, useGame, type Controller, type PlayerInfo } from '@/game/store';
import { t } from '@/i18n';
import { useUi } from '@/store/ui';
import { ApiError, dropSeat, errorText } from './api';

const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * Espelho local de uma sala. O servidor é a autoridade: este cliente antecipa o próprio
 * lance na tela e aceita, sem negociar, o estado que voltar.
 */
export class OnlineController implements Controller {
  private socket: Socket<ServerEvents, ClientEvents>;
  private rev = -1;
  private game = 0;
  private moves: MoveRecord[] = [];
  private started = false;
  /** Ação sem confirmação; é reenviada com o mesmo id após reconexão (o servidor é idempotente). */
  private unacked: (ActionInput & { id: string }) | null = null;
  private samples: { rtt: number; offset: number }[] = [];
  private syncTimer: ReturnType<typeof setInterval>;
  private onVisible = () => { if (document.visibilityState === 'visible') { if (!this.socket.connected) this.socket.connect(); void this.syncClock(); } };

  constructor(readonly roomId: string, token: string, private onFatal: (reason: 'not-found' | 'unauthorized' | 'expired') => void) {
    this.socket = io({
      path: '/ws', auth: { roomId, token }, transports: ['websocket', 'polling'],
      reconnection: true, reconnectionDelay: 400, reconnectionDelayMax: 4000, timeout: 10_000,
    });
    this.socket.on('connect', () => { patchGame({ connection: 'online' }); void this.syncClock(); this.resend(); });
    this.socket.on('disconnect', (reason) => { patchGame({ connection: 'reconnecting' }); if (reason === 'io server disconnect') this.socket.connect(); });
    this.socket.on('connect_error', (e) => {
      if (e.message === 'not-found' || e.message === 'unauthorized') { dropSeat(roomId); this.socket.close(); this.onFatal(e.message); }
      else { patchGame({ connection: 'reconnecting' }); if (!this.socket.active) setTimeout(() => this.socket.connect(), 2500); }
    });
    this.socket.on('state', (s) => this.applyFull(s));
    this.socket.on('update', (u) => this.applyUpdate(u));
    this.socket.on('closed', () => { dropSeat(roomId); this.socket.close(); this.onFatal('expired'); });
    this.syncTimer = setInterval(() => void this.syncClock(), 30_000);
    document.addEventListener('visibilitychange', this.onVisible);
    addEventListener('online', this.onVisible);
  }

  // ── Relógio: estima o deslocamento pela amostra de menor RTT ───────────────
  private async syncClock() {
    for (let i = 0; i < 4 && this.socket.connected; i++) {
      const sent = Date.now();
      const server = await new Promise<number | null>((r) => { this.socket.timeout(3000).emit('time', (err: Error | null, v: number) => r(err ? null : v)); });
      if (server !== null) {
        const now = Date.now(), rtt = now - sent;
        this.samples = [...this.samples, { rtt, offset: server + rtt / 2 - now }].slice(-12);
        const best = this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
        patchGame({ clockOffset: best.offset });
      }
      await new Promise((r) => setTimeout(r, 120));
    }
  }

  // ── Estado vindo do servidor ───────────────────────────────────────────────
  private applyFull(s: FullState) {
    if (s.rev < this.rev && s.game === this.game) return;
    this.moves = s.moves;
    this.apply(s, null);
  }
  private applyUpdate(u: UpdateState) {
    if (u.rev <= this.rev) return; // entrega repetida ou fora de ordem
    const next = u.move && u.move.ply === this.moves.length + 1 ? [...this.moves, u.move] : this.moves;
    if (u.game !== this.game || next.length !== u.ply) { this.socket.emit('sync', (s) => this.applyFull(s)); return; }
    this.moves = next;
    this.apply(u, u.move);
  }

  private apply(v: RoomView, move: MoveRecord | null) {
    const previous = useGame.getState();
    const fresh = !this.started || v.game !== this.game;
    const wasLive = previous.cursor >= previous.moves.length;
    this.rev = v.rev;
    if (!this.samples.length) patchGame({ clockOffset: v.serverNow - Date.now() });
    const who = (c: 'w' | 'b'): PlayerInfo => {
      const p = v.players[c];
      return { name: p?.nickname ?? '', kind: c === v.you ? 'human' : 'remote', connected: p?.connected ?? false, disconnectedAt: p?.disconnectedAt ?? null, ready: p?.ready ?? false };
    };
    const common = {
      phase: v.phase, players: { w: who('w'), b: who('b') }, clock: v.timeControl.initial ? v.clock : null, timeControl: v.timeControl,
      drawOffer: v.drawOffer, claimable: v.claimable, rematchOffer: v.rematchOffer, abandonAt: v.abandonAt, outcome: v.outcome, score: v.score,
      startsAt: v.phase === 'playing' ? v.startedAt : null, roomId: this.roomId, control: v.you, moves: this.moves,
    } as const;
    if (fresh) {
      const { clockOffset } = useGame.getState();
      this.started = true;
      this.game = v.game;
      newSession({ mode: 'online', ...common, clockOffset, orientation: v.you, cursor: this.moves.length });
    } else {
      const phaseChanged = previous.phase !== v.phase && v.phase === 'playing';
      patchGame({
        ...common, pending: this.unacked?.type === 'move' && this.moves.length < this.unacked.ply ? previous.pending : null,
        cursor: wasLive || phaseChanged ? this.moves.length : Math.min(previous.cursor, this.moves.length),
        ...(move && { selected: null, promotion: null }),
        ...(phaseChanged && { session: previous.session + 1 }),
      });
    }
  }

  // ── Ações ──────────────────────────────────────────────────────────────────
  private send(action: ActionInput, retryable = false) {
    const full = { ...action, id: uid() } as ActionInput & { id: string };
    if (retryable) this.unacked = full;
    if (!this.socket.connected && !retryable) return useUi.getState().toast(t.errors.network);
    if (this.socket.connected) this.transmit(full);
  }
  private transmit(a: ActionInput & { id: string }) {
    this.socket.timeout(6000).emit('action', a, (err: Error | null, ack: Ack) => {
      if (err) return; // sem confirmação: será reenviada ao reconectar
      if (this.unacked?.id === a.id) this.unacked = null;
      if (ack.ok) { if (a.type === 'move') patchGame({ pending: null }); return; }
      this.revert();
      useUi.getState().toast(errorText(new ApiError(ack.error)));
    });
  }
  private resend() { if (this.unacked) this.transmit(this.unacked); }
  private revert() { this.unacked = null; patchGame({ pending: null, moves: this.moves, cursor: this.moves.length }); }

  move(input: MoveInput) {
    const s = useGame.getState();
    if (this.unacked || s.phase !== 'playing') return;
    // Antecipação visual: o lance é validado aqui e aparece já; o servidor confirma ou desfaz.
    const local = Match.replay(s.initialFen, this.moves).move(input);
    if (!local) return;
    patchGame({ pending: input, moves: [...this.moves, local], cursor: this.moves.length + 1, selected: null });
    this.send({ type: 'move', game: this.game, ply: this.moves.length + 1, from: input.from, to: input.to, ...(input.promotion && { promotion: input.promotion }) }, true);
  }
  setReady(ready: boolean) { this.send({ type: 'ready', ready }); }
  resign() { this.send({ type: 'resign', game: this.game }); }
  offerDraw() { this.send({ type: 'draw-offer', game: this.game }); }
  acceptDraw() { this.send({ type: 'draw-accept', game: this.game }); }
  declineDraw() { this.send({ type: 'draw-decline', game: this.game }); }
  claimDraw() { this.send({ type: 'draw-claim', game: this.game }); }
  claimAbandon() { this.send({ type: 'claim-abandon', game: this.game }); }
  offerRematch() { this.send({ type: 'rematch-offer', game: this.game }); }
  declineRematch() { this.send({ type: 'rematch-decline', game: this.game }); }

  dispose() {
    clearInterval(this.syncTimer);
    document.removeEventListener('visibilitychange', this.onVisible);
    removeEventListener('online', this.onVisible);
    this.socket.removeAllListeners();
    this.socket.close();
  }
}
