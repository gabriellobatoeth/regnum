import {
  ABANDON_GRACE, Match, canPossiblyMate, categoryOf, createClock, hasFlagged, opposite, pressClock, remaining, startClock, stopClock,
  type Action, type ClockState, type Color, type ErrorCode, type FullState, type MoveInput, type MoveRecord, type Outcome,
  type PlayerView, type RoomPhase, type RoomView, type TimeControl, type UpdateState,
} from '@regnum/shared';
import { sameHash } from '../security.ts';

export type SeatId = 'host' | 'guest';

export interface Seat {
  id: SeatId;
  nickname: string;
  tokenHash: string;
  ready: boolean;
  score: number;
}

export interface RoomSnapshot {
  id: string;
  createdAt: number;
  updatedAt: number;
  phase: RoomPhase;
  game: number;
  rev: number;
  timeControl: TimeControl;
  seats: Record<Color, Seat | null>;
  hostColor: Color;
  moves: (MoveInput & { clock?: number })[];
  clock: ClockState;
  outcome: Outcome | null;
  startedAt: number | null;
  endedAt: number | null;
}

export interface RoomOptions { startDelayMs: number; lagCreditMs: number; graceScale: number }

export type ActionResult =
  | { ok: true; duplicate: true }
  | { ok: true; duplicate?: false; broadcast: 'state' | 'update'; move?: MoveRecord }
  | { ok: false; error: ErrorCode; changed?: boolean };

const fail = (error: ErrorCode, changed = false): ActionResult => ({ ok: false, error, changed });
const REMEMBERED_ACTIONS = 128;
/** Meios-lances entre duas ofertas de empate do mesmo jogador. */
const DRAW_OFFER_COOLDOWN = 6;

/**
 * Autoridade sobre uma sala. Não faz E/S nem lê o relógio do sistema: recebe `now`
 * em todas as operações, o que torna cada transição determinística e testável.
 */
export class Room {
  readonly id: string;
  readonly createdAt: number;
  updatedAt: number;
  phase: RoomPhase = 'waiting';
  game = 1;
  rev = 0;
  readonly timeControl: TimeControl;
  seats: Record<Color, Seat | null> = { w: null, b: null };
  hostColor: Color;
  match = new Match();
  clock: ClockState;
  outcome: Outcome | null = null;
  startedAt: number | null = null;
  endedAt: number | null = null;

  private drawOffer: Color | null = null;
  private lastDrawOffer: Record<Color, number> = { w: -Infinity, b: -Infinity };
  private rematchOffer: Color | null = null;
  private connections: Record<SeatId, number> = { host: 0, guest: 0 };
  private disconnectedAt: Record<SeatId, number | null> = { host: null, guest: null };
  private seenActions: string[] = [];

  constructor(init: { id: string; timeControl: TimeControl; hostColor: Color; host: Omit<Seat, 'id' | 'ready' | 'score'>; now: number }, private opts: RoomOptions) {
    this.id = init.id;
    this.createdAt = this.updatedAt = init.now;
    this.timeControl = init.timeControl;
    this.hostColor = init.hostColor;
    this.clock = createClock(init.timeControl);
    this.seats[init.hostColor] = { id: 'host', ready: false, score: 0, ...init.host };
  }

  // ─── Assentos ────────────────────────────────────────────────────────────

  /** Ocupa a única vaga. Atômico: o laço de eventos do Node não intercala esta função. */
  join(guest: Omit<Seat, 'id' | 'ready' | 'score'>, now: number): Color | null {
    const color = opposite(this.hostColor);
    if (this.phase !== 'waiting' || this.seats[color]) return null;
    this.seats[color] = { id: 'guest', ready: false, score: 0, ...guest };
    this.phase = 'lobby';
    this.touch(now);
    return color;
  }

  colorOfToken(tokenHash: string): Color | null {
    for (const c of ['w', 'b'] as const) if (this.seats[c] && sameHash(this.seats[c].tokenHash, tokenHash)) return c;
    return null;
  }

  colorOfSeat(id: SeatId): Color | null {
    return this.seats.w?.id === id ? 'w' : this.seats.b?.id === id ? 'b' : null;
  }

  connect(id: SeatId, now: number): void {
    this.connections[id]++;
    this.disconnectedAt[id] = null;
    this.touch(now);
  }

