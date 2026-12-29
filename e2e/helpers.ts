import net from 'node:net';
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

export const PORT = 8091;
export interface Player { ctx: BrowserContext; page: Page; errors: string[] }

/** Contexto isolado: armazenamento, conexão e identidade próprios. Falha se houver erro de console. */
export async function player(browser: Browser, opts: Parameters<Browser['newContext']>[0] = {}, base = `http://localhost:${PORT}`, settings: Record<string, unknown> = {}): Promise<Player> {
  const ctx = await browser.newContext({ baseURL: base, ...opts });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base }).catch(() => {});
  await ctx.addInitScript((s) => { if (!localStorage.getItem('regnum.settings')) localStorage.setItem('regnum.settings', JSON.stringify({ state: { animation: 'off', intro: false, ...s }, version: 1 })); }, settings);
  const page = await ctx.newPage(), errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/net::ERR|Failed to load resource|WebSocket connection/.test(m.text())) errors.push(m.text()); });
  return { ctx, page, errors };
}

/** Cria a sala pela interface e devolve o link copiado para a área de transferência. */
export async function createRoom(p: Page, name: string, color: 'Brancas' | 'Pretas' | 'Aleatória' = 'Brancas', time = '10+0'): Promise<string> {
  await p.goto('/');
  await p.getByRole('button', { name: 'Criar partida online' }).click();
  await p.getByLabel('Seu nome').fill(name);
  await p.getByRole('radio', { name: color }).click();
  await p.getByRole('radio', { name: time, exact: true }).click();
  await p.getByRole('button', { name: 'Criar convite' }).click();
  await expect(p.getByRole('heading', { name: 'Convite pronto' })).toBeVisible();
  await p.getByRole('button', { name: 'Copiar convite' }).click();
  await expect(p.getByRole('button', { name: 'Copiado' })).toBeVisible();
  return p.evaluate(() => navigator.clipboard.readText());
}
export async function join(p: Page, url: string, name: string) {
  await p.goto(url);
  await p.getByLabel('Seu nome').fill(name);
  await p.getByRole('button', { name: 'Aceitar convite' }).click();
}
export async function ready(...pages: Page[]) {
  for (const p of pages) await p.getByRole('button', { name: 'Estou pronto' }).click();
  for (const p of pages) await expect(p.getByTestId('hud')).toBeVisible();
}
export const square = (p: Page, sq: string) => p.locator(`[data-testid="board-2d"] [data-square="${sq}"]`);
export const pieceAt = (p: Page, sq: string) => p.locator(`[data-at="${sq}"]`);
export async function move(p: Page, from: string, to: string) { await square(p, from).click(); await square(p, to).click(); }
export const sans = (p: Page) => p.locator('[data-testid="moves"] [data-ply]').allTextContents();
export async function seesMoves(pages: Page[], list: string[]) { for (const p of pages) await expect(p.locator('[data-testid="moves"] [data-ply]')).toHaveText(list); }

/** Joga uma sequência "e2e4 e7e5…" alternando as páginas e conferindo a chegada de cada lance nas duas. */
export async function play(white: Page, black: Page, line: string, start = 0) {
  const moves = line.split(' ');
  for (const [i, m] of moves.entries()) {
    const [me, other] = i % 2 ? [black, white] : [white, black], from = m.slice(0, 2), to = m.slice(2, 4);
    await move(me, from, to);
    await expect(other.locator('[data-testid="moves"] [data-ply]')).toHaveCount(start + i + 1);
  }
}
export async function startGame(browser: Browser, time = '10+0') {
  const a = await player(browser), b = await player(browser);
  const url = await createRoom(a.page, 'Ana', 'Brancas', time);
  await join(b.page, url, 'Bruno');
  await ready(a.page, b.page);
  return { a, b, url };
}

/** Rede ruim controlável entre o navegador e o servidor: atraso, variação e corte. */
export async function badNetwork(port: number, delay = 0, jitter = 0) {
  const sockets = new Set<net.Socket>();
  let cut = false;
  const server = net.createServer((client) => {
    if (cut) return void client.destroy();
    const up = net.connect(PORT, '127.0.0.1');
    sockets.add(client); sockets.add(up);
    const relay = (from: net.Socket, to: net.Socket) => {
      let at = 0; // preserva a ordem dos bytes mesmo com atraso variável
      from.on('data', (d) => { at = Math.max(at, Date.now() + delay + Math.random() * jitter); setTimeout(() => { if (!to.destroyed) to.write(d); }, at - Date.now()); });
      from.on('close', () => { sockets.delete(from); setTimeout(() => to.destroy(), delay + jitter); });
      from.on('error', () => to.destroy());
    };
    relay(client, up); relay(up, client);
  });
  await new Promise<void>((r) => server.listen(port, r));
  return { url: `http://localhost:${port}`, cut() { cut = true; for (const s of sockets) s.destroy(); }, restore() { cut = false; }, close: () => { for (const s of sockets) s.destroy(); server.close(); } };
}
export const clockMs = async (p: Page, c: 'w' | 'b') => { const [m, s] = (await p.getByTestId(`clock-${c}`).textContent())!.split(':'); return (Number(m) * 60 + Number(s)) * 1000; };
export const swap = (url: string, base: string) => base + new URL(url).pathname;
