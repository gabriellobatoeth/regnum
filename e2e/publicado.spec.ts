import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { createRoom, join, play, player, ready, seesMoves } from './helpers';

/** Valida um endereço já publicado: REGNUM_URL=https://… npm run test:publicado */
const BASE = process.env.REGNUM_URL ?? '';
const open = (browser: Parameters<typeof player>[0]) => player(browser, { ignoreHTTPSErrors: !!process.env.REGNUM_INSECURE }, BASE);
test.skip(!BASE, 'defina REGNUM_URL');

test('endereço público: HTTPS, WSS, convite, partida, atualização de página e terceiro barrado', async ({ browser }) => {
  const a = await open(browser), b = await open(browser), sockets: string[] = [];
  a.page.on('websocket', (w) => sockets.push(w.url()));
  const health = await a.page.request.get('/api/health');
  expect(await health.json()).toMatchObject({ ok: true });
  const url = await createRoom(a.page, 'Ana');
  expect(new URL(url).origin).toBe(new URL(BASE).origin);
  await join(b.page, url, 'Bruno');
  await ready(a.page, b.page);
  await play(a.page, b.page, 'e2e4 e7e5 g1f3');
  expect(sockets.some((s) => s.startsWith(BASE.startsWith('https') ? 'wss://' : 'ws://'))).toBe(true);
  await Promise.all([a.page.reload(), b.page.reload()]);
  await seesMoves([a.page, b.page], ['e4', 'e5', 'Nf3']);
  const c = await open(browser);
  await c.page.goto(url);
  await expect(c.page.getByRole('heading', { name: 'Esta sala já está completa' })).toBeVisible();
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('reinício do servidor no meio da partida', async ({ browser }) => {
  test.skip(!process.env.REGNUM_RESTART, 'defina REGNUM_RESTART com o comando que reinicia o servidor');
  const a = await open(browser), b = await open(browser);
  await join(b.page, await createRoom(a.page, 'Ana'), 'Bruno');
  await ready(a.page, b.page);
  await play(a.page, b.page, 'd2d4 d7d5');
  execSync(process.env.REGNUM_RESTART!);
  await expect(a.page.getByText('Reconectando')).toBeHidden({ timeout: 30_000 });
  await play(a.page, b.page, 'c2c4 e7e6', 2);
  await seesMoves([a.page, b.page], ['d4', 'd5', 'c4', 'e6']);
});