  disconnect(id: SeatId, now: number): void {
    this.connections[id] = Math.max(0, this.connections[id] - 1);
    if (this.connections[id] > 0) return;
    this.disconnectedAt[id] = now;
    const seat = this.seatById(id);
    if (seat && this.phase === 'lobby') seat.ready = false;
    if (this.rematchOffer && this.seats[this.rematchOffer]?.id === id) this.rematchOffer = null;
    this.touch(now);
  }

  get anyoneConnected() { return this.connections.host + this.connections.guest > 0; }
  private seatById(id: SeatId) { const c = this.colorOfSeat(id); return c && this.seats[c]; }

  // ─── Ações ───────────────────────────────────────────────────────────────

  act(color: Color, a: Action, now: number): ActionResult {
    const seat = this.seats[color];
    if (!seat) return fail('unauthorized');
    const key = `${seat.id}:${a.id}`;
    if (this.seenActions.includes(key)) return { ok: true, duplicate: true };
    const result = this.dispatch(color, seat, a, now);
    if (result.ok && !result.duplicate) {
      this.seenActions.push(key);
      if (this.seenActions.length > REMEMBERED_ACTIONS) this.seenActions.shift();
    }
    if ((result.ok && !result.duplicate) || (!result.ok && result.changed)) this.touch(now);
    return result;
  }

  private dispatch(color: Color, seat: Seat, a: Action, now: number): ActionResult {
    if (a.type === 'ready') return this.setReady(seat, a.ready, now);
    if (a.game !== this.game) return fail('stale');

    if (a.type === 'rematch-offer' || a.type === 'rematch-decline') {
      if (this.phase !== 'finished') return fail('wrong-phase');
      if (a.type === 'rematch-decline') { this.rematchOffer = null; return { ok: true, broadcast: 'update' }; }
      if (this.rematchOffer === opposite(color)) { this.startRematch(now); return { ok: true, broadcast: 'state' }; }
      this.rematchOffer = color;
      return { ok: true, broadcast: 'update' };
    }

    // Reenvio de um lance já aplicado (ex.: confirmação perdida na reconexão).
    if (a.type === 'move' && a.ply <= this.match.ply) {
      const past = this.match.history[a.ply - 1]!;
      const same = past.color === color && past.from === a.from && past.to === a.to && past.promotion === a.promotion;
      return same ? { ok: true, duplicate: true } : fail('stale');
    }
    if (this.phase !== 'playing') return fail('wrong-phase');
    if (this.checkFlag(now)) return fail('wrong-phase', true);

    switch (a.type) {
      case 'move': return this.applyMove(color, a, now);
      case 'resign': return this.finish({ winner: opposite(color), reason: 'resignation' }, now);
      case 'draw-offer': {
        if (this.drawOffer === opposite(color)) return this.finish({ winner: null, reason: 'agreement' }, now);
        if (this.drawOffer === color || this.match.ply - this.lastDrawOffer[color] < DRAW_OFFER_COOLDOWN) return fail('not-allowed');
        this.drawOffer = color;
        this.lastDrawOffer[color] = this.match.ply;
        return { ok: true, broadcast: 'update' };
      }
      case 'draw-accept':
        return this.drawOffer === opposite(color) ? this.finish({ winner: null, reason: 'agreement' }, now) : fail('not-allowed');
      case 'draw-decline':
        if (this.drawOffer !== opposite(color)) return fail('not-allowed');
        this.drawOffer = null;
        return { ok: true, broadcast: 'update' };
      case 'draw-claim': {
        const claim = this.match.claimableDraw();
        return claim && this.match.turn === color ? this.finish({ winner: null, reason: claim }, now) : fail('not-allowed');
      }
      case 'claim-abandon': {
        const at = this.abandonAt(color);
        if (at === null || now < at) return fail('not-allowed');
        const winner = canPossiblyMate(this.match.grid, color) ? color : null;
        return this.finish({ winner, reason: 'abandonment' }, now);
      }
    }
  }

  private setReady(seat: Seat, ready: boolean, now: number): ActionResult {
    if (this.phase !== 'lobby') return fail('wrong-phase');
    seat.ready = ready;
    if (this.seats.w?.ready && this.seats.b?.ready) { this.begin(now); return { ok: true, broadcast: 'state' }; }
    return { ok: true, broadcast: 'update' };
  }

