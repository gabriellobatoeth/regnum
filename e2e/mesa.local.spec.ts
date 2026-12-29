import { readFile } from 'node:fs/promises';
import { devices, expect, test, type Page } from '@playwright/test';
import { move, pieceAt, player, sans, seesMoves, square } from './helpers';

const board = (p: Page) => p.locator('[data-testid="moves"] [data-ply]');
async function line(p: Page, uci: string, start = 0) { for (const [i, m] of uci.split(' ').entries()) { await move(p, m.slice(0, 2), m.slice(2, 4)); await expect(board(p)).toHaveCount(start + i + 1); } }
async function local(p: Page, time = '10+0') {
  await p.goto('/');
  await p.getByRole('button', { name: 'Jogar localmente' }).click();
  await p.getByRole('radio', { name: time, exact: true }).click();
  await p.getByRole('button', { name: 'Começar partida' }).click();
  await expect(p.getByTestId('board-2d')).toBeVisible();
}
async function analysis(p: Page, text: string) {
  await p.goto('/');
  await p.getByRole('button', { name: 'Analisar partida' }).click();
  await p.getByLabel('FEN ou PGN').fill(text);
  await p.getByRole('button', { name: 'Abrir análise' }).click();
}

test('lances ilegais são bloqueados; en passant e os dois roques funcionam', async ({ browser }) => {
  const { page: p, errors } = await player(browser);
  await local(p);
  await move(p, 'e2', 'e5'); // ilegal: nada acontece e a seleção é desfeita
  await expect(p.getByText('Nenhum lance ainda')).toBeVisible();
  await line(p, 'e2e4 a7a6 e4e5 d7d5 e5d6');
  await expect(pieceAt(p, 'd5')).toHaveCount(0); // peão capturado de passagem saiu
  await line(p, 'd8d6 g1f3 c8g4 f1e2 b8c6 e1g1 e8c8', 5);
  await seesMoves([p], ['e4', 'a6', 'e5', 'd5', 'exd6', 'Qxd6', 'Nf3', 'Bg4', 'Be2', 'Nc6', 'O-O', 'O-O-O']);
  for (const [sq, piece] of [['g1', 'wk'], ['f1', 'wr'], ['c8', 'bk'], ['d8', 'br']] as const) await expect(pieceAt(p, sq)).toHaveAttribute('data-piece', piece);
  expect(errors).toEqual([]);
});

