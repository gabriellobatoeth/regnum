import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { materialBalance, opposite, remaining, type Color } from '@regnum/shared';
import { Board2D } from '@/board2d/Board2D';
import { KeyboardGrid } from '@/board2d/KeyboardGrid';
import { Piece2D } from '@/board2d/Piece2D';
import { exportPgn } from '@/game/export';
import { analyseCurrent, leaveGame } from '@/game/start';
import { capturedBy, piecesAt } from '@/game/timeline';
import { fenAt, flipBoard, gameNow, getController, isLive, seek, turnOf, useGame, type GameState } from '@/game/store';
import { t } from '@/i18n';
import { useSettings, type CameraMode } from '@/store/settings';
import { useUi } from '@/store/ui';
import { insets, rig } from '@/three/rig';
import { AnalysisPanel } from './AnalysisPanel';
import { Button, IconButton } from './controls';
import css from './Hud.module.css';
import { Mark } from './Logo';
import { Confirm } from './Overlays';

export function useMedia(query: string) {
  const [match, setMatch] = useState(() => matchMedia(query).matches);
  useEffect(() => { const m = matchMedia(query), f = () => setMatch(m.matches); m.addEventListener('change', f); f(); return () => m.removeEventListener('change', f); }, [query]);
  return match;
}
const useNow = (ms: number, on: boolean) => { const [, set] = useState(0); useEffect(() => { if (!on) return; const id = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(id); }, [ms, on]); };

