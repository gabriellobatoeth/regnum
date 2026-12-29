import { useEffect, useState, type FormEvent } from 'react';
import { opposite, sanitizeNickname, type Color, type RoomSummary } from '@regnum/shared';
import { Piece2D } from '@/board2d/Piece2D';
import { endSession, getController, setController, useGame } from '@/game/store';
import { leaveGame } from '@/game/start';
import { t } from '@/i18n';
import { ApiError, dropSeat, errorText, getRoom, inviteUrl, joinRoom, saveSeat, seatToken } from '@/net/api';
import { OnlineController } from '@/net/online';
import { useSettings } from '@/store/settings';
import { Button, Rule } from './controls';
import { HomeShell, NicknameField, Panel } from './Home';
import css from './Home.module.css';
import { describeTime } from './TimePicker';

type Status = { kind: 'loading' } | { kind: 'guest'; room: RoomSummary } | { kind: 'seated' } | { kind: 'error'; title: string; lead: string };
const FATAL: Record<string, Status> = {
  full: { kind: 'error', title: t.room.full, lead: t.room.fullLead },
  'not-found': { kind: 'error', title: t.room.notFound, lead: t.room.notFoundLead },
  unauthorized: { kind: 'error', title: t.room.full, lead: t.room.fullLead },
  expired: { kind: 'error', title: t.room.expired, lead: t.room.notFoundLead },
};

function Seat({ color, name, state, on }: { color: Color; name: string; state: string; on: boolean }) {
  return (
    <div className={css.seat}>
      <Piece2D type="k" color={color} plain />
      <div><strong>{name}</strong><small>{color === 'w' ? t.common.white : t.common.black}</small></div>
      <span className={css.state} data-on={on}>{!on && <i className={css.pulse} aria-hidden />}{state}</span>
    </div>
  );
}

function Seated({ roomId }: { roomId: string }) {
  const s = useGame();
  const [copied, setCopied] = useState(false);
  const url = inviteUrl(roomId);
  const you = s.control === 'b' ? 'b' : 'w', other = opposite(you);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); } catch {
      // Sem permissão de área de transferência: seleciona e copia pelo caminho clássico.
      const input = document.querySelector<HTMLInputElement>('[data-invite]'); input?.select(); document.execCommand('copy');
    }
    setCopied(true); setTimeout(() => setCopied(false), 2200);
  };
  if (s.mode !== 'online') return <Panel title={t.room.connecting}><i className={css.pulse} /></Panel>;

  const waiting = s.phase === 'waiting', me = s.players[you], rival = s.players[other];
  return (
    <Panel title={waiting ? t.room.inviteTitle : t.room.lobbyTitle} lead={waiting ? t.room.inviteLead : t.room.lobbyLead}>
      {waiting && <>
        <div className={css.sample}>
          <input readOnly data-invite value={url} aria-label={t.setup.invite} onFocus={(e) => e.target.select()} />
          <Button icon={copied ? 'check' : 'copy'} onClick={copy}>{copied ? t.common.copied : t.room.copyInvite}</Button>
        </div>
        {'share' in navigator && <Button wide icon="share" onClick={() => void navigator.share({ title: t.brand.name, text: t.room.shareText, url }).catch(() => {})}>{t.room.share}</Button>}
      </>}
      <div className={css.seats} aria-live="polite">
        <Seat color={you} name={me.name || t.common.you} state={waiting ? t.common.you : me.ready ? t.room.isReady : t.room.isWaiting} on={waiting || me.ready} />
        {waiting ? <Seat color={other} name={t.room.emptySeat} state={t.room.waiting} on={false} />
          : <Seat color={other} name={rival.name} state={!rival.connected ? t.game.disconnected : rival.ready ? t.room.isReady : t.room.isWaiting} on={rival.ready && rival.connected} />}
      </div>
      <p className={css.meta}><span>{t.setup.time}</span><b>{describeTime(s.timeControl)}</b></p>
      {!waiting && <Button kind={me.ready ? undefined : 'primary'} wide onClick={() => (getController() as OnlineController).setReady(!me.ready)}>{me.ready ? t.room.notReady : t.room.ready}</Button>}
      <Button kind="quiet" onClick={leaveGame}>{t.room.cancel}</Button>
    </Panel>
  );
}

function Guest({ room, onSeated, onFail }: { room: RoomSummary; onSeated: () => void; onFail: (code: string) => void }) {
  const [nickname, setNickname] = useState(useSettings.getState().nickname), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const name = sanitizeNickname(nickname);
    if (!name) return setError(t.room.enterName);
    setBusy(true); setError('');
    try { saveSeat(await joinRoom(room.roomId, name)); useSettings.getState().set({ nickname: name }); onSeated(); }
    catch (err) { const code = err instanceof ApiError ? err.code : ''; if (code in FATAL) onFail(code); else { setError(errorText(err)); setBusy(false); } }
  };
  return (
    <Panel title={room.host} lead={t.room.invitedBy}>
      <Rule />
      <p className={css.meta}><span>{t.room.youArePlaying}</span><b>{room.guestColor === 'w' ? t.common.white : t.common.black}</b></p>
      <p className={css.meta}><span>{t.setup.time}</span><b>{describeTime(room.timeControl)}</b></p>
      <form className={css.panel} onSubmit={submit}>
        <NicknameField value={nickname} onChange={setNickname} autoFocus />
        {error && <p className={css.error} role="alert">{error}</p>}
        <Button kind="primary" type="submit" wide disabled={busy}>{t.room.sit}</Button>
      </form>
    </Panel>
  );
}

/** Rota /sala/:id — decide entre convite, espera, confirmação ou reconexão. */
export function Room({ roomId }: { roomId: string }) {
  const [status, setStatus] = useState<Status>({ kind: 'loading' });

  const connect = (token: string) => {
    const current = getController();
    if (!(current instanceof OnlineController && current.roomId === roomId)) {
      endSession();
      setController(new OnlineController(roomId, token, (reason) => { endSession(); setStatus(FATAL[reason]!); }));
    }
    setStatus({ kind: 'seated' });
  };
  useEffect(() => {
    let alive = true;
    const token = seatToken(roomId);
    if (token) connect(token);
    else getRoom(roomId).then(
      (room) => alive && setStatus(room.status === 'open' ? { kind: 'guest', room } : FATAL.full!),
      (e: unknown) => alive && setStatus(e instanceof ApiError && e.code in FATAL ? FATAL[e.code]! : { kind: 'error', title: t.common.loading, lead: errorText(e) }),
    );
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  return (
    <HomeShell panel>
      {status.kind === 'loading' && <Panel title={t.room.connecting}><i className={css.pulse} /></Panel>}
      {status.kind === 'error' && <Panel title={status.title} lead={status.lead}><Button wide onClick={() => { dropSeat(roomId); leaveGame(); }}>{t.end.menu}</Button></Panel>}
      {status.kind === 'guest' && <Guest room={status.room} onSeated={() => connect(seatToken(roomId)!)} onFail={(c) => setStatus(FATAL[c]!)} />}
      {status.kind === 'seated' && <Seated roomId={roomId} />}
    </HomeShell>
  );
}
