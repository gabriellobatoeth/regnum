import { opposite, type Color } from './types.ts';

export interface TimeControl {
  /** Tempo inicial em segundos; 0 = sem limite. */
  initial: number;
  /** Acréscimo por lance em segundos. */
  increment: number;
}

export type TimeCategory = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'unlimited';

export const DEFAULT_TIME: TimeControl = { initial: 600, increment: 0 };

export const TIME_PRESETS: { category: TimeCategory; options: TimeControl[] }[] = [
  { category: 'bullet', options: [{ initial: 60, increment: 0 }, { initial: 120, increment: 1 }] },
  { category: 'blitz', options: [{ initial: 180, increment: 0 }, { initial: 180, increment: 2 }, { initial: 300, increment: 0 }] },
  { category: 'rapid', options: [{ initial: 600, increment: 0 }, { initial: 600, increment: 5 }, { initial: 900, increment: 10 }, { initial: 1800, increment: 0 }] },
  { category: 'classical', options: [{ initial: 3600, increment: 0 }] },
  { category: 'unlimited', options: [{ initial: 0, increment: 0 }] },
];

/** Classificação pela duração estimada (tempo + 40 lances de acréscimo). */
export function categoryOf(tc: TimeControl): TimeCategory {
  if (tc.initial === 0) return 'unlimited';
  const est = tc.initial + 40 * tc.increment;
  if (est < 180) return 'bullet';
  if (est < 600) return 'blitz';
  if (est < 3600) return 'rapid';
  return 'classical';
}

export function formatTimeControl(tc: TimeControl): string {
  if (tc.initial === 0) return '∞';
  const m = tc.initial / 60;
  const label = Number.isInteger(m) ? String(m) : m === 0.5 ? '½' : m.toFixed(1).replace('.', ',');
  return `${label}+${tc.increment}`;
}

/** Tempo de tolerância antes de o adversário poder reivindicar vitória por abandono (ms). */
export const ABANDON_GRACE: Record<TimeCategory, number> = {
  bullet: 30_000, blitz: 60_000, rapid: 120_000, classical: 300_000, unlimited: 24 * 3_600_000,
};

export interface ClockState {
  w: number;
  b: number;
  /** Lado cujo tempo está correndo. */
  running: Color | null;
  /** Instante (epoch do servidor, ms) a partir do qual o tempo corre. Pode estar no futuro. */
  since: number;
  /** Acréscimo em ms. */
  increment: number;
  unlimited: boolean;
}

export function createClock(tc: TimeControl): ClockState {
  const ms = tc.initial * 1000;
  return { w: ms, b: ms, running: null, since: 0, increment: tc.increment * 1000, unlimited: tc.initial === 0 };
}

export const startClock = (c: ClockState, color: Color, at: number): ClockState => ({ ...c, running: color, since: at });

export function remaining(c: ClockState, color: Color, now: number): number {
  if (c.unlimited) return Infinity;
  const base = c[color];
  return c.running === color ? Math.max(0, base - Math.max(0, now - c.since)) : base;
}

export const hasFlagged = (c: ClockState, now: number): boolean =>
  !c.unlimited && c.running !== null && remaining(c, c.running, now) <= 0;

/**
 * Registra o lance de `color` e passa a vez. `lagCredit` devolve parte da latência
 * de rede medida pelo servidor, sem nunca devolver mais do que o tempo consumido.
 */
export function pressClock(c: ClockState, color: Color, now: number, lagCredit = 0): ClockState {
  if (c.unlimited) return { ...c, running: opposite(color), since: now };
  const spent = Math.max(0, now - c.since);
  const left = Math.max(0, c[color] - Math.max(0, spent - lagCredit)) + c.increment;
  return { ...c, [color]: left, running: opposite(color), since: now };
}

export function stopClock(c: ClockState, now: number): ClockState {
  if (c.running === null) return c;
  if (c.unlimited) return { ...c, running: null };
  return { ...c, [c.running]: remaining(c, c.running, now), running: null };
}
