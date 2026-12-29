import { useEffect, useState } from 'react';
import { Match, type MoveInput, type PromotionPiece } from '@regnum/shared';
import { getEngine, type Evaluation } from '@/ai/engine';
import { exportPgn } from '@/game/export';
import { startAnalysis } from '@/game/start';
import { fenAt, probe, useGame } from '@/game/store';
import { t } from '@/i18n';
import { useUi } from '@/store/ui';
import { Button } from './controls';
import css from './Hud.module.css';

/** Avalia a posição exibida. Só existe no modo de análise: nunca é montado em partida online. */
function useEvaluation(fen: string) {
  const [ev, setEv] = useState<Evaluation | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setEv(null);
    if (probe(fen).automaticOutcome()) return;
    const id = setTimeout(() => {
      getEngine().then((e) => { if (alive) return e.analyse(fen, (v) => { if (alive) setEv(v); }); }).catch(() => { if (alive) setFailed(true); });
    }, 120);
    return () => { alive = false; clearTimeout(id); };
  }, [fen]);
  useEffect(() => () => { void getEngine().then((e) => e.stop()).catch(() => {}); }, []);
  return { ev, failed };
}
const toSan = (fen: string, pv: string[]) => {
  const m = new Match(fen), out: string[] = [];
  let [, turn, , , , n] = fen.split(' '), no = Number(n);
  for (const u of pv.slice(0, 10)) {
    const move: MoveInput = { from: u.slice(0, 2), to: u.slice(2, 4), ...(u[4] && { promotion: u[4] as PromotionPiece }) };
    const r = m.move(move);
    if (!r) break;
    out.push(turn === 'w' ? `${no}. ${r.san}` : out.length ? r.san : `${no}… ${r.san}`);
    if (turn === 'b') no++;
    turn = turn === 'w' ? 'b' : 'w';
  }
  return out.join(' ');
};

export function AnalysisPanel({ compact }: { compact?: boolean }) {
  const fen = useGame((s) => fenAt(s, s.cursor));
  const { ev, failed } = useEvaluation(fen);
  const over = probe(fen).automaticOutcome();
  const score = over ? (over.winner ? '#' : '½') : !ev ? '…' : ev.mate !== null ? `#${ev.mate}` : `${ev.cp! > 0 ? '+' : ev.cp! < 0 ? '−' : ''}${(Math.abs(ev.cp!) / 100).toFixed(1).replace('.', ',')}`;
  const share = over ? (over.winner === 'w' ? 1 : over.winner === 'b' ? 0 : 0.5) : !ev ? 0.5 : ev.mate !== null ? (ev.mate > 0 ? 1 : 0) : 1 / (1 + Math.exp(-ev.cp! / 260));
  return <>
    <div className={css.eval} aria-label={t.analysis.live}>
      <div className={css.evalHead}><b data-testid="eval">{score}</b><span>{failed ? t.analysis.engineError : over ? t.end.reasons[over.reason] : ev ? `${t.analysis.engine}, ${t.analysis.depth.toLowerCase()} ${ev.depth}` : t.analysis.evaluating}</span></div>
      <div className={css.bar}><i style={{ transform: `scaleX(${share})` }} /></div>
      {!compact && <p className={css.line} data-testid="pv">{ev ? toSan(fen, ev.pv) : ''}</p>}
    </div>
    {!compact && <div className={css.tools} style={{ borderTop: 0, borderBottom: '1px solid var(--line)' }}>
      <Button small icon="copy" aria-label={t.analysis.copyFen} onClick={() => void navigator.clipboard?.writeText(fen).then(() => useUi.getState().toast(t.analysis.fenCopied))}>FEN</Button>
      <Button small icon="download" aria-label={t.end.exportPgn} onClick={exportPgn}>PGN</Button>
      <Button small onClick={() => useUi.getState().go('analysis')}>{t.analysis.import}</Button>
      <Button small icon="reset" onClick={() => startAnalysis()}>{t.analysis.reset}</Button>
    </div>}
  </>;
}
