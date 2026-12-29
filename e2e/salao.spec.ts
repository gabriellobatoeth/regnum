import { devices, expect, test, type Page } from '@playwright/test';
import { createRoom, join, move, player, ready, seesMoves } from './helpers';

/** 3D real por SwiftShader (CPU): qualidade econômica e quadros sob demanda, para o teste ser determinístico. */
const LIGHT = { quality: 'low', qualityDetected: true, autoQuality: false, ambientMotion: false, resolution: 0.6 };
const canvas = (p: Page) => p.locator('canvas');
const at = (p: Page, sq: string) => canvas(p).evaluate((c, s) => (c as unknown as { squareOnScreen(q: string): { x: number; y: number } }).squareOnScreen(s), sq);
const fen = (p: Page) => p.getByTestId('board-3d').getAttribute('data-fen');
const loaded = (p: Page) => expect(p.getByTestId('loading')).toHaveCount(0, { timeout: 60_000 });
/** Espera a câmera parar antes de medir posições. */
async function steady(p: Page) { let last = ''; await expect.poll(async () => { const s = JSON.stringify(await at(p, 'a1')), ok = s === last; last = s; return ok; }, { intervals: [250], timeout: 40_000 }).toBe(true); }
async function click3d(p: Page, a: string, b: string) { for (const sq of [a, b]) { const { x, y } = await at(p, sq); await p.mouse.click(x, y); } }
async function local(p: Page) {
  await p.goto('/'); await loaded(p);
  await p.getByRole('button', { name: 'Jogar localmente' }).click();
  await p.getByRole('button', { name: 'Começar partida' }).click();
  await expect(p.getByTestId('hud')).toBeVisible(); await steady(p);
}
/** Fração de pixels claros: distingue cena desenhada de tela preta. */
const lit = async (p: Page) => { const png = await canvas(p).screenshot(); return p.evaluate(async (b64) => { const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()); const c = new OffscreenCanvas(160, 100), g = c.getContext('2d')!; g.drawImage(img, 0, 0, 160, 100); const d = g.getImageData(0, 0, 160, 100).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i]! + d[i + 1]! + d[i + 2]! > 150) n++; return n / 16000; }, png.toString('base64')); };

test('cena 3D carrega sem erros, aceita clique e arraste e troca de câmera', async ({ browser }) => {
  const { page: p, errors } = await player(browser, { viewport: { width: 960, height: 600 } }, undefined, LIGHT);
  await local(p);
  expect(await lit(p)).toBeGreaterThan(0.1);
  await click3d(p, 'e2', 'e4');
  await expect.poll(() => fen(p)).toContain('4P3/8/PPPP1PPP');
  const a = await at(p, 'c7'), b = await at(p, 'c5');
  await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move(b.x, b.y, { steps: 4 }); await p.mouse.up();
  await expect.poll(() => fen(p)).toContain('pp1ppppp/8/2p5');
  const seen = new Set<string>();
  for (const name of ['Estratégica', 'Superior', 'Cinematográfica', 'Jogador']) {
    await p.getByRole('button', { name: 'Câmera' }).click();
    await p.getByRole('menuitemradio', { name }).click();
    await steady(p); seen.add(JSON.stringify(await at(p, 'h8')));
  }
  expect(seen.size).toBe(4);
  // girar com o botão direito muda a vista; reposicionar a restaura
  const home = await at(p, 'h8');
  await p.mouse.move(400, 300); await p.mouse.down({ button: 'right' }); await p.mouse.move(520, 300, { steps: 4 }); await p.mouse.up({ button: 'right' });
  await steady(p); expect(Math.abs((await at(p, 'h8')).x - home.x)).toBeGreaterThan(15);
  await p.keyboard.press('r'); await steady(p); expect(Math.abs((await at(p, 'h8')).x - home.x)).toBeLessThan(2);
  await p.getByRole('button', { name: 'Câmera' }).click();
  await p.getByRole('menuitemradio', { name: 'Tabuleiro 2D' }).click();
  await expect(p.getByTestId('board-2d')).toBeVisible(); await expect(canvas(p)).toBeHidden();
  expect(errors).toEqual([]);
});

