import { Chess } from 'chess.js';
import { categoryOf, type TimeControl } from './clock.ts';
import { START_FEN } from './match.ts';
import type { MoveInput, MoveRecord, Outcome } from './types.ts';

export interface PgnInfo {
  white: string;
  black: string;
  date?: Date;
  event?: string;
  site?: string;
  round?: number;
  timeControl?: TimeControl;
  outcome?: Outcome | null;
  initialFen?: string;
}

export const resultToken = (o?: Outcome | null): string =>
  !o ? '*' : o.winner === 'w' ? '1-0' : o.winner === 'b' ? '0-1' : '1/2-1/2';

const TERMINATION: Record<Outcome['reason'], string> = {
  checkmate: 'normal', stalemate: 'normal', 'dead-position': 'normal', fivefold: 'normal', seventyfive: 'normal',
  threefold: 'normal', fifty: 'normal', agreement: 'normal', resignation: 'normal',
  timeout: 'time forfeit', 'timeout-insufficient': 'time forfeit', abandonment: 'abandoned',
};

const escape = (v: string) => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ');

function clk(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

/** PGN no formato de exportação: sete etiquetas obrigatórias, linhas ≤ 80 colunas. */
export function buildPgn(moves: readonly MoveRecord[], info: PgnInfo): string {
  const d = info.date ?? new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const result = resultToken(info.outcome);
  const tags: [string, string][] = [
    ['Event', info.event ?? 'REGNUM — Partida privada'],
    ['Site', info.site ?? '?'],
    ['Date', `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`],
    ['Round', String(info.round ?? '-')],
    ['White', info.white],
    ['Black', info.black],
    ['Result', result],
  ];
  if (info.timeControl) {
    const tc = info.timeControl;
    tags.push(['TimeControl', tc.initial === 0 ? '-' : tc.increment ? `${tc.initial}+${tc.increment}` : String(tc.initial)]);
    tags.push(['EventType', categoryOf(tc)]);
  }
  if (info.outcome) tags.push(['Termination', TERMINATION[info.outcome.reason]]);
  const fen = info.initialFen ?? START_FEN;
  if (fen !== START_FEN) tags.push(['SetUp', '1'], ['FEN', fen]);

  const [, turn, , , , full] = fen.split(' ');
  let n = Number(full ?? 1);
  let white = turn !== 'b';
  const tokens: string[] = [];
  let needNumber = true;
  for (const m of moves) {
    if (white) tokens.push(`${n}.`);
    else if (needNumber) tokens.push(`${n}...`);
    tokens.push(m.san);
    needNumber = false;
    if (m.clock !== undefined && Number.isFinite(m.clock)) {
      tokens.push('{[%clk', `${clk(m.clock)}]}`);
      needNumber = true;
    }
    if (!white) n++;
    white = !white;
  }
  tokens.push(result);
  const lines: string[] = [];
  let line = '';
  for (const t of tokens) {
    if (line && line.length + 1 + t.length > 80) { lines.push(line); line = t; }
    else line = line ? `${line} ${t}` : t;
  }
  lines.push(line);
  return `${tags.map(([k, v]) => `[${k} "${escape(v)}"]`).join('\n')}\n\n${lines.join('\n')}\n`;
}

/** Lê um PGN e devolve posição inicial e lances; `null` se for inválido. */
export function parsePgn(text: string): { initialFen: string; moves: MoveInput[]; white: string; black: string } | null {
  try {
    const c = new Chess();
    // chess.js não aceita aspas escapadas nas etiquetas, embora o padrão PGN as permita.
    c.loadPgn(text.trim().replace(/\\"/g, "'").replace(/\\\\/g, '\\'));
    const h = c.getHeaders();
    const moves = c.history({ verbose: true }).map((m) => {
      const mv: MoveInput = { from: m.from, to: m.to };
      if (m.promotion) mv.promotion = m.promotion as MoveInput['promotion'];
      return mv;
    });
    if (!moves.length) return null;
    return { initialFen: h['FEN'] || START_FEN, moves, white: h['White'] || 'Brancas', black: h['Black'] || 'Pretas' };
  } catch {
    return null;
  }
}