  private applyMove(color: Color, a: Extract<Action, { type: 'move' }>, now: number): ActionResult {
    if (a.ply !== this.match.ply + 1) return fail('stale');
    if (this.match.turn !== color) return fail('not-your-turn');
    const input: MoveInput = { from: a.from, to: a.to };
    if (a.promotion) input.promotion = a.promotion;
    const move = this.match.move(input);
    if (!move) return fail('illegal-move');
    this.clock = pressClock(this.clock, color, now, this.lag[this.seats[color]!.id]);
    if (!this.clock.unlimited) move.clock = this.clock[color];
    // Jogar equivale a recusar a oferta pendente do adversário.
    if (this.drawOffer === opposite(color)) this.drawOffer = null;
    const auto = this.match.automaticOutcome();
    if (auto) this.finish(auto, now);
    return { ok: true, broadcast: 'update', move };
  }

  private begin(now: number): void {
    this.phase = 'playing';
    this.match = new Match();
    this.outcome = null;
    this.endedAt = null;
    this.drawOffer = this.rematchOffer = null;
    this.lastDrawOffer = { w: -Infinity, b: -Infinity };
    this.startedAt = now + this.opts.startDelayMs;
    this.clock = startClock(createClock(this.timeControl), 'w', this.startedAt);
  }

  private startRematch(now: number): void {
    this.game++;
    this.seats = { w: this.seats.b, b: this.seats.w };
    this.hostColor = opposite(this.hostColor);
    this.begin(now);
  }

  private finish(outcome: Outcome, now: number): ActionResult {
    this.clock = stopClock(this.clock, now);
    this.outcome = outcome;
    this.phase = 'finished';
    this.endedAt = now;
    this.drawOffer = null;
    if (outcome.winner) this.seats[outcome.winner]!.score += 1;
    else for (const c of ['w', 'b'] as const) this.seats[c]!.score += 0.5;
    return { ok: true, broadcast: 'update' };
  }

  // ─── Tempo ───────────────────────────────────────────────────────────────

  /** Latência compensável por jogador (ms), limitada por configuração. */
  private lag: Record<SeatId, number> = { host: 0, guest: 0 };
  reportRtt(id: SeatId, rtt: number): void {
    const capped = Math.min(this.opts.lagCreditMs, Math.max(0, rtt));
    this.lag[id] = this.lag[id] === 0 ? capped : this.lag[id] * 0.7 + capped * 0.3;
  }

  /** Encerra por queda de seta, se for o caso. */
  checkFlag(now: number): boolean {
    if (this.phase !== 'playing' || !hasFlagged(this.clock, now - this.flagCredit())) return false;
    this.finish(this.match.timeoutOutcome(this.clock.running!), now);
    this.touch(now);
    return true;
  }
  private flagCredit() {
    const seat = this.clock.running && this.seats[this.clock.running];
    return seat ? this.lag[seat.id] : 0;
  }
  /** Milissegundos até a próxima verificação de seta, ou `null`. */
  nextFlagIn(now: number): number | null {
    if (this.phase !== 'playing' || this.clock.unlimited || !this.clock.running) return null;
    return Math.max(0, this.clock.since - now) + remaining(this.clock, this.clock.running, now) + this.flagCredit() + 5;
  }

  /** Quando `color` poderá declarar o adversário ausente como desistente. */
  abandonAt(color: Color): number | null {
    const opp = this.seats[opposite(color)];
    if (this.phase !== 'playing' || !opp) return null;
    const since = this.disconnectedAt[opp.id];
    return since === null ? null : since + ABANDON_GRACE[categoryOf(this.timeControl)] * this.opts.graceScale;
  }

  expired(now: number): boolean {
    const idle = now - this.updatedAt;
    const HOUR = 3_600_000;
    if (this.phase === 'playing') return idle > (this.clock.unlimited ? 14 * 24 * HOUR : 8 * HOUR);
    if (this.phase === 'finished') return idle > 48 * HOUR;
    return idle > (this.anyoneConnected ? 6 : 1) * HOUR;
  }

  private touch(now: number) { this.rev++; this.updatedAt = now; }

  // ─── Visões ──────────────────────────────────────────────────────────────

