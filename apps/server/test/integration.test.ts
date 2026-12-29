import { randomUUID } from 'node:crypto';
import { rmSync, mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io, type Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import type { Ack, ActionInput, ClientEvents, FullState, SeatCredentials, ServerEvents, UpdateState } from '@regnum/shared';
import { buildApp } from '../src/app.ts';
import { loadConfig, type Config } from '../src/config.ts';

/** Servidor HTTP/WebSocket real em porta efêmera, com clientes Socket.IO reais. */
type Client = Socket<ServerEvents, ClientEvents>;
const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => { for (const c of cleanups.splice(0).reverse()) await c(); });

async function serve(over: Partial<Config> = {}) {
  const cfg: Config = { ...loadConfig(), sqlitePath: ':memory:', databaseUrl: null, logLevel: 'silent', startDelayMs: 0, staticDir: '/nada', ...over };
  const built = await buildApp(cfg);
  await built.app.listen({ port: 0, host: '127.0.0.1' });
  let open = true;
  const stop = async () => { if (open) { open = false; await built.shutdown(); } };
  cleanups.push(stop);
  return { url: `http://127.0.0.1:${(built.app.server.address() as AddressInfo).port}`, stop, manager: built.manager };
}
const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

class Player {
  state!: FullState;
  updates: UpdateState[] = [];
  socket: Client;
  constructor(url: string, readonly seat: SeatCredentials) {
    this.socket = io(url, { path: '/ws', transports: ['websocket'], auth: { roomId: seat.roomId, token: seat.token }, reconnectionDelay: 50, forceNew: true });
    this.socket.on('state', (s) => { this.state = s; });
    this.socket.on('update', (u) => {
      this.updates.push(u);
      this.state = { ...u, moves: u.move ? [...this.state.moves, u.move] : this.state.moves };
    });
    cleanups.push(() => void this.socket.close());
  }
  ready() { return this.until((s) => !!s); }
  async until(pred: (s: FullState) => boolean, ms = 4000): Promise<FullState> {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (this.state && pred(this.state)) return this.state; await new Promise((r) => setTimeout(r, 5)); }
    throw new Error(`tempo esgotado; fase=${this.state?.phase} ply=${this.state?.ply}`);
  }
  raw(a: unknown): Promise<Ack> { return new Promise((r) => this.socket.emit('action', a, r)); }
  act(a: ActionInput) { return this.raw({ ...a, id: randomUUID() }); }
  move(uci: string) { return this.act({ type: 'move', game: this.state.game, ply: this.state.ply + 1, from: uci.slice(0, 2), to: uci.slice(2, 4) }); }
}

async function pair(url: string, timeControl = { initial: 600, increment: 0 }) {
  const host = (await (await post(`${url}/api/rooms`, { nickname: 'Ana', color: 'w', timeControl })).json()) as SeatCredentials;
  const guest = (await (await post(`${url}/api/rooms/${host.roomId}/join`, { nickname: 'Beto' })).json()) as SeatCredentials;
  const a = new Player(url, host), b = new Player(url, guest);
  await Promise.all([a.ready(), b.ready()]);
  await a.act({ type: 'ready', ready: true }); await b.act({ type: 'ready', ready: true });
  await Promise.all([a.until((s) => s.phase === 'playing'), b.until((s) => s.phase === 'playing')]);
  return { a, b, host, guest };
}

