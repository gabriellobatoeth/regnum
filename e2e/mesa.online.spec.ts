import { readFile } from 'node:fs/promises';
import { devices, expect, test } from '@playwright/test';
import { badNetwork, clockMs, createRoom, join, move, pieceAt, play, player, ready, seesMoves, square, startGame, swap } from './helpers';

test('partida completa entre dois navegadores: convite, mate, revanche e PGN', async ({ browser }) => {
  const { a, b, url } = await startGame(browser);
  expect(url).toMatch(/\/sala\/[A-Za-z0-9_-]{22}$/);
  // cada um vê as próprias peças embaixo
  await expect(a.page.locator('[data-testid="board-2d"] [data-square]').last()).toHaveAttribute('data-square', 'h1');
  await expect(b.page.locator('[data-testid="board-2d"] [data-square]').last()).toHaveAttribute('data-square', 'a8');
  // fora da vez, nada acontece
  await move(b.page, 'e7', 'e5');
  await expect(b.page.getByText('Nenhum lance ainda')).toBeVisible();
  await play(a.page, b.page, 'e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7');
  await seesMoves([a.page, b.page], ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#']);
  await expect(a.page.getByTestId('game-over')).toContainText('Vitória');
  await expect(b.page.getByTestId('game-over')).toContainText('Derrota');
  await expect(b.page.getByTestId('game-over')).toContainText('por xeque-mate');

  const [file] = await Promise.all([a.page.waitForEvent('download'), a.page.getByTestId('game-over').getByRole('button', { name: 'Exportar PGN' }).click()]);
  const pgn = await readFile(await file.path(), 'utf8');
  expect(pgn).toContain('[White "Ana"]'); expect(pgn).toContain('[Result "1-0"]'); expect(pgn).toMatch(/4\. (\{[^}]*\} )?Qxf7#/);

  await a.page.getByRole('button', { name: 'Pedir revanche' }).click();
  await expect(a.page.getByRole('button', { name: 'Revanche pedida' })).toBeDisabled();
  await expect(b.page.getByTestId('game-over')).toContainText('Ana pede revanche');
  await b.page.getByRole('button', { name: 'Aceitar revanche' }).click();
  // cores invertidas, tabuleiro novo e jogável
  await expect(a.page.getByTestId('game-over')).toBeHidden();
  await expect(b.page.locator('[data-testid="board-2d"] [data-square]').last()).toHaveAttribute('data-square', 'h1');
  await play(b.page, a.page, 'd2d4 d7d5');
  await seesMoves([a.page, b.page], ['d4', 'd5']);
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('convite usado não dá lugar a um terceiro', async ({ browser }) => {
  const { a, b, url } = await startGame(browser);
  const c = await player(browser);
  await c.page.goto(url);
  await expect(c.page.getByRole('heading', { name: 'Esta sala já está completa' })).toBeVisible();
  const id = new URL(url).pathname.split('/').pop();
  const res = await c.page.request.post(`/api/rooms/${id}/join`, { data: { nickname: 'Intruso' }, headers: { origin: 'http://localhost:8091' } });
  expect(res.status()).toBe(409);
  // credencial forjada no armazenamento local também não abre a sala
  await c.page.evaluate((r) => localStorage.setItem('regnum.seats', JSON.stringify({ [r!]: { token: 'x'.repeat(43), at: Date.now() } })), id);
  await c.page.goto(url);
  await expect(c.page.getByRole('heading', { name: 'Esta sala já está completa' })).toBeVisible();
  await play(a.page, b.page, 'e2e4 c7c5');
});

test('atualizar as duas páginas ao mesmo tempo preserva partida, lado e relógio', async ({ browser }) => {
  const { a, b } = await startGame(browser);
  await play(a.page, b.page, 'e2e4 c7c5 g1f3');
  await Promise.all([a.page.reload(), b.page.reload()]);
  await seesMoves([a.page, b.page], ['e4', 'c5', 'Nf3']);
  await expect(b.page.locator('[data-testid="board-2d"] [data-square]').last()).toHaveAttribute('data-square', 'a8');
  await play(b.page, a.page, 'd7d6 d2d4', 3);
  await seesMoves([a.page, b.page], ['e4', 'c5', 'Nf3', 'd6', 'd4']);
  await expect.poll(async () => Math.abs((await clockMs(a.page, 'b')) - (await clockMs(b.page, 'b')))).toBeLessThanOrEqual(1000);
});

test('queda de internet: aviso ao adversário, reconexão e lance pendente entregue uma única vez', async ({ browser }) => {
  const a = await player(browser), wire = await badNetwork(8200), b = await player(browser, {}, wire.url);
  try {
    const url = await createRoom(a.page, 'Ana');
    await join(b.page, swap(url, wire.url), 'Bruno');
    await ready(a.page, b.page);
    await play(a.page, b.page, 'e2e4');
    wire.cut();
    await expect(a.page.getByText('Bruno perdeu a conexão')).toBeVisible();
    await expect(b.page.getByText('Reconectando')).toBeVisible();
    await move(b.page, 'e7', 'e5'); // jogado sem rede: aparece já e segue quando a conexão volta
    await expect(pieceAt(b.page, 'e5')).toBeVisible();
    wire.restore();
    await expect(b.page.getByText('Reconectando')).toBeHidden({ timeout: 15_000 });
    await seesMoves([a.page, b.page], ['e4', 'e5']);
    await expect(a.page.getByText('Bruno perdeu a conexão')).toBeHidden();
    await play(a.page, b.page, 'g1f3 b8c6', 2);
  } finally { wire.close(); }
});

test('os dois caem ao mesmo tempo e retomam do servidor', async ({ browser }) => {
  const w1 = await badNetwork(8201), w2 = await badNetwork(8202), a = await player(browser, {}, w1.url), b = await player(browser, {}, w2.url);
  try {
    const url = await createRoom(a.page, 'Ana');
    await join(b.page, swap(url, w2.url), 'Bruno');
    await ready(a.page, b.page);
    await play(a.page, b.page, 'd2d4 d7d5');
    w1.cut(); w2.cut();
    await expect(a.page.getByText('Reconectando')).toBeVisible();
    w1.restore(); w2.restore();
    await play(a.page, b.page, 'c2c4 e7e6', 2);
    await seesMoves([a.page, b.page], ['d4', 'd5', 'c4', 'e6']);
  } finally { w1.close(); w2.close(); }
});

test('latência alta e variável (~500 ms ida e volta): lances em ordem e relógios sincronizados', async ({ browser }) => {
  const wire = await badNetwork(8203, 200, 100), a = await player(browser), b = await player(browser, {}, wire.url);
  try {
    const url = await createRoom(a.page, 'Ana', 'Brancas', '3+0');
    await join(b.page, swap(url, wire.url), 'Bruno');
    await ready(a.page, b.page);
    await play(a.page, b.page, 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6');
    await b.page.waitForTimeout(2500);
    const [x, y] = await Promise.all([clockMs(a.page, 'w'), clockMs(b.page, 'w')]);
    expect(Math.abs(x - y)).toBeLessThanOrEqual(1000);
  } finally { wire.close(); }
});

test('proposta de empate: recusada, depois aceita', async ({ browser }) => {
  const { a, b } = await startGame(browser);
  await play(a.page, b.page, 'e2e4 e7e5');
  await a.page.getByRole('button', { name: 'Propor empate' }).click();
  await expect(b.page.getByText('Ana propõe empate')).toBeVisible();
  await b.page.getByRole('button', { name: 'Recusar' }).click();
  await expect(b.page.getByText('Ana propõe empate')).toBeHidden();
  await play(a.page, b.page, 'g1f3 b8c6', 2);
  await b.page.getByRole('button', { name: 'Propor empate' }).click();
  await a.page.getByRole('button', { name: 'Aceitar' }).click();
  for (const p of [a.page, b.page]) await expect(p.getByTestId('game-over')).toContainText('por acordo');
});

test('abandono pede confirmação e encerra nos dois lados', async ({ browser }) => {
  const { a, b } = await startGame(browser);
  await a.page.getByRole('button', { name: 'Abandonar' }).click();
  await a.page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' }).click();
  await expect(a.page.getByTestId('game-over')).toBeHidden();
  await a.page.getByRole('button', { name: 'Abandonar' }).click();
  await a.page.getByRole('alertdialog').getByRole('button', { name: 'Abandonar' }).click();
  await expect(b.page.getByTestId('game-over')).toContainText('Vitória');
  await expect(b.page.getByTestId('game-over')).toContainText('por abandono');
  // engine só depois de encerrada
  await b.page.getByTestId('game-over').getByRole('button', { name: 'Analisar partida' }).click();
  await expect(b.page.getByTestId('eval')).toBeVisible();
});

test('a análise da engine não existe durante a partida online', async ({ browser }) => {
  const { a } = await startGame(browser);
  await expect(a.page.getByTestId('eval')).toHaveCount(0);
  await expect(a.page.getByRole('button', { name: 'Analisar partida' })).toHaveCount(0);
  expect(a.page.workers().filter((w) => w.url().includes('stockfish'))).toHaveLength(0);
});

test('ausência prolongada permite reivindicar a vitória', async ({ browser }) => {
  const { a, b } = await startGame(browser, '1+0'); // tolerância de teste: 5% de 30 s
  await play(a.page, b.page, 'e2e4');
  await b.ctx.close();
  await a.page.getByRole('button', { name: 'Reivindicar vitória' }).click({ timeout: 15_000 });
  await expect(a.page.getByTestId('game-over')).toContainText('por desconexão do adversário');
});

test('computador contra celular, com toque', async ({ browser }) => {
  const a = await player(browser), { defaultBrowserType: _d, ...phone } = devices['Pixel 7'];
  const b = await player(browser, phone);
  const url = await createRoom(a.page, 'Ana');
  await join(b.page, url, 'Bruno');
  await ready(a.page, b.page);
  await move(a.page, 'e2', 'e4');
  await expect(pieceAt(b.page, 'e4')).toBeVisible();
  await square(b.page, 'c7').tap(); await square(b.page, 'c5').tap();
  await seesMoves([a.page], ['e4', 'c5']);
  // nada transborda a tela
  expect(await b.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('apelido malicioso é exibido como texto', async ({ browser }) => {
  const a = await player(browser), b = await player(browser);
  const url = await createRoom(a.page, '<img src=x onerror=1>');
  await b.page.goto(url);
  await expect(b.page.locator('main img')).toHaveCount(0);
  await expect(b.page.getByText('convida você para uma partida')).toBeVisible();
});
