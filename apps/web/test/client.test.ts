import { describe, expect, it } from 'vitest';
import { Match, START_FEN, type MoveInput, type MoveRecord } from '@regnum/shared';
import { capturedBy, piecesAt } from '@/game/timeline';
import { pickImperfect } from '@/ai/engine';
import { fitBoard } from '@/three/rig';
import { hitProfile, profileOf, squareToXZ, xzToSquare } from '@/three/geometry';
import { parseInvite } from '@/net/api';
import { staticBasisTranscoder } from '../build/basis';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const line = (uci: string, fen = START_FEN): MoveRecord[] => {
  const m = new Match(fen);
  return uci.split(' ').map((u) => m.move({ from: u.slice(0, 2), to: u.slice(2, 4), ...(u[4] && { promotion: u[4] as MoveInput['promotion'] }) })!);
};
const board = (fen: string, uci: string, ply?: number) => { const mv = line(uci, fen); return piecesAt(fen, mv, ply ?? mv.length); };
const layout = (ps: ReturnType<typeof piecesAt>) => ps.filter((p) => p.square).map((p) => `${p.color}${p.type}${p.square}`).sort();
const expected = (fen: string) => new Match(fen).pieces().map((p) => `${p.color}${p.type}${p.square}`).sort();

describe('linha do tempo das peças', () => {
  it('reproduz a mesma posição do motor de regras em cada lance', () => {
    const uci = 'e2e4 a7a6 e4e5 d7d5 e5d6 d8d6 g1f3 c8g4 f1e2 b8c6 e1g1 e8c8', mv = line(uci);
    for (let i = 0; i <= mv.length; i++) expect(layout(piecesAt(START_FEN, mv, i))).toEqual(expected(i ? mv[i - 1]!.fen : START_FEN));
  });
  it('preserva a identidade no roque e na promoção', () => {
    const ps = board('4k3/P7/8/8/8/8/8/R3K3 w Q - 0 1', 'e1c1 e8e7 a7a8n');
    expect(ps.find((p) => p.id === 'Ra1')!.square).toBe('d1');
    expect(ps.find((p) => p.id === 'Pa7')).toMatchObject({ square: 'a8', type: 'n' });
  });
  it('bandeja de capturas ordena por valor e pertence a quem capturou', () => {
    const ps = board(START_FEN, 'e2e4 d7d5 e4d5 d8d5 b1c3 d5g2 f1g2');
    expect(capturedBy(ps, 'w').map((p) => p.type)).toEqual(['q', 'p']);
    expect(capturedBy(ps, 'b').map((p) => p.type)).toEqual(['p', 'p']);
  });
});

describe('escolha imperfeita dos níveis baixos', () => {
  const lines = [{ cp: 80, move: 'e2e4' }, { cp: 60, move: 'd2d4' }, { cp: -400, move: 'g2g4' }];
  it('sem deslize, fica dentro da perda tolerada', () => {
    for (let i = 0; i < 200; i++) expect(pickImperfect(lines, { lines: 3, cp: 90, blunder: 0 }, 'x')).not.toBe('g2g4');
  });
  it('não ignora mate e usa a reserva sem linhas', () => {
    expect(pickImperfect([{ cp: 10_000, move: 'h5f7' }, ...lines], { lines: 4, cp: 9000, blunder: 1 }, 'x')).toBe('h5f7');
    expect(pickImperfect([], { lines: 4, cp: 90, blunder: 1 }, 'a2a3')).toBe('a2a3');
  });
});

describe('enquadramento', () => {
  it.each([[1440, 810, 52, 30, false], [390, 844, 30, 32, true], [844, 390, 52, 30, false], [1024, 768, 27, 30, false]])('%i×%i: tabuleiro inteiro na área livre', (w, h, pol, fov, portrait) => {
    const area = { cx: w / 2 - 40, cy: h / 2 + 10, w: w * 0.7, h: h * 0.85 };
    const f = fitBoard(pol, fov, w, h, area, true, portrait), a = (pol * Math.PI) / 180, tan = Math.tan((fov * Math.PI) / 360);
    for (const [x, z] of [[-4, -4], [4, -4], [-4, 4], [4, 4]] as const) {
      const depth = f.dist - z * Math.sin(a), sx = ((x / (depth * tan * (w / h)) + f.ox + 1) / 2) * w, sy = ((1 - (-z * Math.cos(a)) / (depth * tan) - f.oy) / 2) * h;
      expect(sx).toBeGreaterThanOrEqual(area.cx - area.w / 2 - 1); expect(sx).toBeLessThanOrEqual(area.cx + area.w / 2 + 1);
      expect(sy).toBeGreaterThanOrEqual(area.cy - area.h / 2 - 1); expect(sy).toBeLessThanOrEqual(area.cy + area.h / 2 + 1);
    }
  });
  it('casa ↔ coordenada', () => { for (const f of 'abcdefgh') for (let r = 1; r <= 8; r++) expect(xzToSquare(...squareToXZ(f + r))).toBe(f + r); expect(xzToSquare(4.2, 0)).toBeNull(); });
});

describe('toque nas peças', () => {
  // base larga (raio 0,4 até y=0,5) e topo fino (raio 0,1 até y=1)
  const shape: number[] = [];
  for (let i = 0; i <= 20; i++) for (let k = 0; k < 8; k++) { const y = i / 20, r = y <= 0.5 ? 0.4 : 0.1; shape.push(r * Math.cos(k), y, r * Math.sin(k)); }
  const prof = profileOf(shape, 10), down = { x: 0, y: -1, z: 0 };
  it('segue a silhueta: acerta a base e passa ao lado do topo fino', () => {
    expect(hitProfile({ x: 0.3, y: 5, z: 0 }, down, 0, 0, prof)).toBeCloseTo(4.4, 0);
    expect(hitProfile({ x: 0, y: 5, z: 0 }, down, 0, 0, prof)).toBeCloseTo(4, 5);
    expect(hitProfile({ x: 0.25, y: 0.9, z: 5 }, { x: 0, y: 0, z: -1 }, 0, 0, prof)).toBe(Infinity);
    expect(hitProfile({ x: 0.25, y: 0.2, z: 5 }, { x: 0, y: 0, z: -1 }, 0, 0, prof)).toBeLessThan(5);
  });
});

describe('convite', () => {
  const id = 'AbCdEf0123456789_-xyZQ';
  it.each([id, ` ${id} `, `https://exemplo.com/sala/${id}`, `exemplo.com/sala/${id}?a=1`, `https://exemplo.com/sala/${id}/`])('aceita %s', (s) => expect(parseInvite(s)).toBe(id));
  it.each(['', 'abc', `https://exemplo.com/outra/${id}`, `${id}a`, 'javascript:alert(1)'])('recusa "%s"', (s) => expect(parseInvite(s)).toBeNull());
});

it('o transcodificador de texturas não gera código em tempo de execução', () => {
  const src = readFileSync(join(dirname(createRequire(import.meta.url).resolve('three')), '../examples/jsm/libs/basis/basis_transcoder.js'), 'utf8');
  expect(staticBasisTranscoder(src)).not.toMatch(/newFunc\(Function/);
  expect(() => staticBasisTranscoder('outra versão')).toThrow();
});
