import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { DEFAULT_TIME, NICKNAME_MAX, START_FEN, checkFen, parsePgn, sanitizeNickname, type Color, type TimeControl } from '@regnum/shared';
import type { Level } from '@/ai/engine';
import { Piece2D } from '@/board2d/Piece2D';
import { OfflineController } from '@/game/offline';
import { resumeOffline, startAnalysis, startOffline } from '@/game/start';
import { t } from '@/i18n';
import { createRoom, errorText, parseInvite, saveSeat } from '@/net/api';
import { PREVIEW } from '@/preview';
import { useSettings } from '@/store/settings';
import { useUi, type Screen } from '@/store/ui';
import { Button, Field, IconButton, Segments, Toggle, inputClass } from './controls';
import css from './Home.module.css';
import { Icon } from './Icon';
import { Mark } from './Logo';
import { TimePicker } from './TimePicker';

export function Panel({ title, lead, onBack, backLabel = t.common.back, children }: { title: string; lead?: string; onBack?: () => void; backLabel?: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), [title]);
  return (
    <section className={css.panel}>
      <header className={css.head}>
        {onBack && <button type="button" className={css.back} onClick={onBack}><Icon name="back" size={18} />{backLabel}</button>}
        <h1 ref={heading} tabIndex={-1} className={css.title} style={{ outline: 'none' }}>{title}</h1>
        {lead && <p className={css.lead}>{lead}</p>}
      </header>
      {children}
    </section>
  );
}

const home = () => useUi.getState().go('home');
type Side = Color | 'random';
const SIDES: { value: Side; label: string; icon?: ReactNode }[] = [
  { value: 'w', label: t.common.white, icon: <Piece2D type="k" color="w" plain /> },
  { value: 'b', label: t.common.black, icon: <Piece2D type="k" color="b" plain /> },
  { value: 'random', label: t.common.random },
];
const pick = (s: Side): Color => (s === 'random' ? (crypto.getRandomValues(new Uint8Array(1))[0]! & 1 ? 'w' : 'b') : s);

export function NicknameField({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return <Field label={t.setup.nickname}>{(id) => <input id={id} className={inputClass} value={value} maxLength={NICKNAME_MAX} autoFocus={autoFocus} autoComplete="nickname" spellCheck={false} placeholder={t.setup.nicknamePlaceholder} onChange={(e) => onChange(e.target.value)} />}</Field>;
}

function OnlineSetup() {
  const saved = useSettings((s) => s.nickname);
  const [nickname, setNickname] = useState(saved), [side, setSide] = useState<Side>('random'), [time, setTime] = useState<TimeControl>(DEFAULT_TIME);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const name = sanitizeNickname(nickname);
    setBusy(true); setError('');
    try {
      const seat = await createRoom(name || 'Anfitrião', side, time);
      if (name) useSettings.getState().set({ nickname: name });
      saveSeat(seat);
      useUi.getState().go('room', `/sala/${seat.roomId}`);
    } catch (err) { setError(errorText(err)); setBusy(false); }
  };
  return (
    <Panel title={t.setup.onlineTitle} lead={t.setup.onlineLead} onBack={home}>
      <form onSubmit={submit} className={css.panel}>
        <NicknameField value={nickname} onChange={setNickname} />
        <Segments label={t.setup.color} value={side} options={SIDES} onChange={setSide} />
        <TimePicker value={time} onChange={setTime} />
        {error && <p className={css.error} role="alert">{error}</p>}
        <Button kind="primary" type="submit" wide disabled={busy}>{busy ? t.setup.creating : t.setup.createInvite}</Button>
      </form>
    </Panel>
  );
}

function JoinSetup() {
  const [text, setText] = useState(''), [error, setError] = useState('');
  return (
    <Panel title={t.setup.joinTitle} lead={t.setup.joinLead} onBack={home}>
      <form className={css.panel} onSubmit={(e) => { e.preventDefault(); const id = parseInvite(text); if (id) useUi.getState().go('room', `/sala/${id}`); else setError(t.setup.badInvite); }}>
        <Field label={t.setup.invite}>{(id) => <input id={id} className={inputClass} value={text} autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder={`${location.host}/sala/…`} onChange={(e) => { setText(e.target.value); setError(''); }} />}</Field>
        {error && <p className={css.error} role="alert">{error}</p>}
        <Button kind="primary" type="submit" wide disabled={!text.trim()}>{t.setup.joinCta}</Button>
      </form>
    </Panel>
  );
}

const LEVEL_KEYS: Level[] = ['beginner', 'intermediate', 'advanced', 'expert', 'master'];
function AiSetup() {
  const nickname = useSettings((s) => s.nickname);
  const [level, setLevel] = useState<Level>('intermediate'), [side, setSide] = useState<Side>('w'), [time, setTime] = useState<TimeControl>(DEFAULT_TIME);
  const start = () => {
    const human = pick(side), me = nickname || t.common.you, engine = `Stockfish, ${t.levels[level].toLowerCase()}`;
    startOffline({ mode: 'ai', level, human, autoFlip: false, timeControl: time, names: human === 'w' ? { w: me, b: engine } : { w: engine, b: me } });
  };
  return (
    <Panel title={t.setup.aiTitle} lead={t.setup.aiLead} onBack={home}>
      <div role="radiogroup" aria-label={t.setup.level} className={css.levels}>
        {LEVEL_KEYS.map((l) => <button key={l} type="button" role="radio" aria-checked={level === l} className={css.level} onClick={() => setLevel(l)}>{t.levels[l]}<small>{t.levels[`${l}Hint`]}</small></button>)}
      </div>
      <Segments label={t.setup.color} value={side} options={SIDES} onChange={setSide} />
      <TimePicker value={time} onChange={setTime} />
      <Button kind="primary" wide onClick={start}>{t.setup.start}</Button>
    </Panel>
  );
}

