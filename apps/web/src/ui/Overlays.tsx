import { useEffect, useRef, type ReactNode } from 'react';
import { opposite, type Color, type PromotionPiece } from '@regnum/shared';
import { Piece2D } from '@/board2d/Piece2D';
import { exportPgn } from '@/game/export';
import { analyseCurrent, leaveGame } from '@/game/start';
import { choosePromotion, fenAt, getController, patchGame, turnOf, useGame } from '@/game/store';
import { t } from '@/i18n';
import { useSettings, type AnimationMode, type Quality } from '@/store/settings';
import { SOURCE_URL, publicUrl } from '@/preview';
import { useUi } from '@/store/ui';
import { detectDevice } from '@/three/quality';
import { Button, IconButton, Range, Rule, Segments, Toggle } from './controls';
import { Mark } from './Logo';
import css from './Overlays.module.css';

/** Prende o foco dentro do diálogo e o devolve ao fechar. */
function useDialog(onClose?: () => void) {
  const ref = useRef<HTMLDivElement>(null), close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const el = ref.current!, before = document.activeElement as HTMLElement | null;
    const focusable = () => [...el.querySelectorAll<HTMLElement>('button:not(:disabled), input, textarea, a[href]')].filter((x) => x.tabIndex >= 0);
    (el.querySelector<HTMLElement>('[data-autofocus]') ?? focusable()[0] ?? el).focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && close.current) { e.stopPropagation(); close.current(); return; }
      if (e.key !== 'Tab') return;
      const f = focusable(), i = f.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0]?.focus(); }
    };
    el.addEventListener('keydown', key);
    return () => { el.removeEventListener('keydown', key); before?.focus?.({ preventScroll: true }); };
  }, []);
  return ref;
}

export function Confirm({ title, lead, action, danger, onConfirm, onClose }: { title: string; lead: string; action: string; danger?: boolean; onConfirm: () => void; onClose: () => void }) {
  const ref = useDialog(onClose);
  return (
    <div className={css.scrim} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="alertdialog" aria-modal="true" aria-label={title} className={css.dialog}>
        <h2>{title}</h2><p>{lead}</p>
        <div className={css.actions}><Button onClick={onClose} data-autofocus>{t.common.cancel}</Button><Button kind={danger ? 'danger' : undefined} onClick={() => { onClose(); onConfirm(); }}>{action}</Button></div>
      </div>
    </div>
  );
}

export function Promotion() {
  const s = useGame();
  return s.promotion ? <PromotionDialog color={turnOf(fenAt(s, s.cursor))} /> : null;
}
function PromotionDialog({ color }: { color: Color }) {
  const ref = useDialog(() => choosePromotion(null));
  return (
    <div className={css.scrim} onClick={(e) => e.target === e.currentTarget && choosePromotion(null)}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={t.game.promotion} className={`${css.dialog} ${css.promotion}`}>
        <h2>{t.game.promotion}</h2>
        <div className={css.choices}>
          {(['q', 'r', 'b', 'n'] as PromotionPiece[]).map((p) => <button key={p} type="button" className={css.choice} data-promote={p} onClick={() => choosePromotion(p)}><Piece2D type={p} color={color} />{t.pieces[p]}</button>)}
        </div>
      </div>
    </div>
  );
}

export function GameOver() {
  const s = useGame();
  return s.outcome && !s.outcomeDismissed && s.mode !== 'analysis' ? <GameOverDialog /> : null;
}
function GameOverDialog() {
  const s = useGame(), o = s.outcome!;
  const dismiss = () => patchGame({ outcomeDismissed: true });
  const ref = useDialog(dismiss);
  const own = s.control === 'w' || s.control === 'b' ? s.control : null;
  const title = !o.winner ? t.end.draw : own ? (o.winner === own ? t.end.victory : t.end.defeat) : o.winner === 'w' ? t.end.whiteWins : t.end.blackWins;
  const online = s.mode === 'online', theirs = own && s.rematchOffer === opposite(own), mine = own && s.rematchOffer === own;
  const c = getController();
  return (
    <div className={css.scrim}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} data-testid="game-over" className={`${css.dialog} ${css.end}`}>
        <Mark className={css.crest} />
        <h2>{title}</h2>
        <p>{t.end.reasons[o.reason]}</p>
        <Rule />
        <div className={css.score}><span>{s.players.w.name}</span><b>{online && s.score ? `${half(s.score.w)} – ${half(s.score.b)}` : o.winner ? (o.winner === 'w' ? '1 – 0' : '0 – 1') : '½ – ½'}</b><span>{s.players.b.name}</span></div>
        {theirs && <p role="status">{`${s.players[opposite(own)].name} ${t.end.rematchFrom}`}</p>}
        <div className={css.endActions}>
          {online ? <Button kind="primary" disabled={!!mine} onClick={() => c?.offerRematch?.()} data-autofocus>{theirs ? t.end.rematchAccept : mine ? t.end.rematchSent : t.end.rematch}</Button>
            : <Button kind="primary" onClick={() => c?.again?.()} data-autofocus>{t.end.again}</Button>}
          <Button onClick={analyseCurrent}>{t.end.analyse}</Button>
          <Button onClick={exportPgn}>{t.end.exportPgn}</Button>
          <Button onClick={dismiss}>{t.end.view}</Button>
          <Button onClick={leaveGame}>{t.end.menu}</Button>
        </div>
      </div>
    </div>
  );
}
const half = (n: number) => (n % 1 ? `${Math.floor(n) || ''}½` : String(n));