describe('sala e convite', () => {
  it('identificador e tokens têm entropia e o resumo não vaza credenciais', async () => {
    const { url } = await serve();
    const res = await post(`${url}/api/rooms`, { nickname: 'Ana', color: 'random', timeControl: { initial: 600, increment: 0 } });
    expect(res.status).toBe(201);
    const seat = (await res.json()) as SeatCredentials;
    expect(seat.roomId).toHaveLength(22);
    expect(seat.token).toHaveLength(43);
    const text = await (await fetch(`${url}/api/rooms/${seat.roomId}`)).text();
    expect(text).not.toContain(seat.token);
    expect(JSON.parse(text)).toMatchObject({ status: 'open', host: 'Ana' });
  });
  it('dez entradas simultâneas: exatamente uma ocupa a vaga', async () => {
    const { url } = await serve();
    const seat = (await (await post(`${url}/api/rooms`, { nickname: 'Ana', color: 'w', timeControl: { initial: 600, increment: 0 } })).json()) as SeatCredentials;
    const codes = (await Promise.all(Array.from({ length: 10 }, (_, i) => post(`${url}/api/rooms/${seat.roomId}/join`, { nickname: `P${i}` })))).map((r) => r.status);
    expect(codes.filter((c) => c === 201)).toHaveLength(1);
    expect(codes.filter((c) => c === 409)).toHaveLength(9);
  });
  it('recusa entradas inválidas, origem estranha, sala inexistente e excesso de criações', async () => {
    const { url } = await serve({ createPerMinute: 3 });
    const ok = { nickname: 'Ana', color: 'w', timeControl: { initial: 600, increment: 0 } };
    expect((await post(`${url}/api/rooms`, { ...ok, admin: true })).status).toBe(400);
    expect((await post(`${url}/api/rooms`, { ...ok, nickname: '\u200B' })).status).toBe(400);
    expect((await post(`${url}/api/rooms`, ok, { origin: 'https://malicioso.example' })).status).toBe(403);
    expect((await fetch(`${url}/api/rooms/${'x'.repeat(22)}`)).status).toBe(404);
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await post(`${url}/api/rooms`, ok)).status);
    expect(codes).toContain(429);
  });
  it('WebSocket recusa token errado, sala trocada e origem estranha', async () => {
    const { url } = await serve();
    const { host } = await pair(url);
    const other = (await (await post(`${url}/api/rooms`, { nickname: 'C', color: 'w', timeControl: { initial: 600, increment: 0 } })).json()) as SeatCredentials;
    const attempt = (auth: object, headers = {}) => new Promise<string>((r) => {
      const s = io(url, { path: '/ws', transports: ['websocket'], auth, extraHeaders: headers, reconnection: false, forceNew: true });
      cleanups.push(() => void s.close());
      s.on('connect', () => r('conectou')); s.on('connect_error', (e) => r(e.message));
    });
    expect(await attempt({ roomId: host.roomId, token: 'A'.repeat(43) })).toBe('unauthorized');
    expect(await attempt({ roomId: host.roomId, token: other.token })).toBe('unauthorized');
    expect(await attempt({ roomId: host.roomId })).toBe('unauthorized');
    expect(await attempt({ roomId: host.roomId, token: host.token }, { origin: 'https://malicioso.example' })).not.toBe('conectou');
    expect(await attempt({ roomId: host.roomId, token: host.token })).toBe('conectou');
  });
});

