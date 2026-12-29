import { Suspense, lazy, useEffect, useState } from 'react';
import { useGameAudio } from '@/audio/hooks';
import { playIntro } from '@/game/start';
import { endSession, useGame } from '@/game/store';
import { t } from '@/i18n';
import { parseInvite } from '@/net/api';
import { useSettings } from '@/store/settings';
import { useUi } from '@/store/ui';
import { applyDetectedQuality, detectDevice } from '@/three/quality';
import { Home } from '@/ui/Home';
import { Hud } from '@/ui/Hud';
import { Credits, GameOver, Loading, Promotion, Settings, Toasts } from '@/ui/Overlays';
import css from '@/ui/Overlays.module.css';
import { Room } from '@/ui/Room';

const Scene = lazy(() => import('@/three/Scene'));
const roomFromPath = () => (location.pathname.startsWith('/sala/') ? parseInvite(location.pathname) ?? 'invalida' : null);

/** Na partida online, a tela segue a fase informada pelo servidor. */
function followRoomPhase() {
  return useGame.subscribe((s, p) => {
    if (s.mode !== 'online' || !s.roomId) return;
    const { screen, go } = useUi.getState(), path = `/sala/${s.roomId}`;
    const inGame = s.phase === 'playing' || s.phase === 'finished';
    if (inGame && screen !== 'game') { go('game', path); if (s.startsAt && s.startsAt > Date.now() + s.clockOffset + 1500) playIntro(); }
    else if (inGame && s.session !== p.session && s.startsAt && s.startsAt > Date.now() + s.clockOffset + 1500 && p.phase === 'finished') playIntro();
  });
}

export function App() {
  const { screen, webglFailed, sceneReady, fps } = useUi(), showFps = useSettings((s) => s.showFps);
  const [roomId, setRoomId] = useState(roomFromPath);
  useGameAudio();

  useEffect(() => {
    if (!detectDevice().webgl2) { useUi.getState().set({ webglFailed: true }); useUi.getState().toast(t.errors.webgl); } else applyDetectedQuality();
    const sync = () => setRoomId(roomFromPath());
    const back = () => { const id = roomFromPath(); endSession(); useUi.setState({ screen: id ? 'room' : 'home', focus: false, introPlaying: false }); setRoomId(id); };
    if (roomFromPath()) useUi.setState({ screen: 'room' });
    addEventListener('popstate', back);
    const off = [followRoomPhase(), useUi.subscribe((s, p) => { if (s.screen !== p.screen) sync(); })];
    return () => { removeEventListener('popstate', back); off.forEach((f) => f()); };
  }, []);

  return <>
    {!webglFailed && <Suspense fallback={null}><Scene /></Suspense>}
    <div className={css.veil} style={{ opacity: sceneReady ? 0 : 1 }} />
    {screen === 'game' ? <Hud /> : screen === 'room' && roomId ? <Room key={roomId} roomId={roomId} /> : <Home />}
    <Promotion />
    <GameOver />
    <Settings />
    <Credits />
    <Loading />
    <Toasts />
    {showFps && sceneReady && <output className={css.fps}>{fps} FPS</output>}
  </>;
}
