import {
  Match, START_FEN, createClock, hasFlagged, opposite, pressClock, remaining, startClock, stopClock,
  type ClockState, type Color, type MoveInput, type Outcome, type TimeControl,
} from '@regnum/shared';
import { getEngine, type Level } from '@/ai/engine';
import { t } from '@/i18n';
import { newSession, patchGame, useGame, type Controller } from './store';

export interface OfflineConfig {
  mode: 'local' | 'ai';
  timeControl: TimeControl;
  names: Record<Color, string>;
  autoFlip: boolean;
  level?: Level;
  /** Cor do jogador humano contra o computador. */
  human?: Color;
}
interface Saved { config: OfflineConfig; moves: MoveInput[]; clock: ClockState | null; savedAt: number }
const KEY = 'regnum.offline';

/** Partida no próprio dispositivo: dois jogadores locais ou contra o Stockfish. */
export class OfflineController implements Controller {
  private match = new Match();
  private clock: ClockState;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;
  private turnToken = 0;

  constructor(private cfg: OfflineConfig, saved?: Saved) {
    this.clock = createClock(cfg.timeControl);
    if (saved) {
      this.match = Match.replay(START_FEN, saved.moves);
      if (saved.clock) this.clock = saved.clock;
    }
    const kind = (c: Color) => (cfg.mode === 'ai' && cfg.human !== c ? 'engine' : 'human');
    const who = (c: Color) => ({ name: cfg.names[c], kind: kind(c), connected: true, disconnectedAt: null, ready: true }) as const;
    newSession({
      mode: cfg.mode, moves: [...this.match.history], cursor: this.match.ply, autoFlip: cfg.autoFlip, timeControl: cfg.timeControl,
      control: cfg.mode === 'ai' ? cfg.human! : 'both', players: { w: who('w'), b: who('b') },
      orientation: cfg.mode === 'ai' ? cfg.human! : cfg.autoFlip ? this.match.turn : 'w',
      clock: cfg.timeControl.initial ? this.clock : null,
    });
    const delay = saved ? 0 : 1200;
    this.clock = startClock(this.clock, this.match.turn, Date.now() + delay);
    this.publish();
    if (cfg.mode === 'ai') setTimeout(() => void this.engineTurn(), delay);
  }

  static saved(): Saved | null {
    try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null; } catch { return null; }
  }
  static clearSaved() { try { localStorage.removeItem(KEY); } catch { /* sem armazenamento, nada a limpar */ } }
  static resume(): OfflineController | null {
    const s = OfflineController.saved();
    try { return s && new OfflineController(s.config, s); } catch { OfflineController.clearSaved(); return null; }
  }

  private save() {
    if (this.match.ply === 0) return;
    const clock = stopClock(this.clock, Date.now());
    const moves = this.match.history.map(({ from, to, promotion }) => ({ from, to, ...(promotion && { promotion }) }));
    try { localStorage.setItem(KEY, JSON.stringify({ config: this.cfg, moves, clock, savedAt: Date.now() } satisfies Saved)); } catch { /* cota cheia: a partida segue */ }
  }

  private publish(extra: Parameters<typeof patchGame>[0] = {}) {
    const engineIdle = this.cfg.mode === 'local' || this.match.turn === this.cfg.human;
    patchGame({
      moves: [...this.match.history], cursor: this.match.ply, clock: this.cfg.timeControl.initial ? this.clock : null,
      claimable: engineIdle ? this.match.claimableDraw() : null, selected: null, ...extra,
    });
    this.schedule();
  }

  private schedule() {
    clearTimeout(this.timer);
    if (this.disposed || this.clock.unlimited || !this.clock.running) return;
    const now = Date.now();
    this.timer = setTimeout(() => {
      if (hasFlagged(this.clock, Date.now())) this.finish(this.match.timeoutOutcome(this.clock.running!));
      else this.schedule();
    }, Math.max(0, this.clock.since - now) + remaining(this.clock, this.clock.running, now) + 5);
  }

  move(input: MoveInput) {
    if (useGame.getState().outcome) return;
    const now = Date.now();
    if (hasFlagged(this.clock, now)) return this.finish(this.match.timeoutOutcome(this.clock.running!));
    const color = this.match.turn;
    const record = this.match.move(input);
    if (!record) return;
    this.clock = pressClock(this.clock, color, now);
    if (!this.clock.unlimited) record.clock = this.clock[color];
    const auto = this.match.automaticOutcome();
    if (auto) return this.finish(auto);
    this.publish();
    if (this.cfg.autoFlip) setTimeout(() => { if (!this.disposed) patchGame({ orientation: this.match.turn }); }, 650);
    this.save();
    if (this.cfg.mode === 'ai') void this.engineTurn();
  }

  private async engineTurn() {
    if (this.disposed || this.match.turn === this.cfg.human || useGame.getState().outcome) return;
    const token = ++this.turnToken;
    patchGame({ thinking: true });
    try {
      const engine = await getEngine();
      const started = Date.now();
      const left = remaining(this.clock, this.match.turn, started);
      const best = await engine.play(this.match, this.cfg.level!, Number.isFinite(left) ? left : undefined, this.cfg.timeControl.increment * 1000);
      if (this.disposed || token !== this.turnToken) return;
      // Resposta instantânea parece mecânica: garante um tempo mínimo de reflexão, sem gastar relógio curto.
      const pause = Math.min(650, Number.isFinite(left) ? left / 60 : 650) - (Date.now() - started);
      if (pause > 0) await new Promise((r) => setTimeout(r, pause));
      if (this.disposed || token !== this.turnToken) return;
      patchGame({ thinking: false });
      if (best) this.move(best);
    } catch {
      if (!this.disposed) { patchGame({ thinking: false }); (await import('@/store/ui')).useUi.getState().toast(t.analysis.engineError); }
    }
  }

  private finish(outcome: Outcome) {
    this.turnToken++;
    this.clock = stopClock(this.clock, Date.now());
    clearTimeout(this.timer);
    this.publish({ outcome, thinking: false, claimable: null });
    OfflineController.clearSaved();
  }

  resign() { this.finish({ winner: opposite(this.cfg.human ?? this.match.turn), reason: 'resignation' }); }
  /** Em partida local, a confirmação na tela equivale ao acordo dos dois. */
  offerDraw() { if (this.cfg.mode === 'local') this.finish({ winner: null, reason: 'agreement' }); }
  claimDraw() { const c = this.match.claimableDraw(); if (c) this.finish({ winner: null, reason: c }); }

  /** Volta um lance (contra o computador, o par de lances). */
  undo() {
    if (useGame.getState().outcome || !this.match.ply) return;
    this.turnToken++;
    this.match.undo();
    if (this.cfg.mode === 'ai' && this.match.turn !== this.cfg.human && this.match.ply) this.match.undo();
    this.clock = { ...this.clock, running: this.match.turn, since: Date.now() };
    this.publish({ thinking: false, ...(this.cfg.autoFlip && { orientation: this.match.turn }) });
    this.save();
    if (this.cfg.mode === 'ai') void this.engineTurn();
  }

  again() {
    const cfg = this.cfg.mode === 'ai' ? { ...this.cfg, human: opposite(this.cfg.human!), names: { w: this.cfg.names.b, b: this.cfg.names.w } } : this.cfg;
    void import('./start').then((m) => m.startOffline(cfg));
  }

  dispose() { this.disposed = true; this.turnToken++; clearTimeout(this.timer); }
}
