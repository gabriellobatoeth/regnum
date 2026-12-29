import type { MoveInput } from '@regnum/shared';
import { useSettings } from '@/store/settings';
import { useUi } from '@/store/ui';
import { AnalysisController } from './analysis';
import { OfflineController, type OfflineConfig } from './offline';
import { endSession, setController, useGame } from './store';

function playIntro() {
  const { intro, camera } = useSettings.getState();
  const { webglFailed, sceneReady } = useUi.getState();
  useUi.getState().set({ introPlaying: intro && camera !== 'flat' && !webglFailed && sceneReady });
}

export function startOffline(cfg: OfflineConfig) {
  OfflineController.clearSaved();
  setController(null);
  setController(new OfflineController(cfg));
  useUi.getState().go('game');
  playIntro();
}
export function resumeOffline() {
  setController(null);
  const c = OfflineController.resume();
  if (!c) return;
  setController(c);
  useUi.getState().go('game');
}
export function startAnalysis(fen?: string, moves?: MoveInput[], names?: { w: string; b: string }) {
  setController(null);
  setController(new AnalysisController(fen, moves, names));
  useUi.getState().go('game');
}
/** Leva a partida atual (inclusive online encerrada) para o tabuleiro livre. */
export function analyseCurrent() {
  const s = useGame.getState();
  startAnalysis(s.initialFen, s.moves.map(({ from, to, promotion }) => ({ from, to, ...(promotion && { promotion }) })), { w: s.players.w.name, b: s.players.b.name });
}
export function leaveGame() {
  endSession();
  useUi.getState().go('home');
}
export { playIntro };
