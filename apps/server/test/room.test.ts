import { beforeEach, describe, expect, it } from 'vitest';
import type { Action, Color, TimeControl } from '@regnum/shared';
import { Room } from '../src/rooms/Room.ts';

const OPTS = { startDelayMs: 1000, lagCreditMs: 200, graceScale: 1 };
const T0 = 1_000_000;
let seq = 0;
const id = () => `acao-${++seq}`;

function make(timeControl: TimeControl = { initial: 180, increment: 2 }, start = true) {
  const room = new Room({ id: 'r'.repeat(22), timeControl, hostColor: 'w', host: { nickname: 'Ana', tokenHash: 'aa' }, now: T0 }, OPTS);
  room.join({ nickname: 'Beto', tokenHash: 'bb' }, T0);
  room.connect('host', T0); room.connect('guest', T0);
  if (start) for (const c of ['w', 'b'] as const) room.act(c, { type: 'ready', id: id(), ready: true }, T0);
  return room;
}
const mv = (room: Room, color: Color, uci: string, now: number, extra: Partial<Extract<Action, { type: 'move' }>> = {}) =>
  room.act(color, {
    type: 'move', id: id(), game: room.game, ply: room.match.ply + 1, from: uci.slice(0, 2), to: uci.slice(2, 4),
    ...(uci[4] ? { promotion: uci[4] as 'q' } : {}), ...extra,
  }, now);
const simple = (room: Room, color: Color, type: 'resign' | 'draw-offer' | 'draw-accept' | 'draw-decline' | 'draw-claim' | 'claim-abandon' | 'rematch-offer' | 'rematch-decline', now: number) =>
  room.act(color, { type, id: id(), game: room.game }, now);

describe('assentos', () => {
  it('a vaga é ocupada uma única vez', () => {
    const room = make(undefined, false);
    expect(room.join({ nickname: 'Intruso', tokenHash: 'cc' }, T0)).toBeNull();
    expect(room.colorOfToken('cc')).toBeNull();
    expect(room.colorOfToken('bb')).toBe('b');
  });
  it('só começa com os dois prontos, e cair no saguão desfaz a confirmação', () => {
    const room = make(undefined, false);
    room.act('w', { type: 'ready', id: id(), ready: true }, T0);
    room.disconnect('host', T0);
    room.act('b', { type: 'ready', id: id(), ready: true }, T0);
    expect(room.phase).toBe('lobby');
    room.connect('host', T0);
    room.act('w', { type: 'ready', id: id(), ready: true }, T0);
    expect(room.phase).toBe('playing');
  });
});

describe('lances', () => {
  let room: Room;
  beforeEach(() => { room = make(); });

  it('recusa lance fora da vez, ilegal, de outra partida e com numeração errada', () => {
    expect(mv(room, 'b', 'e7e5', T0)).toMatchObject({ ok: false, error: 'not-your-turn' });
    expect(mv(room, 'w', 'e2e5', T0)).toMatchObject({ ok: false, error: 'illegal-move' });
    expect(mv(room, 'w', 'e2e4', T0, { game: 2 })).toMatchObject({ ok: false, error: 'stale' });
    expect(mv(room, 'w', 'e2e4', T0, { ply: 3 })).toMatchObject({ ok: false, error: 'stale' });
    expect(room.match.ply).toBe(0);
  });
  it('é idempotente por identificador e por conteúdo', () => {
    const action = { type: 'move', id: 'mesmo-id', game: 1, ply: 1, from: 'e2', to: 'e4' } as const;
    expect(room.act('w', action, T0 + 1500)).toMatchObject({ ok: true, broadcast: 'update' });
    const clock = room.clock;
    expect(room.act('w', action, T0 + 1600)).toEqual({ ok: true, duplicate: true });
    expect(room.act('w', { ...action, id: 'outro-id' }, T0 + 1700)).toEqual({ ok: true, duplicate: true });
    expect(room.act('w', { ...action, id: 'terceiro', from: 'd2', to: 'd4' }, T0 + 1700)).toMatchObject({ ok: false, error: 'stale' });
    expect(room.match.ply).toBe(1);
    expect(room.clock).toBe(clock);
  });
  it('encerra em xeque-mate e bloqueia ações posteriores', () => {
    for (const [c, m] of [['w', 'f2f3'], ['b', 'e7e5'], ['w', 'g2g4'], ['b', 'd8h4']] as const) mv(room, c, m, T0 + 2000);
    expect(room.outcome).toEqual({ winner: 'b', reason: 'checkmate' });
    expect(room.clock.running).toBeNull();
    expect(mv(room, 'w', 'a2a3', T0 + 3000)).toMatchObject({ ok: false, error: 'wrong-phase' });
    expect(room.view('b', T0).score).toEqual({ w: 0, b: 1 });
  });
});

