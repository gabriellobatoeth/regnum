import { describe, expect, it } from 'vitest';
import {
  Match, actionSchema, buildPgn, categoryOf, createClock, createRoomSchema, hasFlagged, parsePgn, pressClock, remaining,
  sanitizeNickname, startClock, stopClock,
} from '../src/index.ts';

describe('relógio', () => {
  const start = startClock(createClock({ initial: 180, increment: 2 }), 'w', 1000);
  it('só corre para quem tem a vez e aplica acréscimo', () => {
    expect(remaining(start, 'w', 11_000)).toBe(170_000);
    expect(remaining(start, 'b', 11_000)).toBe(180_000);
    const c = pressClock(start, 'w', 11_000);
    expect([c.w, c.running, c.since]).toEqual([172_000, 'b', 11_000]);
  });
  it('não corre antes do instante de início', () => expect(remaining(start, 'w', 0)).toBe(180_000));
  it('compensação de latência nunca supera o tempo gasto', () => {
    expect(pressClock(start, 'w', 1050, 200).w).toBe(182_000);
    expect(pressClock(start, 'w', 2000, 200).w).toBe(181_200);
  });
  it('acusa queda de seta e congela ao parar', () => {
    expect(hasFlagged(start, 180_999)).toBe(false);
    expect(hasFlagged(start, 181_000)).toBe(true);
    const s = stopClock(start, 61_000);
    expect(remaining(s, 'w', 999_999)).toBe(120_000);
  });
  it('sem limite nunca cai', () => expect(hasFlagged(startClock(createClock({ initial: 0, increment: 0 }), 'w', 0), 1e12)).toBe(false));
  it('classifica as modalidades', () => {
    const cat = (initial: number, increment: number) => categoryOf({ initial, increment });
    expect([cat(60, 0), cat(120, 1), cat(180, 0), cat(180, 2), cat(300, 0), cat(600, 0), cat(900, 10), cat(1800, 0), cat(3600, 0), cat(0, 0)])
      .toEqual(['bullet', 'bullet', 'blitz', 'blitz', 'blitz', 'rapid', 'rapid', 'rapid', 'classical', 'unlimited']);
  });
});

describe('PGN', () => {
  it('ida e volta com etiquetas, relógio e aspas escapadas', () => {
    const m = new Match();
    for (const [from, to] of [['f2', 'f3'], ['e7', 'e5'], ['g2', 'g4'], ['d8', 'h4']] as const) m.move({ from, to })!.clock = 599_000;
    const pgn = buildPgn(m.history, { white: 'A "x"', black: 'B', outcome: m.automaticOutcome(), timeControl: { initial: 600, increment: 5 } });
    expect(pgn).toContain('[White "A \\"x\\""]');
    expect(pgn).toContain('[TimeControl "600+5"]');
    expect(pgn).toContain('Qh4#');
    expect(pgn.trim().endsWith('0-1')).toBe(true);
    expect(pgn.split('\n').every((l) => l.length <= 80)).toBe(true);
    expect(parsePgn(pgn)?.moves.map((x) => x.from + x.to)).toEqual(['f2f3', 'e7e5', 'g2g4', 'd8h4']);
  });
  it('numera corretamente a partir de FEN com pretas a jogar', () => {
    const fen = '4k3/4p3/8/8/8/8/4P3/4K3 b - - 0 17';
    const m = Match.replay(fen, [{ from: 'e7', to: 'e5' }, { from: 'e2', to: 'e4' }]);
    const pgn = buildPgn(m.history, { white: 'A', black: 'B', initialFen: fen });
    expect(pgn).toContain('17... e5 18. e4 *');
    expect(parsePgn(pgn)?.initialFen).toBe(fen);
  });
  it('recusa texto inválido', () => expect(parsePgn('1. e4 e9')).toBeNull());
});

describe('entradas', () => {
  it.each([
    ['<script>alert(1)</script>', 'scriptalert(1)/scrip'],
    ['  Ana\u202E\u200Bmaria  ', 'Anamaria'],
    ['José 🏰', 'José 🏰'],
    ['\u0000\n', ''],
    ['x'.repeat(50), 'x'.repeat(20)],
  ])('apelido %j', (raw, out) => expect(sanitizeNickname(raw)).toBe(out));
  it('esquemas recusam campos extras, casas inexistentes e tempos absurdos', () => {
    const mv = { type: 'move', id: 'abcdefgh', game: 1, ply: 1, from: 'e2', to: 'e4' };
    expect(actionSchema.safeParse(mv).success).toBe(true);
    expect(actionSchema.safeParse({ ...mv, to: 'e9' }).success).toBe(false);
    expect(actionSchema.safeParse({ ...mv, fen: 'x' }).success).toBe(false);
    expect(createRoomSchema.safeParse({ nickname: 'a', color: 'w', timeControl: { initial: 5, increment: 0 } }).success).toBe(false);
    expect(createRoomSchema.safeParse({ nickname: 'a', color: 'w', timeControl: { initial: 600, increment: 0 } }).success).toBe(true);
  });
});