describe('partida em rede', () => {
  it('partida completa até o mate, com revanche e cores invertidas', async () => {
    const { url } = await serve();
    const { a, b } = await pair(url);
    for (const [p, m] of [[a, 'e2e4'], [b, 'e7e5'], [a, 'f1c4'], [b, 'b8c6'], [a, 'd1h5'], [b, 'g8f6'], [a, 'h5f7']] as const) {
      const ply = a.state.ply + 1;
      expect(await p.move(m)).toMatchObject({ ok: true });
      await Promise.all([a.until((s) => s.ply === ply), b.until((s) => s.ply === ply)]);
      expect(a.state.fen).toBe(b.state.fen);
    }
    expect(b.state.outcome).toEqual({ winner: 'w', reason: 'checkmate' });
    await a.act({ type: 'rematch-offer', game: 1 });
    await b.until((s) => s.rematchOffer === 'w');
    await b.act({ type: 'rematch-offer', game: 1 });
    await Promise.all([a.until((s) => s.game === 2), b.until((s) => s.game === 2)]);
    expect([a.state.you, b.state.you]).toEqual(['b', 'w']);
    expect((await b.move('d2d4')).ok).toBe(true);
  });
  it('jogador não controla as peças do outro; entradas malformadas não derrubam a sala', async () => {
    const { url } = await serve();
    const { a, b } = await pair(url);
    expect(await b.move('e2e4')).toMatchObject({ ok: false, error: 'not-your-turn' });
    for (const bad of [null, 7, {}, { type: 'move' }, { type: 'x', id: 'abcdefgh' }, { type: 'move', id: 'abcdefgh', game: 1, ply: 1, from: 'e2', to: 'e4', fen: 'x' }]) {
      expect(await a.raw(bad)).toEqual({ ok: false, error: 'invalid' });
    }
    expect((await a.move('e2e4')).ok).toBe(true);
  });
  it('rajada do mesmo lance aplica uma vez só; excesso é limitado', async () => {
    const { url } = await serve();
    const { a, b } = await pair(url);
    const mv = { type: 'move', id: randomUUID(), game: 1, ply: 1, from: 'e2', to: 'e4' };
    const acks = await Promise.all(Array.from({ length: 60 }, () => a.raw(mv)));
    expect(acks.filter((r) => r.ok && !r.duplicate)).toHaveLength(1);
    expect(acks.some((r) => !r.ok && r.error === 'rate-limited')).toBe(true);
    await b.until((s) => s.ply === 1);
    expect(b.updates.filter((u) => u.move)).toHaveLength(1);
  });
  it('queda e reconexão: adversário é avisado e o estado volta íntegro', async () => {
    const { url } = await serve();
    const { a, b, guest } = await pair(url);
    await a.move('e2e4');
    await b.until((s) => s.ply === 1);
    b.socket.close();
    await a.until((s) => s.players.b?.connected === false);
    expect(a.state.abandonAt).toBeGreaterThan(Date.now());
    const back = new Player(url, guest);
    await back.ready();
    expect(back.state.moves.map((m) => m.san)).toEqual(['e4']);
    expect(back.state.you).toBe('b');
    await a.until((s) => s.players.b?.connected === true && s.abandonAt === null);
    expect((await back.move('c7c5')).ok).toBe(true);
  });
  it('queda simultânea dos dois e retorno', async () => {
    const { url } = await serve();
    const { a, b, host, guest } = await pair(url);
    await a.move('d2d4');
    a.socket.close(); b.socket.close();
    await new Promise((r) => setTimeout(r, 60));
    const [a2, b2] = [new Player(url, host), new Player(url, guest)];
    await Promise.all([a2.ready(), b2.ready()]);
    await b2.move('d7d5');
    await a2.until((s) => s.ply === 2 && s.players.b!.connected);
    expect(a2.state.fen).toBe(b2.state.fen);
  });
  it('servidor encerra por tempo sem ação de ninguém, e os relógios concordam', async () => {
    const { url, manager } = await serve();
    const { a, b, host } = await pair(url, { initial: 15, increment: 0 });
    const room = (await manager.get(host.roomId))!;
    room.clock = { ...room.clock, w: 150, since: Date.now() };
    manager.commit(room);
    const [sa, sb] = await Promise.all([a.until((s) => !!s.outcome), b.until((s) => !!s.outcome)]);
    expect(sa.outcome).toEqual({ winner: 'b', reason: 'timeout' });
    expect(sa.clock).toEqual(sb.clock);
    expect(sa.clock.w).toBe(0);
  });
  it('salas são segregadas', async () => {
    const { url } = await serve();
    const [x, y] = [await pair(url), await pair(url)];
    await x.a.move('e2e4');
    await x.b.until((s) => s.ply === 1);
    expect([y.a.state.ply, y.b.state.ply]).toEqual([0, 0]);
    expect(await y.a.raw({ type: 'move', id: randomUUID(), game: 1, ply: 2, from: 'e7', to: 'e5' })).toMatchObject({ ok: false });
  });
  it('com o cabeçalho da borda, cada visitante tem cota própria; valor inválido cai na cota da conexão', async () => {
    const body = { nickname: 'Ana', color: 'w', timeControl: { initial: 600, increment: 0 } };
    const create = (url: string, ip: string) => post(`${url}/api/rooms`, body, { 'cf-connecting-ip': ip }).then((r) => r.status);
    const edge = await serve({ clientIpHeader: 'cf-connecting-ip', createPerMinute: 1 });
    expect([await create(edge.url, '203.0.113.7'), await create(edge.url, '203.0.113.7'), await create(edge.url, '2001:db8::9')]).toEqual([201, 429, 201]);
    expect([await create(edge.url, 'lixo'), await create(edge.url, 'outro lixo')]).toEqual([201, 429]);
    const direct = await serve({ createPerMinute: 1 }); // sem configuração, o cabeçalho é ignorado e não serve para burlar o limite
    expect([await create(direct.url, '203.0.113.7'), await create(direct.url, '203.0.113.8')]).toEqual([201, 429]);
  });
  it('arquivos estáticos não consomem a cota da API', async () => {
    const s = await serve();
    const codes = await Promise.all(Array.from({ length: 700 }, () => fetch(`${s.url}/assets/x.js`).then((r) => r.status)));
    expect(codes).not.toContain(429);
    expect((await fetch(`${s.url}/api/health`)).status).toBe(200);
  });
  it.each<[string, string | null]>([['sqlite', null], ...(process.env.TEST_DATABASE_URL ? [['postgres', process.env.TEST_DATABASE_URL] as [string, string]] : [])])('reinício do servidor preserva a partida (%s)', async (_kind, databaseUrl) => {
    const dir = mkdtempSync(join(tmpdir(), 'regnum-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const over = { sqlitePath: join(dir, 't.db'), databaseUrl: databaseUrl! };
    const first = await serve(over);
    const { a, host, guest } = await pair(first.url);
    await a.move('e2e4');
    await first.stop();
    const second = await serve(over);
    const [a2, b2] = [new Player(second.url, host), new Player(second.url, guest)];
    await Promise.all([a2.ready(), b2.ready()]);
    expect(b2.state.moves.map((m) => m.san)).toEqual(['e4']);
    expect((await b2.move('e7e5')).ok).toBe(true);
    await a2.until((s) => s.ply === 2);
  });
});
