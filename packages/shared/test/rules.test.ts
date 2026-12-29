import { describe, expect, it } from 'vitest';
import { Match, START_FEN, canPossiblyMate, checkFen, isBlockedPawnFortress, materialBalance, type MoveInput } from '../src/index.ts';

const uci = (s: string): MoveInput[] => s.split(' ').map((m) => ({
  from: m.slice(0, 2), to: m.slice(2, 4), ...(m[4] ? { promotion: m[4] as 'q' } : {}),
}));
const play = (moves: string, fen = START_FEN) => Match.replay(fen, uci(moves));

function perft(m: Match, depth: number): number {
  if (depth === 0) return 1;
  let n = 0;
  for (const mv of m.legalMoves()) {
    for (const promotion of mv.promotion ? (['q', 'r', 'b', 'n'] as const) : [undefined]) {
      if (!m.move({ from: mv.from, to: mv.to, promotion })) throw new Error('lance legal recusado');
      n += perft(m, depth - 1);
      m.undo();
    }
  }
  return n;
}

describe('geração de lances (perft)', () => {
  it('posição inicial, profundidade 3 = 8902', () => expect(perft(new Match(), 3)).toBe(8902));
  it('Kiwipete, profundidade 2 = 2039 (roques, en passant, promoções)', () =>
    expect(perft(new Match('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'), 2)).toBe(2039));
  it('posição 4 de perft, profundidade 2 = 264', () =>
    expect(perft(new Match('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1'), 2)).toBe(264));
});