function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useDialog(onClose);
  return <>
    <div className={css.backdrop} onClick={onClose} />
    <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={css.drawer}>
      <header><h2>{title}</h2><IconButton icon="close" label={t.common.close} onClick={onClose} /></header>
      <div className={css.drawerBody}>{children}</div>
    </div>
  </>;
}

export function Settings() {
  const { settingsOpen, set: setUi, webglFailed } = useUi(), s = useSettings();
  if (!settingsOpen) return null;
  const device = detectDevice();
  return (
    <Drawer title={t.settings.title} onClose={() => setUi({ settingsOpen: false })}>
      <section className={css.section}>
        <h3>{t.settings.graphics}</h3>
        {webglFailed ? <p>{t.errors.webgl}</p> : <>
          <Segments<Quality> label={t.settings.preset} value={s.quality} onChange={(quality) => s.set({ quality, qualityDetected: false })}
            options={(['low', 'medium', 'high', 'ultra'] as const).map((value) => ({ value, label: t.settings[value] }))} />
          <Range label={t.settings.resolution} min={0.5} max={1} step={0.05} value={s.resolution} onChange={(resolution) => s.set({ resolution })} />
          <Toggle label={t.settings.auto} hint={t.settings.autoHint} value={s.autoQuality} onChange={(autoQuality) => s.set({ autoQuality })} />
          <Toggle label={t.settings.ambient} value={s.ambientMotion} onChange={(ambientMotion) => s.set({ ambientMotion })} />
          <Toggle label={t.settings.showFps} value={s.showFps} onChange={(showFps) => s.set({ showFps })} />
          {device.gpu && <span className={css.device}>{t.settings.device}: {device.gpu}</span>}
        </>}
      </section>
      <section className={css.section}>
        <h3>{t.settings.audio}</h3>
        <Toggle label={t.settings.mute} value={s.muted} onChange={(muted) => s.set({ muted })} />
        {(['effects', 'alerts', 'ambience', 'music'] as const).map((c) => <Range key={c} label={t.settings[c]} value={s.volumes[c]} onChange={(v) => s.setVolume(c, v)} />)}
        <Toggle label={t.settings.musicInGame} value={s.musicInGame} onChange={(musicInGame) => s.set({ musicInGame })} />
      </section>
      <section className={css.section}>
        <h3>{t.settings.board}</h3>
        <Segments<AnimationMode> label={t.settings.animation} value={s.animation} onChange={(animation) => s.set({ animation })}
          options={[{ value: 'full', label: t.settings.animFull }, { value: 'reduced', label: t.settings.animReduced }, { value: 'off', label: t.settings.animOff }]} />
        <Toggle label={t.settings.intro} value={s.intro} onChange={(intro) => s.set({ intro })} />
        <Toggle label={t.settings.hints} value={s.hints} onChange={(hints) => s.set({ hints })} />
        <Toggle label={t.settings.coords} value={s.coords} onChange={(coords) => s.set({ coords })} />
      </section>
    </Drawer>
  );
}

export function Credits() {
  const { creditsOpen, set } = useUi(), c = t.credits;
  if (!creditsOpen) return null;
  return (
    <Drawer title={c.title} onClose={() => set({ creditsOpen: false })}>
      <section className={css.section}><p>{c.lead}</p><p>{c.engine}</p>
        {SOURCE_URL && <p><a href={SOURCE_URL} target="_blank" rel="noreferrer">{c.gameSource}</a></p>}
        <p><a href={publicUrl('vendor/stockfish/COPYING.txt')} target="_blank" rel="noreferrer">{c.engineLicense}</a> · <a href="https://github.com/nmrugg/stockfish.js" target="_blank" rel="noreferrer">{c.engineSource}</a></p>
        <p>{c.fonts}</p><p>{c.libs}</p></section>
      <section className={css.section}><h3>{c.privacy}</h3><p>{c.privacyText}</p></section>
    </Drawer>
  );
}

export function Toasts() {
  const toasts = useUi((s) => s.toasts);
  return <div className={css.toasts} role="status" aria-live="polite">{toasts.map((x) => <div key={x.id} className={css.toast}>{x.text}</div>)}</div>;
}

export function Loading() {
  const { sceneReady, webglFailed, loadProgress, screen, set } = useUi();
  if (sceneReady || webglFailed) return null;
  const note = loadProgress < 0.45 ? t.loading.hall : loadProgress < 0.8 ? t.loading.pieces : t.loading.light;
  return <div className={css.loading} data-testid="loading">
    <div className={css.loadingNote}>{note}{screen === 'game' && <Button small onClick={() => { useSettings.getState().set({ camera: 'flat' }); set({ introPlaying: false }); }}>{t.loading.skip}</Button>}</div>
    <i style={{ transform: `scaleX(${loadProgress})` }} />
  </div>;
}