export function formatClock(ms: number): string {
  if (ms < 10_000) return `0:${(Math.ceil(ms / 100) / 10).toFixed(1).padStart(4, '0')}`;
  const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), p = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s % 60)}` : `${m}:${p(s % 60)}`;
}

function Clock({ color }: { color: Color }) {
  const clock = useGame((s) => s.clock), over = useGame((s) => !!s.outcome);
  const running = clock?.running === color && !over;
  useNow(100, running);
  if (!clock) return null;
  const left = remaining(clock, color, gameNow()), low = left < 20_000;
  return <time className={css.clock} role="timer" aria-label={`${t.a11y.clock}, ${color === 'w' ? t.common.white : t.common.black}`} data-testid={`clock-${color}`} data-running={running} data-low={low && (running || left === 0)}>{formatClock(left)}</time>;
}

function Plaque({ color }: { color: Color }) {
  const s = useGame(), p = s.players[color];
  const pieces = piecesAt(s.initialFen, s.moves, s.cursor), taken = capturedBy(pieces, color), diff = materialBalance(fenAt(s, s.cursor)) * (color === 'w' ? 1 : -1);
  const turn = turnOf(fenAt(s, s.moves.length)) === color && !s.outcome;
  const side = color === 'w' ? t.common.white : t.common.black, off = s.mode === 'online' && !p.connected;
  const [name, level] = p.kind === 'engine' ? p.name.split(', ') : [p.name];
  const status = p.name === side && s.mode !== 'online' ? '' : off ? t.game.disconnected : p.kind === 'engine' && s.thinking ? t.game.thinking : s.mode === 'online' && p.kind === 'remote' ? `${side}, ${t.game.connected.toLowerCase()}` : level ? `${side}, ${level}` : side;
  return (
    <section className={css.plaque} data-turn={turn} data-testid={`player-${color}`} aria-label={`${p.name}, ${side}`}>
      <div className={css.who}><Piece2D type="k" color={color} plain /><div style={{ minWidth: 0 }}><strong className={css.name} title={p.name}>{name}</strong><span className={css.status} data-off={off}>{s.mode === 'online' && <i aria-hidden />}{status}</span></div></div>
      <Clock color={color} />
      <div className={css.captured} aria-label={t.game.captured}>
        <span>{taken.map((x) => <Piece2D key={x.id} type={x.type} color={x.color} plain />)}</span>
        {diff > 0 && <b title={t.game.material}>+{diff}</b>}
      </div>
    </section>
  );
}

function Moves() {
  const { moves, cursor, initialFen } = useGame();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' }); }, [cursor]);
  const [, turn, , , , full] = initialFen.split(' '), offset = turn === 'b' ? 1 : 0, first = Number(full ?? 1);
  if (!moves.length) return <div className={css.moves}><p className={css.empty}>{t.game.noMoves}</p></div>;
  const cell = (i: number) => (i < 0 || i >= moves.length ? <span key={i} style={{ paddingLeft: 9 }}>{i < 0 ? '…' : ''}</span>
    : <button key={i} type="button" className={css.move} aria-current={cursor === i + 1} data-ply={i + 1} onClick={() => seek(i + 1)}>{moves[i]!.san}</button>);
  return (
    <div ref={box} className={css.moves} role="list" aria-label={t.game.moves} data-testid="moves">
      {Array.from({ length: Math.ceil((moves.length + offset) / 2) }, (_, r) => <div key={r} role="listitem" className={css.moveRow}><span>{first + r}.</span>{cell(r * 2 - offset)}{cell(r * 2 + 1 - offset)}</div>)}
    </div>
  );
}
function Nav() {
  const { cursor, moves } = useGame();
  return <div className={css.nav}>
    <IconButton icon="first" label={t.game.first} disabled={!cursor} onClick={() => seek(0)} />
    <IconButton icon="prev" label={t.game.prev} disabled={!cursor} onClick={() => seek(cursor - 1)} />
    <IconButton icon="next" label={t.game.next} disabled={cursor === moves.length} onClick={() => seek(cursor + 1)} />
    <IconButton icon="last" label={t.game.last} disabled={cursor === moves.length} onClick={() => seek(moves.length)} />
  </div>;
}

/** Tudo o que pede atenção ou decisão: propostas, quedas de conexão, reivindicações e revisão. */
function useNotices(): ReactNode[] {
  const s = useGame(), c = getController(), out: ReactNode[] = [];
  const own = s.control === 'w' || s.control === 'b' ? s.control : null, rival = own && s.players[opposite(own)];
  const playing = !!s.mode && s.mode !== 'analysis' && !s.outcome;
  const away = s.mode === 'online' && playing && rival && !rival.connected;
  useNow(500, !!away);
  const card = (key: string, title: string, text?: string, actions?: ReactNode, tone?: 'wine') => (
    <div key={key} className={css.notice} data-tone={tone} role="status"><div><strong>{title}</strong>{text && <p>{text}</p>}</div>{actions && <div className={css.noticeActions}>{actions}</div>}</div>
  );
  if (s.connection === 'reconnecting' && s.mode === 'online') out.push(card('net', t.game.reconnecting, t.game.reconnectingLead, undefined, 'wine'));
  if (away) {
    const wait = s.abandonAt ? s.abandonAt - gameNow() : null;
    out.push(card('away', `${rival.name} ${t.game.opponentAway}`, wait !== null && wait > 0 ? `${t.game.opponentAwayLead} ${t.game.claimIn} ${formatClock(Math.max(10_000, wait))}.` : t.game.opponentAwayLead,
      wait !== null && wait <= 0 ? <Button small onClick={() => c?.claimAbandon?.()}>{t.game.claimWin}</Button> : undefined, 'wine'));
  }
  if (playing && own && s.drawOffer === opposite(own)) out.push(card('draw', `${rival!.name} ${t.game.drawOfferFrom}`, undefined, <><Button small onClick={() => c?.acceptDraw?.()}>{t.game.accept}</Button><Button small onClick={() => c?.declineDraw?.()}>{t.game.decline}</Button></>));
  if (playing && s.claimable && isLive(s) && (!own || turnOf(fenAt(s, s.moves.length)) === own)) out.push(card('claim', t.game.claimDraw, s.claimable === 'threefold' ? t.game.claimThreefold : t.game.claimFifty, <Button small onClick={() => c?.claimDraw?.()}>{t.game.claimDraw}</Button>));
  if (playing && !isLive(s)) out.push(card('past', t.game.browsing, undefined, <Button small onClick={() => seek(s.moves.length)}>{t.game.backToLive}</Button>));
  return out;
}

type Ask = 'resign' | 'draw' | 'leave' | null;
function Actions({ ask }: { ask: (a: Ask) => void }) {
  const s = useGame(), c = getController(), own = s.control === 'w' || s.control === 'b' ? s.control : null;
  if (s.outcome) return <div className={css.actions}><Button small onClick={analyseCurrent}>{t.end.analyse}</Button><Button small icon="download" aria-label={t.end.exportPgn} onClick={exportPgn}>PGN</Button></div>;
  return (
    <div className={css.actions}>
      {s.mode === 'online' && <Button small icon="draw" disabled={s.drawOffer !== null || s.moves.length < 2} onClick={() => c?.offerDraw?.()}>{own && s.drawOffer === own ? t.game.drawOffered : t.game.offerDraw}</Button>}
      {s.mode === 'local' && <Button small onClick={() => ask('draw')}>{t.end.draw}</Button>}
      {s.mode !== 'online' && <Button small disabled={!s.moves.length} onClick={() => c?.undo?.()}>{t.game.undo}</Button>}
      <Button small icon={s.mode === 'local' ? undefined : 'flag'} onClick={() => ask('resign')}>{t.game.resign}</Button>
    </div>
  );
}

const CAMERAS: CameraMode[] = ['player', 'strategic', 'top', 'free', 'flat'];
function CameraMenu({ style, onClose }: { style: React.CSSProperties; onClose: () => void }) {
  const camera = useSettings((s) => s.camera), failed = useUi((s) => s.webglFailed), ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest('[data-camera-button]')) onClose(); };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('pointerdown', away); addEventListener('keydown', key);
    ref.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', key); };
  }, [onClose]);
  return (
    <div ref={ref} role="menu" aria-label={t.game.camera} className={css.popover} style={style}>
      {CAMERAS.map((m) => <button key={m} type="button" role="menuitemradio" aria-checked={failed ? m === 'flat' : camera === m} disabled={failed && m !== 'flat'} className={css.option} onClick={() => { useSettings.getState().set({ camera: m }); useUi.getState().resetCamera(); onClose(); }}>{t.cameras[m]}</button>)}
      <hr style={{ width: '100%', border: 0, borderTop: '1px solid var(--line)', margin: '5px 0' }} />
      <button type="button" role="menuitem" className={css.option} disabled={failed || camera === 'flat'} onClick={() => { useUi.getState().resetCamera(); onClose(); }}>{t.game.resetCamera}</button>
      <button type="button" role="menuitem" className={css.option} onClick={() => { flipBoard(); onClose(); }}>{t.game.flip}</button>
    </div>
  );
}

const toggleFullscreen = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => {}); };
function useFullscreen() { const [on, set] = useState(false); useEffect(() => { const f = () => set(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []); return on; }

function StartNote() {
  const startsAt = useGame((s) => s.startsAt), intro = useUi((s) => s.introPlaying);
  const left = startsAt ? Math.ceil((startsAt - gameNow()) / 1000) : 0;
  useNow(200, left > 0);
  if (left <= 0 && !intro) return null;
  return <div className={css.start}>{left > 0 && <span role="timer">{t.game.startsIn} <b>{left}</b></span>}{intro && <Button small onClick={() => useUi.getState().set({ introPlaying: false })}>{t.game.skipIntro}</Button>}</div>;
}

function useShortcuts(ask: (a: Ask) => void) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest('input, textarea, [role=dialog], [role=alertdialog], [role=menu], [role=radiogroup]')) return;
      const s = useGame.getState(), ui = useUi.getState();
      const map: Record<string, () => void> = {
        ArrowLeft: () => seek(s.cursor - 1), ArrowRight: () => seek(s.cursor + 1), Home: () => seek(0), End: () => seek(s.moves.length),
        f: flipBoard, z: () => ui.set({ focus: !ui.focus }), m: () => useSettings.getState().set({ muted: !useSettings.getState().muted }), r: ui.resetCamera,
        c: () => { const st = useSettings.getState(), i = CAMERAS.indexOf(st.camera); if (!ui.webglFailed) st.set({ camera: CAMERAS[(i + 1) % CAMERAS.length]! }); },
        Escape: () => { if (ui.introPlaying) ui.set({ introPlaying: false }); else if (ui.focus) ui.set({ focus: false }); },
      };
      const run = map[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (run) { e.preventDefault(); run(); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [ask]);
}

const live = (s: GameState) => !!s.mode && s.mode !== 'analysis' && !s.outcome && s.moves.length > 0;

export function Hud() {
  const s = useGame(), ui = useUi(), { muted, camera, panelOpen, set } = useSettings();
  const portrait = useMedia('(max-width: 760px), (max-aspect-ratio: 0.95)'), full = useFullscreen();
  const [ask, setAsk] = useState<Ask>(null), [cameraOpen, setCameraOpen] = useState(false), [sheet, setSheet] = useState(false);
  const notices = useNotices(), analysis = s.mode === 'analysis', flat = camera === 'flat' || ui.webglFailed;
  useShortcuts(setAsk);

  // Mede o que a interface ocupa: o tabuleiro (2D ou 3D) é enquadrado no restante.
  const root = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState({ x: 0, y: 0, w: innerWidth, h: innerHeight });
  useLayoutEffect(() => {
    const measure = () => {
      const el = root.current;
      if (!el) return;
      const W = innerWidth, H = innerHeight, size = (k: string) => el.querySelector(`[data-inset="${k}"]`)?.getBoundingClientRect();
      const top = size('top'), bottom = size('bottom'), left = size('left'), right = size('right');
      const gap = portrait ? 8 : 20;
      Object.assign(insets, { top: (top?.bottom ?? 0) + gap, bottom: (bottom ? H - bottom.top : 0) + gap, left: portrait ? 6 : (left?.right ?? 0) + gap, right: portrait ? 6 : (right ? W - right.left : 0) + gap });
      const next = { x: insets.left, y: insets.top, w: W - insets.left - insets.right, h: H - insets.top - insets.bottom };
      setArea((a) => (a.x === next.x && a.y === next.y && a.w === next.w && a.h === next.h ? a : next));
      rig.moving = true;
    };
    measure();
    const ro = new ResizeObserver(measure);
    root.current?.querySelectorAll('[data-inset]').forEach((e) => ro.observe(e));
    addEventListener('resize', measure);
    return () => { ro.disconnect(); removeEventListener('resize', measure); };
  });

  if (!s.mode) return null;
  const near = s.orientation, far = opposite(near), open = panelOpen && !ui.focus;
  const leave = () => (live(s) ? setAsk('leave') : leaveGame());
  const cameraButton = <span data-camera-button><IconButton icon="camera" label={t.game.camera} aria-expanded={cameraOpen} aria-haspopup="menu" onClick={() => setCameraOpen((o) => !o)} /></span>;
  const soundButton = <IconButton icon={muted ? 'mute' : 'sound'} label={muted ? t.game.muted : t.game.sound} aria-pressed={!muted} onClick={() => set({ muted: !muted })} />;
  const settingsButton = <IconButton icon="settings" label={t.game.settings} onClick={() => ui.set({ settingsOpen: true })} />;
  const focusButton = <IconButton icon="focus" label={ui.focus ? t.game.exitFocus : t.game.focus} aria-pressed={ui.focus} onClick={() => ui.set({ focus: !ui.focus })} />;
  const size = Math.max(200, Math.floor(Math.min(area.w, area.h)));

  return <>
    {flat && <div className={css.stage}><div style={{ position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h, display: 'grid', placeItems: 'center' }}><Board2D size={size} /></div></div>}
    <div ref={root} className={css.hud} data-testid="hud">
      {!flat && <KeyboardGrid />}
      {portrait ? <>
        <header className={`${css.top} ${css.compact}`} data-inset="top"><Plaque color={far} /></header>
        {notices.length > 0 && !ui.focus && <div className={css.noticesFloat} style={{ left: 12, right: 12, top: insets.top + 6 }}>{notices}</div>}
        <footer className={`${css.bottom} ${css.compact}`} data-inset="bottom">
          {analysis && !ui.focus && !sheet && <AnalysisPanel compact />}
          {sheet && !ui.focus && <div className={css.sheet}>{analysis ? <AnalysisPanel /> : null}<Moves /><Nav />{!analysis && <Actions ask={setAsk} />}</div>}
          <Plaque color={near} />
          <div className={css.bar2}>
            {!ui.focus && <>
              <IconButton icon="menu" label={t.game.menu} onClick={leave} />
              <IconButton icon="list" label={t.game.moves} aria-expanded={sheet} onClick={() => setSheet(!sheet)} />
              {cameraButton}{soundButton}{settingsButton}</>}
            {focusButton}
          </div>
        </footer>
        {cameraOpen && <CameraMenu style={{ right: 12, bottom: insets.bottom }} onClose={() => setCameraOpen(false)} />}
      </> : <>
        {ui.focus ? <div className={css.exitFocus}>{focusButton}</div> : (
          <nav className={css.rail} data-inset="left" aria-label={t.game.panel}>
            <button type="button" className={css.brandButton} aria-label={t.end.menu} title={t.end.menu} onClick={leave}><Mark /></button>
            {cameraButton}{soundButton}{settingsButton}
            <IconButton icon="flip" label={t.game.flip} onClick={flipBoard} />
            {focusButton}
            <IconButton icon={full ? 'unfull' : 'full'} label={t.game.fullscreen} aria-pressed={full} disabled={!document.fullscreenEnabled} onClick={toggleFullscreen} />
            <IconButton icon={panelOpen ? 'panelHide' : 'panelShow'} label={panelOpen ? t.game.hidePanel : t.game.showPanel} aria-pressed={panelOpen} onClick={() => set({ panelOpen: !panelOpen })} />
          </nav>
        )}
        {cameraOpen && !ui.focus && <CameraMenu style={{ left: 82, top: 74 }} onClose={() => setCameraOpen(false)} />}
        {open ? (
          <aside className={css.panel} data-inset="right" aria-label={t.game.panel}>
            <Plaque color={far} />
            <div className={css.middle}>{analysis && <AnalysisPanel />}<Moves /><Nav />{notices}</div>
            {!analysis && <Actions ask={setAsk} />}
            <Plaque color={near} />
          </aside>
        ) : <>
          <div className={css.floating} data-pos="top"><Plaque color={far} /></div>
          <div className={css.floating} data-pos="bottom">{!ui.focus && notices}<Plaque color={near} /></div>
        </>}
      </>}
      <StartNote />
    </div>
    {ask === 'resign' && <Confirm danger title={t.game.resignConfirm} lead={t.game.resignConfirmLead} action={t.game.resign} onConfirm={() => getController()?.resign?.()} onClose={() => setAsk(null)} />}
    {ask === 'draw' && <Confirm title={t.game.drawConfirm} lead={t.game.drawConfirmLead} action={t.game.agree} onConfirm={() => getController()?.offerDraw?.()} onClose={() => setAsk(null)} />}
    {ask === 'leave' && <Confirm title={t.game.leaveConfirm} lead={s.mode === 'online' ? t.game.leaveOnlineLead : t.game.leaveSavedLead} action={t.game.leave} onConfirm={leaveGame} onClose={() => setAsk(null)} />}
  </>;
}