function LocalSetup() {
  const [white, setWhite] = useState(''), [black, setBlack] = useState(''), [flip, setFlip] = useState(false), [time, setTime] = useState<TimeControl>(DEFAULT_TIME);
  const name = (label: string, value: string, set: (v: string) => void, placeholder: string) => (
    <Field label={label}>{(id) => <input id={id} className={inputClass} value={value} maxLength={NICKNAME_MAX} placeholder={placeholder} autoComplete="off" spellCheck={false} onChange={(e) => set(e.target.value)} />}</Field>
  );
  return (
    <Panel title={t.setup.localTitle} lead={t.setup.localLead} onBack={home}>
      <div className={css.pair}>{name(t.setup.whiteName, white, setWhite, t.common.white)}{name(t.setup.blackName, black, setBlack, t.common.black)}</div>
      <TimePicker value={time} onChange={setTime} />
      <Toggle label={t.setup.autoFlip} value={flip} onChange={setFlip} />
      <Button kind="primary" wide onClick={() => startOffline({ mode: 'local', autoFlip: flip, timeControl: time, names: { w: sanitizeNickname(white) || t.common.white, b: sanitizeNickname(black) || t.common.black } })}>{t.setup.start}</Button>
    </Panel>
  );
}

/** Aceita FEN ou PGN no mesmo campo e abre a análise. Devolve a mensagem de erro, se houver. */
export function openAnalysisFrom(text: string): string | null {
  const src = text.trim();
  if (!src) { startAnalysis(START_FEN); return null; }
  const fen = checkFen(src);
  if (fen.ok) { startAnalysis(fen.fen); return null; }
  const pgn = parsePgn(src);
  if (pgn && (pgn.moves.length || src.includes('['))) {
    startAnalysis(pgn.initialFen, pgn.moves, { w: pgn.white || t.common.white, b: pgn.black || t.common.black });
    return null;
  }
  return /^[^\s]+\/[^\s]+ /.test(src) && !fen.ok ? fen.error : t.setup.badFen;
}
function AnalysisSetup() {
  const [text, setText] = useState(''), [error, setError] = useState('');
  return (
    <Panel title={t.setup.analysisTitle} lead={t.setup.analysisLead} onBack={home}>
      <Field label={t.setup.fen}>{(id) => <textarea id={id} className={inputClass} value={text} spellCheck={false} placeholder={START_FEN} onChange={(e) => { setText(e.target.value); setError(''); }} />}</Field>
      {error && <p className={css.error} role="alert">{error}</p>}
      <Button kind="primary" wide onClick={() => setError(openAnalysisFrom(text) ?? '')}>{t.setup.analysisCta}</Button>
    </Panel>
  );
}

function Menu() {
  const { go, set } = useUi();
  const muted = useSettings((s) => s.muted), resume = useRef(OfflineController.saved() !== null).current;
  const link = (label: string, onClick: () => void) => <button key={label} type="button" className={css.link} onClick={onClick}>{label}</button>;
  return <>
    <header className={css.brand}>
      <Mark />
      <h1 className={css.wordmark}>{t.brand.name}</h1>
      <p className={css.tagline} lang="en">{t.brand.tagline}</p>
    </header>
    <nav className={css.menu} aria-label={t.common.menu}>
      <Button kind="primary" wide onClick={() => go('online')}>{t.home.create}</Button>
      <div className={css.links}>
        {resume && link(t.home.resume, resumeOffline)}
        {([['join', t.home.join], ['ai', t.home.ai], ['local', t.home.local], ['analysis', t.home.analysis]] as [Screen, string][]).map(([s, l]) => link(l, () => go(s)))}
        {link(t.home.settings, () => set({ settingsOpen: true }))}
      </div>
    </nav>
    <footer className={css.foot}>
      <IconButton icon={muted ? 'mute' : 'sound'} label={muted ? t.game.muted : t.home.sound} aria-pressed={!muted} onClick={() => useSettings.getState().set({ muted: !muted })} />
      <Button kind="quiet" onClick={() => set({ creditsOpen: true })}>{t.home.credits}</Button>
    </footer>
  </>;
}

const NoServer = () => <Panel title={t.preview.title} lead={t.preview.lead} onBack={home}><Button kind="primary" wide onClick={() => useUi.getState().go('ai')}>{t.home.ai}</Button></Panel>;

const PANELS: Partial<Record<Screen, () => ReactNode>> = { home: Menu, online: PREVIEW ? NoServer : OnlineSetup, join: PREVIEW ? NoServer : JoinSetup, ai: AiSetup, local: LocalSetup, analysis: AnalysisSetup };
export function HomeShell({ children, panel }: { children: ReactNode; panel: boolean }) {
  return <main className={css.home} data-panel={panel}><div className={css.column}>{children}</div></main>;
}
export function Home() {
  const screen = useUi((s) => s.screen), View = PANELS[screen] ?? Menu;
  return <HomeShell panel={screen !== 'home'}><View key={screen} /></HomeShell>;
}