describe('lances especiais', () => {
  it('roque pequeno e grande', () => {
    const m = new Match('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    expect(m.move({ from: 'e1', to: 'g1' })).toMatchObject({ san: 'O-O', castle: 'k' });
    expect(m.move({ from: 'e8', to: 'c8' })).toMatchObject({ san: 'O-O-O', castle: 'q' });
  });
  it('proíbe roque através de casa atacada', () => {
    const m = new Match('4k3/8/8/8/8/5r2/8/4K2R w K - 0 1');
    expect(m.move({ from: 'e1', to: 'g1' })).toBeNull();
  });
  it('en passant só no lance imediato e informa a casa capturada', () => {
    const m = play('e2e4 a7a6 e4e5 d7d5');
    expect(m.move({ from: 'e5', to: 'd6' })).toMatchObject({ captured: 'p', capturedSquare: 'd5' });
    const late = play('e2e4 a7a6 e4e5 d7d5 h2h3 h7h6');
    expect(late.move({ from: 'e5', to: 'd6' })).toBeNull();
  });
  it.each(['q', 'r', 'b', 'n'] as const)('promoção a %s', (promotion) => {
    const m = new Match('8/P6k/8/8/8/8/8/K7 w - - 0 1');
    expect(m.move({ from: 'a7', to: 'a8' })).toBeNull();
    expect(m.move({ from: 'a7', to: 'a8', promotion })?.promotion).toBe(promotion);
  });
  it('recusa peça de promoção em lance comum e lance fora do turno', () => {
    const m = new Match();
    expect(m.move({ from: 'e2', to: 'e4', promotion: 'q' })).toBeNull();
    expect(m.move({ from: 'e7', to: 'e5' })).toBeNull();
    expect(m.fen).toBe(START_FEN);
  });
});

describe('encerramentos', () => {
  it('xeque-mate', () => expect(play('f2f3 e7e5 g2g4 d8h4').automaticOutcome()).toEqual({ winner: 'b', reason: 'checkmate' }));
  it('afogamento', () => expect(new Match('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1').automaticOutcome()).toEqual({ winner: null, reason: 'stalemate' }));
  it('tripla repetição é reivindicável, não automática', () => {
    const m = play('g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8');
    expect(m.claimableDraw()).toBe('threefold');
    expect(m.automaticOutcome()).toBeNull();
  });
  it('quíntupla repetição é automática', () => {
    const m = play(Array(4).fill('g1f3 g8f6 f3g1 f6g8').join(' '));
    expect(m.automaticOutcome()).toEqual({ winner: null, reason: 'fivefold' });
  });
  it('direito de roque diferente não conta como repetição', () => {
    const m = play('h1h2 h8h7 h2h1 h7h8 h1h2 h8h7 h2h1 h7h8', 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    expect(m.repetitions).toBe(2);
  });
  it('50 lances reivindicável e 75 automático', () => {
    expect(new Match('4k3/8/8/8/8/8/8/R3K3 w - - 100 80').claimableDraw()).toBe('fifty');
    expect(new Match('4k3/8/8/8/8/8/8/R3K3 w - - 100 80').automaticOutcome()).toBeNull();
    const m = new Match('4k3/8/8/8/8/8/8/R3K3 w - - 149 120');
    m.move({ from: 'a1', to: 'a2' });
    expect(m.automaticOutcome()).toEqual({ winner: null, reason: 'seventyfive' });
  });
  it('mate no 75º lance prevalece', () => {
    const m = new Match('7k/8/6K1/8/8/8/8/R7 w - - 149 120');
    m.move({ from: 'a1', to: 'a8' });
    expect(m.automaticOutcome()).toEqual({ winner: 'w', reason: 'checkmate' });
  });
});

describe('posições mortas', () => {
  it.each([
    ['rei contra rei', '4k3/8/8/8/8/8/8/4K3 w - - 0 1', true],
    ['rei e bispo contra rei', '4k3/8/8/8/8/8/8/4KB2 w - - 0 1', true],
    ['rei e cavalo contra rei', '4k3/8/8/8/8/8/8/4KN2 w - - 0 1', true],
    ['bispos da mesma cor', '2b1k3/8/8/8/8/8/8/4KB2 w - - 0 1', true],
    ['bispos de cores opostas', '4kb2/8/8/8/8/8/8/4KB2 w - - 0 1', false],
    ['dois cavalos (mate ajudado existe)', '4k3/8/8/8/8/8/8/3NKN2 w - - 0 1', false],
    ['muralha de peões travada', '4k3/8/8/p1p1p1p1/P1P1P1P1/8/8/4K3 w - - 0 1', true],
    ['muralha com brecha de captura', '4k3/8/8/p1p1p1p1/P1P1P1PP/8/8/4K3 w - - 0 1', false],
    ['peão travado mas alcançável', '4k3/8/8/p7/P7/8/8/4K3 w - - 0 1', false],
  ])('%s', (_n, fen, dead) => expect(new Match(fen).isDeadPosition()).toBe(dead));
  it('en passant disponível impede o veredito de muralha', () =>
    expect(isBlockedPawnFortress(new Match('4k3/8/8/p1p1p1p1/P1P1P1P1/8/8/4K3 w - - 0 1').grid, true)).toBe(false));
});

describe('queda de seta', () => {
  it('vence quem ainda pode dar mate', () => expect(new Match().timeoutOutcome('w')).toEqual({ winner: 'b', reason: 'timeout' }));
  it('empata contra rei solitário', () =>
    expect(new Match('4k3/8/8/8/8/8/8/3QK3 w - - 0 1').timeoutOutcome('w')).toEqual({ winner: null, reason: 'timeout-insufficient' }));
  it('cavalo solitário: contra dama não há mate; contra peão, há', () => {
    expect(canPossiblyMate(new Match('4k1n1/8/8/8/8/8/8/3QK3 w - - 0 1').grid, 'b')).toBe(false);
    expect(canPossiblyMate(new Match('4k1n1/8/8/8/8/8/P7/4K3 w - - 0 1').grid, 'b')).toBe(true);
  });
});

describe('FEN e material', () => {
  it('aceita FEN abreviado', () => expect(checkFen('4k3/8/8/8/8/8/8/4K2R')).toMatchObject({ ok: true }));
  it.each(['', 'lixo', '8/8/8/8/8/8/8/8 w - - 0 1', '4k3/8/8/8/8/8/8/4K3/8 w - - 0 1', '4k2R/8/8/8/8/8/8/4K3 w - - 0 1'])('recusa %j', (fen) =>
    expect(checkFen(fen).ok).toBe(false));
  it('diferença de material', () => expect(materialBalance('4k3/8/8/8/8/8/8/3QK2r w - - 0 1')).toBe(4));
  it('desfazer restaura posição e contagem', () => {
    const m = play('e2e4 e7e5');
    m.undo(); m.undo();
    expect([m.fen, m.ply, m.repetitions]).toEqual([START_FEN, 0, 1]);
  });
});
