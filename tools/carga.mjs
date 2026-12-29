// Teste de carga: `node tools/carga.mjs http://localhost:8080 200 20` (partidas simultâneas, segundos).
// O servidor precisa de CREATE_PER_MINUTE e JOIN_PER_MINUTE altos, pois tudo sai de um único IP.
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { io } from 'socket.io-client';
const [url = 'http://localhost:8080', games = '100', secs = '15'] = process.argv.slice(2);
const post = async (p, b) => { const r = await fetch(url + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); if (!r.ok) throw new Error(`${p} ${r.status}`); return r.json(); };
const seat = (s) => new Promise((ok, bad) => {
  const k = io(url, { path: '/ws', transports: ['websocket'], forceNew: true, auth: { roomId: s.roomId, token: s.token } });
  const me = { k, ply: 0, wait: null, act: (a) => new Promise((r) => k.emit('action', { ...a, id: randomUUID() }, r)) };
  k.on('state', (st) => { me.game = st.game; me.ply = st.ply; ok(me); }); k.on('update', (u) => { me.game = u.game; me.ply = u.ply; me.wait?.(); }); k.on('connect_error', bad);
});
const LINE = ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'b1c3', 'b8c6', 'c3b1', 'c6b8', 'e2e4', 'e7e5', 'g1f3', 'g8f6', 'd2d3', 'd7d6', 'c1g5', 'c8g4', 'b1c3', 'b8c6', 'a2a3', 'a7a6', 'h2h3', 'h7h6', 'g5h4', 'g4h5', 'f1e2', 'f8e7', 'e1g1', 'e8g8'];
const ack = [], relay = []; let errors = 0, moves = 0;
async function game(end) {
  const a = await post('/api/rooms', { nickname: 'Ana', color: 'w', timeControl: { initial: 3600, increment: 0 } });
  const [w, b] = await Promise.all([seat(a), post(`/api/rooms/${a.roomId}/join`, { nickname: 'Bruno' }).then(seat)]);
  await w.act({ type: 'ready', ready: true }); await b.act({ type: 'ready', ready: true });
  await new Promise((r) => setTimeout(r, 200 + Math.random() * 1000));
  for (let i = 0; i < LINE.length && Date.now() < end; i++) {
    const [me, other] = i % 2 ? [b, w] : [w, b], t = performance.now();
    const seen = new Promise((r) => { const check = () => other.ply > i && r(performance.now() - t); other.wait = check; });
    const res = await me.act({ type: 'move', game: 1, ply: i + 1, from: LINE[i].slice(0, 2), to: LINE[i].slice(2, 4) });
    if (!res.ok) { errors++; console.log(res.error); break; }
    ack.push(performance.now() - t); relay.push(await seen); moves++;
    await new Promise((r) => setTimeout(r, 300 + Math.random() * 500));
  }
  w.k.close(); b.k.close();
}
const t0 = Date.now(), end = t0 + secs * 1000, runs = [];
for (let i = 0; i < games; i++) { runs.push(game(end).catch((e) => { errors++; console.log(e.message); })); if (i % 20 === 19) await new Promise((r) => setTimeout(r, 40)); }
await Promise.all(runs);
const q = (v, p) => v.sort((x, y) => x - y)[Math.floor(v.length * p)]?.toFixed(1);
console.log(JSON.stringify({ partidas: +games, conexoes: games * 2, lances: moves, erros: errors, segundos: ((Date.now() - t0) / 1000).toFixed(1), confirmacao_ms: { p50: q(ack, .5), p95: q(ack, .95), p99: q(ack, .99) }, entrega_ao_adversario_ms: { p50: q(relay, .5), p95: q(relay, .95), p99: q(relay, .99) } }));
