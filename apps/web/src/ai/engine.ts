import type { Match, MoveInput, PromotionPiece } from '@regnum/shared';
import { publicUrl } from '@/preview';

export type Level = 'beginner' | 'intermediate' | 'advanced' | 'expert' | 'master';

interface LevelSpec {
  /** Força nominal imposta pela própria engine (UCI_Elo). */
  elo?: number;
  depth?: number;
  movetime: number;
  /** Largura da escolha imperfeita: considera `lines` linhas com perda tolerada em centipeões. */
  slack?: { lines: number; cp: number; blunder: number };
}
/** O Stockfish limitado ainda é forte demais para iniciantes; por isso os níveis baixos escolhem entre linhas inferiores. */
export const LEVELS: Record<Level, LevelSpec> = {
  beginner: { depth: 4, movetime: 250, slack: { lines: 6, cp: 260, blunder: 0.16 } },
  intermediate: { depth: 7, movetime: 350, slack: { lines: 4, cp: 90, blunder: 0.04 } },
  advanced: { elo: 1900, movetime: 700 },
  expert: { elo: 2500, movetime: 1200 },
  master: { movetime: 2200 },
};

export interface Evaluation {
  depth: number;
  /** Centipeões do ponto de vista das brancas. */
  cp: number | null;
  /** Mate em n (positivo: brancas dão mate). */
  mate: number | null;
  pv: string[];
}

const parseUci = (s: string): MoveInput => {
  const m: MoveInput = { from: s.slice(0, 2), to: s.slice(2, 4) };
  if (s[4]) m.promotion = s[4] as PromotionPiece;
  return m;
};

/**
 * Stockfish (GPL-3.0) em Web Worker próprio, conversando apenas por UCI.
 * Uma busca por vez: pedidos novos interrompem o anterior.
 */
export class Engine {
  private worker: Worker;
  private listeners = new Set<(line: string) => void>();
  private chain: Promise<unknown> = Promise.resolve();

  private constructor() {
    this.worker = new Worker(publicUrl('vendor/stockfish/stockfish-19-lite-single.js'));
    this.worker.onmessage = (e: MessageEvent<string | { data: string }>) => {
      const line = typeof e.data === 'string' ? e.data : String(e.data?.data ?? '');
      for (const l of [...this.listeners]) l(line);
    };
  }

  static async create(): Promise<Engine> {
    const e = new Engine();
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('engine: tempo esgotado')), 30_000);
      e.worker.onerror = () => { clearTimeout(timer); reject(new Error('engine: falha ao carregar')); };
      const off = e.on((l) => { if (l.startsWith('uciok')) { clearTimeout(timer); off(); resolve(); } });
      e.send('uci');
    });
    e.send('setoption name Hash value 32');
    await e.ready();
    return e;
  }

  private send(cmd: string) { this.worker.postMessage(cmd); }
  private on(fn: (line: string) => void) { this.listeners.add(fn); return () => void this.listeners.delete(fn); }
  private ready() {
    return new Promise<void>((resolve) => { const off = this.on((l) => { if (l.startsWith('readyok')) { off(); resolve(); } }); this.send('isready'); });
  }

  /** Enfileira a busca: interrompe a corrente e espera seu `bestmove` antes de iniciar outra. */
  private search<T>(run: () => Promise<T>): Promise<T> {
    this.send('stop');
    const next = this.chain.then(run, run);
    this.chain = next.catch(() => {});
    return next;
  }

  play(match: Match, level: Level, msLeft?: number, incrementMs = 0): Promise<MoveInput | null> {
    const spec = LEVELS[level];
    return this.search(async () => {
      this.send(`setoption name MultiPV value ${spec.slack?.lines ?? 1}`);
      this.send(`setoption name UCI_LimitStrength value ${spec.elo ? 'true' : 'false'}`);
      if (spec.elo) this.send(`setoption name UCI_Elo value ${spec.elo}`);
      await this.ready();
      // O histórico importa para a engine enxergar repetições.
      const moves = match.history.map((m) => m.from + m.to + (m.promotion ?? '')).join(' ');
      this.send(`position fen ${match.initialFen}${moves ? ` moves ${moves}` : ''}`);
      const budget = msLeft === undefined ? spec.movetime : Math.max(40, Math.min(spec.movetime, msLeft / 28 + incrementMs * 0.6));
      const lines = new Map<number, { cp: number; move: string }>();
      const best = await new Promise<string>((resolve) => {
        const off = this.on((l) => {
          const m = /multipv (\d+) score (cp|mate) (-?\d+).* pv (\S+)/.exec(l);
          if (m) lines.set(Number(m[1]), { cp: m[2] === 'cp' ? Number(m[3]) : Math.sign(Number(m[3])) * (10_000 - Math.abs(Number(m[3]))), move: m[4]! });
          if (l.startsWith('bestmove')) { off(); resolve(l.split(' ')[1]!); }
        });
        this.send(`go movetime ${Math.round(budget)}${spec.depth ? ` depth ${spec.depth}` : ''}`);
      });
      if (!best || best === '(none)') return null;
      return parseUci(spec.slack ? pickImperfect([...lines.values()], spec.slack, best) : best);
    });
  }

  /** Avaliação contínua; `onUpdate` recebe cada aprofundamento. */
  analyse(fen: string, onUpdate: (e: Evaluation) => void, depth = 20): Promise<void> {
    const sign = fen.split(' ')[1] === 'b' ? -1 : 1;
    return this.search(async () => {
      this.send('setoption name MultiPV value 1');
      this.send('setoption name UCI_LimitStrength value false');
      await this.ready();
      this.send(`position fen ${fen}`);
      await new Promise<void>((resolve) => {
        const off = this.on((l) => {
          const m = /^info .*?\bdepth (\d+).* score (cp|mate) (-?\d+)(?! (?:lower|upper)bound).* pv (.+)$/.exec(l);
          if (m) onUpdate({ depth: Number(m[1]), cp: m[2] === 'cp' ? sign * Number(m[3]) : null, mate: m[2] === 'mate' ? sign * Number(m[3]) : null, pv: m[4]!.trim().split(' ') });
          if (l.startsWith('bestmove')) { off(); resolve(); }
        });
        this.send(`go depth ${depth} movetime 12000`);
      });
    });
  }

  stop() { this.send('stop'); }
}

/** Escolhe entre linhas próximas da melhor, com chance de deslize. Nunca ignora mate em favor próprio a um lance. */
export function pickImperfect(lines: { cp: number; move: string }[], slack: NonNullable<LevelSpec['slack']>, fallback: string, random = Math.random): string {
  if (!lines.length) return fallback;
  const sorted = [...lines].sort((a, b) => b.cp - a.cp);
  const top = sorted[0]!.cp;
  if (top >= 9_999) return sorted[0]!.move;
  if (random() < slack.blunder) return sorted[Math.floor(random() * sorted.length)]!.move;
  const pool = sorted.filter((l) => top - l.cp <= slack.cp);
  const weights = pool.map((l) => Math.exp(-(top - l.cp) / (slack.cp * 0.6)));
  let r = random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) if ((r -= weights[i]!) <= 0) return pool[i]!.move;
  return pool[0]!.move;
}

let shared: Promise<Engine> | null = null;
export function getEngine(): Promise<Engine> {
  shared ??= Engine.create().catch((e: unknown) => { shared = null; throw e; });
  return shared;
}
