import { Match, START_FEN, type MoveInput } from '@regnum/shared';
import { t } from '@/i18n';
import { newSession, patchGame, useGame, type Controller } from './store';

/** Tabuleiro livre: joga pelos dois lados e ramifica a partir de qualquer lance. */
export class AnalysisController implements Controller {
  private match: Match;

  constructor(initialFen = START_FEN, moves: MoveInput[] = [], names?: { w: string; b: string }) {
    this.match = Match.replay(initialFen, moves);
    const who = (name: string) => ({ name, kind: 'human', connected: true, disconnectedAt: null, ready: true }) as const;
    newSession({
      mode: 'analysis', control: 'both', initialFen: this.match.initialFen, moves: [...this.match.history],
      cursor: moves.length ? this.match.ply : 0, orientation: 'w',
      players: { w: who(names?.w ?? t.common.white), b: who(names?.b ?? t.common.black) },
    });
  }

  move(input: MoveInput) {
    const { cursor } = useGame.getState();
    const past = this.match.history[cursor];
    // Repetir o lance já registrado apenas avança; um lance diferente substitui a continuação.
    if (past && past.from === input.from && past.to === input.to && past.promotion === input.promotion) return patchGame({ cursor: cursor + 1, selected: null });
    if (cursor < this.match.ply) this.match = Match.replay(this.match.initialFen, this.match.history.slice(0, cursor));
    if (this.match.move(input)) patchGame({ moves: [...this.match.history], cursor: this.match.ply, selected: null });
  }
  undo() { patchGame({ cursor: Math.max(0, useGame.getState().cursor - 1), selected: null }); }
  dispose() {}
}