test('arrastar e soltar move a peça; destino ilegal a devolve', async ({ browser }) => {
  const { page: p } = await player(browser);
  await local(p);
  const at = async (sq: string) => { const b = (await square(p, sq).boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const; };
  const drag = async (a: string, b: string) => { await p.mouse.move(...(await at(a))); await p.mouse.down(); await p.mouse.move(...(await at(b)), { steps: 5 }); await p.mouse.up(); };
  await drag('d2', 'd5');
  await expect(pieceAt(p, 'd2')).toBeVisible();
  await drag('d2', 'd4'); await drag('g8', 'f6');
  await seesMoves([p], ['d4', 'Nf6']);
});

for (const [name, piece, san] of [['Dama', 'q', 'a8=Q'], ['Torre', 'r', 'a8=R'], ['Bispo', 'b', 'a8=B'], ['Cavalo', 'n', 'a8=N']] as const) {
  test(`promoção a ${name}`, async ({ browser }) => {
    const { page: p } = await player(browser);
    await analysis(p, '8/P7/8/7k/8/8/7P/6K1 w - - 0 1');
    await move(p, 'a7', 'a8');
    const dialog = p.getByRole('dialog', { name: 'Escolha a nova peça' });
    await p.keyboard.press('Escape'); // cancelar mantém o peão
    await expect(dialog).toBeHidden(); await expect(pieceAt(p, 'a7')).toBeVisible();
    await move(p, 'a7', 'a8');
    await dialog.getByRole('button', { name }).click();
    await expect(pieceAt(p, 'a8')).toHaveAttribute('data-piece', `w${piece}`);
    expect((await sans(p))[0]).toBe(san);
  });
}

test('afogamento encerra em empate', async ({ browser }) => {
  const { page: p } = await player(browser);
  await local(p);
  await line(p, 'e2e3 a7a5 d1h5 a8a6 h5a5 h7h5 h2h4 a6h6 a5c7 f7f6 c7d7 e8f7 d7b7 d8d3 b7b8 d3h7 b8c8 f7g6 c8e6');
  await expect(p.getByTestId('game-over')).toContainText('por afogamento');
  await p.getByRole('button', { name: 'Jogar novamente' }).click();
  await expect(p.getByText('Nenhum lance ainda')).toBeVisible();
});

test('tripla repetição depende de reivindicação', async ({ browser }) => {
  const { page: p } = await player(browser);
  await local(p);
  await line(p, 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1');
  await expect(p.getByRole('button', { name: 'Reivindicar empate' })).toHaveCount(0);
  await line(p, 'f6g8', 7);
  await expect(p.getByTestId('game-over')).toBeHidden(); // não é automático
  await p.getByRole('button', { name: 'Reivindicar empate' }).click();
  await expect(p.getByTestId('game-over')).toContainText('por tripla repetição');
});

test('queda de seta encerra a partida local', async ({ browser }) => {
  const { page: p } = await player(browser);
  await p.clock.install();
  await local(p, '1+0');
  await line(p, 'e2e4');
  await p.clock.runFor(61_000);
  await expect(p.getByTestId('game-over')).toContainText('no tempo');
  await expect(p.getByTestId('game-over')).toContainText('Vitória das brancas');
});

test('computador responde, joga de brancas e a partida pode ser retomada', async ({ browser }) => {
  const { page: p, errors } = await player(browser);
  await p.goto('/');
  await p.getByRole('button', { name: 'Jogar contra o computador' }).click();
  await p.getByRole('radio', { name: 'Iniciante' }).click();
  await p.getByRole('radio', { name: 'Pretas' }).click();
  await p.getByRole('button', { name: 'Começar partida' }).click();
  await expect(board(p)).toHaveCount(1, { timeout: 15_000 });
  await move(p, 'g8', 'f6');
  await expect(board(p)).toHaveCount(3, { timeout: 15_000 });
  const before = await sans(p);
  await p.goto('/');
  await p.getByRole('button', { name: 'Retomar partida em andamento' }).click();
  await seesMoves([p], before);
  expect(errors).toEqual([]);
});

for (const level of ['Intermediário', 'Avançado', 'Especialista', 'Mestre']) {
  test(`nível ${level} joga um lance legal`, async ({ browser }) => {
    const { page: p } = await player(browser);
    await p.goto('/');
    await p.getByRole('button', { name: 'Jogar contra o computador' }).click();
    await p.getByRole('radio', { name: level }).click();
    await p.getByRole('button', { name: 'Começar partida' }).click();
    await move(p, 'e2', 'e4');
    await expect(board(p)).toHaveCount(2, { timeout: 20_000 });
  });
}

test('análise: FEN inválida, avaliação, PGN, navegação e exportação', async ({ browser }) => {
  const { page: p, errors } = await player(browser);
  await analysis(p, 'isto não é uma posição');
  await expect(p.getByRole('alert')).toBeVisible();
  await p.getByLabel('FEN ou PGN').fill('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1');
  await p.getByRole('button', { name: 'Abrir análise' }).click();
  await expect(p.getByTestId('eval')).toHaveText('#1', { timeout: 20_000 });
  await expect(p.getByTestId('pv')).toContainText('Ra8#');
  await p.getByRole('button', { name: 'Copiar FEN' }).click();
  expect(await p.evaluate(() => navigator.clipboard.readText())).toBe('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1');
  await p.getByRole('button', { name: 'Importar' }).click();
  await p.getByLabel('FEN ou PGN').fill('[White "Morphy"]\n[Black "Duque"]\n\n1. e4 e5 2. Nf3 d6 3. d4 Bg4 *');
  await p.getByRole('button', { name: 'Abrir análise' }).click();
  await expect(board(p)).toHaveCount(6);
  await p.getByRole('button', { name: 'Início', exact: true }).click();
  await expect(pieceAt(p, 'e2')).toBeVisible();
  await p.getByRole('button', { name: 'Próximo lance' }).click();
  await expect(pieceAt(p, 'e4')).toBeVisible();
  await p.getByRole('button', { name: 'Posição atual' }).click();
  await expect(pieceAt(p, 'g4')).toHaveAttribute('data-piece', 'bb');
  const [f] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Exportar PGN' }).click()]);
  expect(await readFile(await f.path(), 'utf8')).toMatch(/1\. e4 e5 2\. Nf3 d6 3\. d4 Bg4/);
  await p.getByRole('button', { name: 'Reiniciar' }).click();
  await expect(p.getByText('Nenhum lance ainda')).toBeVisible();
  expect(errors).toEqual([]);
});

test('jogar só com o teclado', async ({ browser }) => {
  const { page: p } = await player(browser);
  await local(p);
  await square(p, 'e2').focus();
  for (const k of ['Enter', 'ArrowUp', 'ArrowUp', 'Enter']) await p.keyboard.press(k);
  await seesMoves([p], ['e4']);
});

test('silenciar zera de fato a saída de áudio; volumes são independentes', async ({ browser }) => {
  const { ctx, page: p } = await player(browser);
  await ctx.addInitScript(() => { // escuta o que chega à saída de som
    const connect = AudioNode.prototype.connect as (...a: unknown[]) => AudioNode;
    AudioNode.prototype.connect = function (this: AudioNode, ...a: unknown[]) {
      if (a[0] instanceof AudioDestinationNode) { const an = this.context.createAnalyser(); an.fftSize = 32768; connect.call(this, an); (window as any).__tap = an; }
      return connect.apply(this, a);
    } as never;
  });
  const peak = () => p.evaluate(() => { const an = (window as any).__tap as AnalyserNode | undefined; if (!an) return -1; const d = new Float32Array(an.fftSize); an.getFloatTimeDomainData(d); return Math.max(...d.map(Math.abs)); });
  await local(p);
  await expect.poll(async () => { await p.getByRole('button', { name: 'Girar tabuleiro' }).click(); return peak(); }, { timeout: 15_000 }).toBeGreaterThan(0.0005);
  await p.getByRole('button', { name: 'Som', exact: true }).click();
  await expect(p.getByRole('button', { name: 'Som desativado' })).toBeVisible();
  await p.waitForTimeout(1500);
  await line(p, 'e2e4');
  await p.waitForTimeout(300);
  expect(await peak()).toBeLessThan(0.0005);
  await p.getByRole('button', { name: 'Configurações' }).click();
  for (const [name, v] of [['Peças', '0.2'], ['Alertas', '0.4'], ['Ambiente', '0.6'], ['Música', '0.8']] as const) await p.getByLabel(name, { exact: true }).fill(v);
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('regnum.settings')!).state);
  expect(saved).toMatchObject({ muted: true, volumes: { effects: 0.2, alerts: 0.4, ambience: 0.6, music: 0.8 } });
});