describe('relógio no servidor', () => {
  it('desconta só o tempo de quem joga, após a contagem inicial, com acréscimo', () => {
    const room = make();
    mv(room, 'w', 'e2e4', T0 + 1000 + 10_000);
    expect(room.clock.w).toBe(180_000 - 10_000 + 2000);
    mv(room, 'b', 'e7e5', T0 + 1000 + 15_000);
    expect(room.clock.b).toBe(180_000 - 5000 + 2000);
  });
  it('queda de seta encerra; lance atrasado é recusado', () => {
    const room = make();
    expect(room.nextFlagIn(T0)).toBeGreaterThanOrEqual(181_000);
    expect(mv(room, 'w', 'e2e4', T0 + 1000 + 180_001)).toMatchObject({ ok: false, error: 'wrong-phase', changed: true });
    expect(room.outcome).toEqual({ winner: 'b', reason: 'timeout' });
    expect(room.match.ply).toBe(0);
  });
  it('compensação de latência é limitada, mesmo com RTT inflado pelo cliente', () => {
    const room = make();
    room.reportRtt('host', 60_000);
    mv(room, 'w', 'e2e4', T0 + 1000 + 10_000);
    expect(room.clock.w).toBe(180_000 - 10_000 + 200 + 2000);
  });
});

describe('empates, abandono e revanche', () => {
  it('oferta, recusa, intervalo e aceite', () => {
    const room = make();
    expect(simple(room, 'b', 'draw-accept', T0).ok).toBe(false);
    expect(simple(room, 'w', 'draw-offer', T0).ok).toBe(true);
    expect(simple(room, 'w', 'draw-accept', T0).ok).toBe(false);
    expect(simple(room, 'b', 'draw-decline', T0).ok).toBe(true);
    expect(simple(room, 'w', 'draw-offer', T0)).toMatchObject({ ok: false, error: 'not-allowed' });
    expect(simple(room, 'b', 'draw-offer', T0).ok).toBe(true);
    expect(simple(room, 'w', 'draw-accept', T0).ok).toBe(true);
    expect(room.outcome).toEqual({ winner: null, reason: 'agreement' });
  });
  it('jogar recusa a oferta do adversário', () => {
    const room = make();
    simple(room, 'b', 'draw-offer', T0);
    mv(room, 'w', 'e2e4', T0 + 2000);
    expect(simple(room, 'w', 'draw-accept', T0 + 2000).ok).toBe(false);
  });
  it('reivindicação de empate só com posição repetida e na própria vez', () => {
    const room = make();
    expect(simple(room, 'w', 'draw-claim', T0).ok).toBe(false);
    const cycle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
    [...cycle, ...cycle].forEach((m, i) => mv(room, i % 2 ? 'b' : 'w', m, T0 + 2000));
    expect(room.outcome).toBeNull();
    expect(room.view('w', T0).claimable).toBe('threefold');
    expect(room.view('b', T0).claimable).toBeNull();
    expect(simple(room, 'b', 'draw-claim', T0).ok).toBe(false);
    expect(simple(room, 'w', 'draw-claim', T0).ok).toBe(true);
    expect(room.outcome).toEqual({ winner: null, reason: 'threefold' });
  });
  it('vitória por abandono só após a tolerância da modalidade', () => {
    const room = make();
    expect(simple(room, 'w', 'claim-abandon', T0 + 999_999)).toMatchObject({ ok: false });
    const room2 = make();
    room2.disconnect('guest', T0 + 1000);
    expect(simple(room2, 'w', 'claim-abandon', T0 + 60_000).ok).toBe(false);
    expect(simple(room2, 'w', 'claim-abandon', T0 + 61_000).ok).toBe(true);
    expect(room2.outcome).toEqual({ winner: 'w', reason: 'abandonment' });
  });
  it('segunda aba aberta mantém o jogador conectado', () => {
    const room = make();
    room.connect('guest', T0);
    room.disconnect('guest', T0);
    expect(room.view('w', T0).players.b?.connected).toBe(true);
  });
  it('revanche inverte as cores e preserva credenciais e placar', () => {
    const room = make();
    simple(room, 'w', 'resign', T0 + 2000);
    expect(simple(room, 'w', 'rematch-offer', T0 + 2000).ok).toBe(true);
    expect(room.phase).toBe('finished');
    expect(simple(room, 'b', 'rematch-offer', T0 + 2000)).toMatchObject({ ok: true, broadcast: 'state' });
    expect([room.game, room.phase, room.match.ply]).toEqual([2, 'playing', 0]);
    expect(room.colorOfToken('aa')).toBe('b');
    expect(room.view('w', T0).score).toEqual({ w: 1, b: 0 });
  });
});

describe('persistência', () => {
  it('restaura posição, relógios e credenciais sem debitar o tempo fora do ar', () => {
    const room = make();
    mv(room, 'w', 'e2e4', T0 + 11_000);
    mv(room, 'b', 'd7d5', T0 + 12_000);
    room.freezeClock(T0 + 20_000);
    const back = Room.restore(JSON.parse(JSON.stringify(room.snapshot())), OPTS, T0 + 900_000);
    expect(back.match.fen).toBe(room.match.fen);
    expect(back.clock.w).toBe(172_000 - 8000);
    expect(back.checkFlag(T0 + 900_000 + 1000)).toBe(false);
    expect(back.colorOfToken('bb')).toBe('b');
    expect(back.match.history[0]!.clock).toBe(172_000);
    expect(mv(back, 'w', 'e4d5', T0 + 901_000).ok).toBe(true);
  });
  it('expira salas abandonadas', () => {
    const room = make(undefined, false);
    room.disconnect('host', T0); room.disconnect('guest', T0);
    expect(room.expired(T0 + 59 * 60_000)).toBe(false);
    expect(room.expired(T0 + 61 * 60_000)).toBe(true);
  });
});
