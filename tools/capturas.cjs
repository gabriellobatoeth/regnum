// Gera docs/capturas: `node tools/capturas.cjs http://localhost:8080 docs/capturas [nomes…]`
const { chromium } = require('playwright');
const [,, base, dir, ...only] = process.argv;
const NAMES = { low: 'Econômico', medium: 'Equilibrado', high: 'Alto', ultra: 'Ultra' };
const DESK = { viewport: { width: 1440, height: 810 }, deviceScaleFactor: 2 }, PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const GAME = 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f6e4 d2d4 b7b5 a4b3 d7d5 d4e5 c8e6'.split(' '), MATE = 'e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7'.split(' ');
const SHOTS = {
  'menu-desktop': { o: DESK, q: 'high' },
  'partida-desktop': { o: DESK, q: 'high', local: GAME, select: 'c2' },
  'partida-pretas': { o: DESK, q: 'medium', local: GAME, flip: true },
  'pecas-de-perto': { o: DESK, q: 'high', local: [], cam: 'free', wheel: -12, rot: [0, -20], bare: true },
  'salao': { o: DESK, q: 'high', local: [], cam: 'free', wheel: 12, rot: [-160, -60], bare: true },
  'modo-2d': { o: DESK, q: 'low', local: GAME, cam: 'flat', select: 'c2' },
  'fim-de-partida': { o: DESK, q: 'medium', local: MATE },
  'configuracoes': { o: DESK, q: 'medium', settings: true },
  'convite': { o: DESK, q: 'medium', room: true },
  'analise': { o: DESK, q: 'medium', fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4' },
  'menu-celular': { o: PHONE, q: 'medium' },
  'partida-celular': { o: PHONE, q: 'medium', local: GAME },
  'partida-celular-deitado': { o: { ...PHONE, viewport: { width: 844, height: 390 } }, q: 'medium', local: GAME },
};
async function shot(browser, name) {
  const s = SHOTS[name], c = await browser.newContext({ ...s.o, locale: 'pt-BR' }), p = await c.newPage(); p.setDefaultTimeout(60000);
  p.on('pageerror', (e) => console.log(name, 'ERRO', e.message));
  await c.addInitScript((cam) => { if (!localStorage.getItem('regnum.settings')) localStorage.setItem('regnum.settings', JSON.stringify({ state: { quality: 'low', qualityDetected: false, autoQuality: false, ambientMotion: false, animation: 'off', intro: false, resolution: 0.5, camera: cam }, version: 1 })); }, s.cam ?? 'player');
  await p.goto(base); await p.waitForFunction(() => !document.querySelector('[data-testid=loading]'), null, { timeout: 60000 });
  const click = async (sq) => { if (s.cam === 'flat') return p.locator(`[data-testid=board-2d] [data-square=${sq}]`).click(); const g = await p.evaluate((q) => document.querySelector('canvas').squareOnScreen(q), sq); await p.mouse.click(g.x, g.y); };
  const btn = (n) => p.getByRole('button', { name: n, exact: true });
  if (s.local) {
    await btn('Jogar localmente').click(); await p.getByLabel('Nome das brancas').fill('Helena'); await p.getByLabel('Nome das pretas').fill('Tomás'); await btn('Começar partida').click(); await p.waitForTimeout(1800);
    for (const [i, m] of s.local.entries()) { await click(m.slice(0, 2)); await click(m.slice(2, 4)); await p.waitForFunction((n) => document.querySelectorAll('[data-ply]').length >= n || !document.querySelector('[data-testid=moves]') && innerWidth < 700, i + 1, { timeout: 5000 }); await p.waitForTimeout(60); }
  }
  if (s.fen) { await btn('Analisar partida').click(); await p.getByLabel('FEN ou PGN').fill(s.fen); await btn('Abrir análise').click(); await p.waitForTimeout(1500); }
  if (s.room) { await btn('Criar partida online').click(); await p.getByLabel('Seu nome').fill('Helena'); await btn('Criar convite').click(); }
  if (s.flip) await p.keyboard.press('f');
  const cx = s.o.viewport.width / 2, cy = s.o.viewport.height / 2;
  for (let i = 0; i < Math.abs(s.wheel ?? 0); i++) { await p.mouse.move(cx, cy); await p.mouse.wheel(0, 60 * Math.sign(s.wheel)); await p.waitForTimeout(50); }
  if (s.rot) { await p.mouse.move(cx, cy); await p.mouse.down({ button: 'right' }); await p.mouse.move(cx + s.rot[0], cy + s.rot[1], { steps: 5 }); await p.mouse.up({ button: 'right' }); }
  await p.waitForTimeout(1800);
  const over = await p.getByTestId('game-over').count();
  if (!over && !s.room && s.cam !== 'flat') {
    await btn('Configurações').click(); await p.getByLabel('Resolução', { exact: false }).fill('1'); if (s.q !== 'low') await p.getByRole('radio', { name: NAMES[s.q], exact: true }).click(); await p.waitForTimeout(500);
    if (!s.settings) { await p.keyboard.press('Escape'); await p.evaluate(() => document.activeElement?.blur()); }
  }
  if (s.select) await click(s.select);
  await p.mouse.move(2, s.o.viewport.height - 2);
  if (s.bare) await p.addStyleTag({ content: '[data-testid=hud]{visibility:hidden}' });
  await p.waitForTimeout(s.q === 'high' ? 9000 : 5000);
  await p.screenshot({ path: `${dir}/${name}.png` }); await c.close(); console.log('ok', name);
}
(async () => { const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined }); for (const n of only.length ? only : Object.keys(SHOTS)) await shot(b, n).catch((e) => console.log('FALHA', n, e.message.split('\n')[0])); await b.close(); })();