  private player(c: Color): PlayerView | null {
    const s = this.seats[c];
    return s && { nickname: s.nickname, ready: s.ready, connected: this.connections[s.id] > 0, disconnectedAt: this.disconnectedAt[s.id] };
  }

  view(you: Color, now: number): RoomView {
    return {
      roomId: this.id, phase: this.phase, game: this.game, rev: this.rev, you,
      players: { w: this.player('w'), b: this.player('b') },
      timeControl: this.timeControl, clock: this.clock, fen: this.match.fen, ply: this.match.ply,
      drawOffer: this.drawOffer,
      claimable: this.phase === 'playing' && this.match.turn === you ? this.match.claimableDraw() : null,
      rematchOffer: this.rematchOffer, outcome: this.outcome,
      score: { w: this.seats.w?.score ?? 0, b: this.seats.b?.score ?? 0 },
      startedAt: this.startedAt, abandonAt: this.abandonAt(you), serverNow: now,
    };
  }
  fullState(you: Color, now: number): FullState { return { ...this.view(you, now), moves: [...this.match.history] }; }
  updateState(you: Color, now: number, move: MoveRecord | null): UpdateState { return { ...this.view(you, now), move }; }

  // ─── Persistência ────────────────────────────────────────────────────────

  snapshot(): RoomSnapshot {
    return {
      id: this.id, createdAt: this.createdAt, updatedAt: this.updatedAt, phase: this.phase, game: this.game, rev: this.rev,
      timeControl: this.timeControl, seats: this.seats, hostColor: this.hostColor, clock: this.clock,
      outcome: this.outcome, startedAt: this.startedAt, endedAt: this.endedAt,
      moves: this.match.history.map((m) => ({ from: m.from, to: m.to, ...(m.promotion && { promotion: m.promotion }), ...(m.clock !== undefined && { clock: m.clock }) })),
    };
  }

  /** Congela o tempo já consumido, para um desligamento ordenado. */
  freezeClock(now: number): void {
    if (this.phase !== 'playing' || this.clock.unlimited || !this.clock.running) return;
    const running = this.clock.running;
    this.clock = { ...this.clock, [running]: remaining(this.clock, running, now), since: Math.max(now, this.clock.since) };
  }

  /** Reconstrói a sala. O tempo em que o servidor esteve fora não é debitado de ninguém. */
  static restore(s: RoomSnapshot, opts: RoomOptions, now: number): Room {
    const host = s.seats[s.hostColor]!;
    const room = new Room({ id: s.id, timeControl: s.timeControl, hostColor: s.hostColor, host, now: s.createdAt }, opts);
    room.adopt(s, now);
    return room;
  }

  /** O registro gravado está adiante desta cópia? Compara o andamento da partida, e não `rev`, que conexões também incrementam. */
  isBehind(s: RoomSnapshot): boolean {
    if (s.game !== this.game) return s.game > this.game;
    if (s.moves.length !== this.match.ply) return s.moves.length > this.match.ply;
    if (s.outcome || this.outcome) return !!s.outcome && !this.outcome;
    const order: RoomPhase[] = ['waiting', 'lobby', 'playing', 'finished'];
    return order.indexOf(s.phase) > order.indexOf(this.phase);
  }

  /** Assume o estado gravado, preservando as conexões atuais. */
  adopt(s: RoomSnapshot, now: number): void {
    this.seats = s.seats;
    this.hostColor = s.hostColor;
    this.phase = s.phase;
    this.game = s.game;
    this.rev = Math.max(this.rev, s.rev);
    this.updatedAt = s.updatedAt;
    this.outcome = s.outcome;
    this.startedAt = s.startedAt;
    this.endedAt = s.endedAt;
    this.match = Match.replay(new Match().initialFen, s.moves);
    this.match.history.forEach((m, i) => { const c = s.moves[i]!.clock; if (c !== undefined) m.clock = c; });
    this.clock = s.clock.running ? { ...s.clock, since: Math.max(now, s.clock.since) } : s.clock;
    this.drawOffer = this.rematchOffer = null;
    this.lastDrawOffer = { w: -Infinity, b: -Infinity };
    for (const id of ['host', 'guest'] as const) this.disconnectedAt[id] = this.connections[id] > 0 ? null : now;
  }
}