test('online: um jogador no 3D e outro no 2D, cada um com sua orientação', async ({ browser }) => {
  const a = await player(browser, {}, undefined, { ...LIGHT, camera: 'flat' }), b = await player(browser, { viewport: { width: 960, height: 600 } }, undefined, LIGHT);
  const url = await createRoom(a.page, 'Ana');
  await join(b.page, url, 'Bruno'); await loaded(b.page);
  await ready(a.page, b.page); await steady(b.page);
  const own = await at(b.page, 'e8'), far = await at(b.page, 'e1');
  expect(own.y).toBeGreaterThan(far.y); // as pretas veem as próprias peças embaixo
  await move(a.page, 'e2', 'e4');
  await expect.poll(() => fen(b.page)).toContain(' b ');
  await click3d(b.page, 'e7', 'e5');
  await seesMoves([a.page, b.page], ['e4', 'e5']);
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('toque no 3D em celular; dois dedos não movem peças', async ({ browser }) => {
  const { defaultBrowserType: _d, ...phone } = devices['Pixel 7'];
  const { ctx, page: p, errors } = await player(browser, { ...phone, deviceScaleFactor: 1 }, undefined, LIGHT);
  await local(p);
  for (const sq of ['d2', 'd4']) { const { x, y } = await at(p, sq); await p.touchscreen.tap(x, y); }
  await expect.poll(() => fen(p)).toContain('3P4');
  const before = await fen(p), cdp = await ctx.newCDPSession(p), q = await at(p, 'd7'), r = await at(p, 'e6');
  const touch = (type: string, pts: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: pts.map((o, id) => ({ ...o, id })) });
  await touch('touchStart', [q]); await touch('touchStart', [q, r]);
  await touch('touchMove', [{ x: q.x - 40, y: q.y }, { x: r.x + 60, y: r.y + 30 }]); await touch('touchEnd', []);
  expect(await fen(p)).toBe(before);
  expect(errors).toEqual([]);
});

test('predefinições gráficas e resolução mudam a renderização sem erros', async ({ browser }) => {
  const { page: p, errors } = await player(browser, { viewport: { width: 640, height: 400 } }, undefined, { ...LIGHT, resolution: 1 });
  await p.goto('/'); await loaded(p);
  const width = () => canvas(p).evaluate((c) => (c as HTMLCanvasElement).width);
  await p.getByRole('button', { name: 'Configurações' }).click();
  const w = await width();
  await p.getByLabel('Resolução', { exact: false }).fill('0.5');
  await expect.poll(width).toBeLessThan(w);
  for (const q of ['Equilibrado', 'Alto', 'Ultra', 'Econômico']) {
    await p.getByRole('radio', { name: q, exact: true }).click();
    await expect(p.getByRole('radio', { name: q, exact: true })).toHaveAttribute('aria-checked', 'true', { timeout: 40_000 });
    expect(await lit(p)).toBeGreaterThan(0.02);
  }
  expect(errors).toEqual([]);
});

test('perda do contexto gráfico: o 2D assume com a partida intacta', async ({ browser }) => {
  const { page: p } = await player(browser, { viewport: { width: 800, height: 500 } }, undefined, LIGHT);
  await local(p);
  await click3d(p, 'g1', 'f3');
  await expect.poll(() => fen(p)).toContain('5N2');
  await canvas(p).evaluate((c) => (c as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext());
  await expect(p.getByTestId('board-2d')).toBeVisible();
  await expect(p.locator('[data-at="f3"]')).toBeVisible();
  await move(p, 'g8', 'f6');
  await seesMoves([p], ['Nf3', 'Nf6']);
});
