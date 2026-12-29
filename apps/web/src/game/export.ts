import { buildPgn } from '@regnum/shared';
import { t } from '@/i18n';
import { PREVIEW } from '@/preview';
import { useUi } from '@/store/ui';
import { useGame } from './store';

export function currentPgn(): string {
  const s = useGame.getState();
  return buildPgn(s.moves, {
    white: s.players.w.name, black: s.players.b.name, outcome: s.outcome, initialFen: s.initialFen, site: location.origin,
    ...(s.mode !== 'analysis' && { timeControl: s.timeControl }), ...(s.mode !== 'online' && { event: s.mode === 'analysis' ? 'REGNUM — Análise' : 'REGNUM — Partida casual' }),
  });
}
export function exportPgn(): void {
  const s = useGame.getState(), pgn = currentPgn();
  const safe = (n: string) => n.normalize('NFD').replace(/[^\w-]+/g, '') || 'jogador';
  if (PREVIEW) { void navigator.clipboard?.writeText(pgn).then(() => useUi.getState().toast(t.preview.pgnCopied)); return; }
  const url = URL.createObjectURL(new Blob([pgn], { type: 'application/x-chess-pgn' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `regnum-${safe(s.players.w.name)}-${safe(s.players.b.name)}-${new Date().toISOString().slice(0, 10)}.pgn` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