test('controles da partida produzem efeito', async ({ browser }) => {
  const { page: p } = await player(browser);
  await local(p);
  const last = p.locator('[data-testid="board-2d"] [data-square]').last();
  await p.getByRole('button', { name: 'Girar tabuleiro' }).click(); await expect(last).toHaveAttribute('data-square', 'a8');
  await p.getByRole('button', { name: 'Girar tabuleiro' }).click(); await expect(last).toHaveAttribute('data-square', 'h1');
  await line(p, 'e2e4 e7e5');
  await p.getByRole('button', { name: 'Desfazer' }).click(); await expect(board(p)).toHaveCount(1);
  const width = async () => (await p.getByTestId('board-2d').boundingBox())!.width;
  await p.getByRole('button', { name: 'Modo de concentração' }).click();
  await expect(p.getByTestId('moves')).toBeHidden();
  for (const id of ['clock-w', 'clock-b', 'player-w', 'player-b', 'board-2d']) await expect(p.getByTestId(id)).toBeVisible();
  await p.keyboard.press('Escape'); await expect(p.getByTestId('moves')).toBeVisible();
  await p.getByRole('button', { name: 'Câmera' }).click();
  await expect(p.getByRole('menuitemradio', { name: 'Jogador' })).toBeDisabled(); // sem WebGL, só o 2D
  await p.keyboard.press('Escape');
  await p.getByRole('button', { name: 'Tela cheia' }).click();
  await expect.poll(() => p.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await p.getByRole('button', { name: 'Tela cheia' }).click();
  await p.getByRole('button', { name: 'Configurações' }).click();
  await p.getByRole('switch', { name: 'Mostrar coordenadas no modo 2D' }).click();
  const w = await width(); await p.keyboard.press('Escape');
  expect(w).toBeGreaterThan(0);
  await p.getByRole('button', { name: 'Empate' }).click();
  await p.getByRole('button', { name: 'Estamos de acordo' }).click();
  await expect(p.getByTestId('game-over')).toContainText('por acordo');
  await p.getByTestId('game-over').getByRole('button', { name: 'Voltar ao menu' }).click();
  await expect(p.getByRole('button', { name: 'Criar partida online' })).toBeVisible();
  await p.getByRole('button', { name: 'Licenças e créditos' }).click();
  const href = await p.getByRole('link', { name: 'Texto da GPL-3.0' }).getAttribute('href');
  expect((await p.request.get(href!)).status()).toBe(200);
});

for (const [name, vp] of Object.entries({ 'iPhone SE': devices['iPhone SE'].viewport, 'iPhone 15': devices['iPhone 15'].viewport, 'Pixel 7 deitado': devices['Pixel 7 landscape'].viewport, 'iPad': devices['iPad (gen 7)'].viewport, 'notebook': { width: 1366, height: 768 }, 'ultrawide': { width: 2560, height: 1080 } })) {
  test(`layout em ${name}: nada cortado, tabuleiro dominante`, async ({ browser }) => {
    const { page: p } = await player(browser, { viewport: vp });
    await p.goto('/');
    await expect(p.getByRole('button', { name: 'Criar partida online' })).toBeVisible();
    await local(p);
    const b = (await p.getByTestId('board-2d').boundingBox())!, { width: W, height: H } = vp;
    expect(b.x).toBeGreaterThanOrEqual(0); expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(W); expect(b.y + b.height).toBeLessThanOrEqual(H);
    expect(b.width / Math.min(W, H)).toBeGreaterThan(0.7);
    for (const id of ['clock-w', 'clock-b']) await expect(p.getByTestId(id)).toBeInViewport({ ratio: 1 });
    expect(await p.evaluate(() => [document.documentElement.scrollWidth <= innerWidth, document.documentElement.scrollHeight <= innerHeight])).toEqual([true, true]);
  });
}
