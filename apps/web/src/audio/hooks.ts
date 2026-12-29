import { useEffect } from 'react';
import { remaining } from '@regnum/shared';
import { gameNow, useGame } from '@/game/store';
import { useSettings } from '@/store/settings';
import { useUi } from '@/store/ui';
import { audio } from './engine';

/** Traduz mudanças de estado da partida em som. */
export function useGameAudio() {
  useEffect(() => useGame.subscribe((s, p) => {
    if (!s.mode) return;
    if (s.session !== p.session) { if (s.mode !== 'analysis' && (s.mode !== 'online' || s.phase === 'playing')) audio.play('start'); return; }
    if (s.phase === 'lobby' && p.phase === 'waiting') audio.play('notify');
    // Avançou exatamente um lance (ao vivo ou revendo): som de contato da peça.
    if (s.cursor === p.cursor + 1) {
      const m = s.moves[s.cursor - 1];
      if (m) {
        const delay = useSettings.getState().animation === 'off' ? 0 : 230;
        setTimeout(() => {
          audio.play(m.captured ? 'capture' : 'move');
          if (m.castle) setTimeout(() => audio.play('move', 0.7), 120);
          if (m.promotion) audio.play('promote');
          else if (m.check && !s.outcome) audio.play('check');
        }, delay);
      }
    }
    if (s.outcome && !p.outcome) setTimeout(() => audio.play('end'), 500);
    if (s.drawOffer && s.drawOffer !== p.drawOffer && s.drawOffer !== s.control) audio.play('notify');
    if (s.rematchOffer && s.rematchOffer !== p.rematchOffer && s.rematchOffer !== s.control) audio.play('notify');
  }), []);

  // Aviso de tempo reduzido: uma vez a cada limiar, só para quem está jogando.
  useEffect(() => {
    const warned = new Set<string>();
    const id = setInterval(() => {
      const s = useGame.getState();
      const c = s.clock;
      if (!c?.running || s.outcome || s.control === null) return;
      if (s.control !== 'both' && s.control !== c.running) return;
      const left = remaining(c, c.running, gameNow());
      const limits = s.timeControl.initial >= 600 ? [60_000, 20_000, 10_000] : [20_000, 10_000, 5_000];
      for (const l of limits) {
        const key = `${s.session}:${c.running}:${l}`;
        if (left <= l && left > l - 1500 && !warned.has(key)) { warned.add(key); audio.play('lowtime'); }
      }
    }, 250);
    return () => clearInterval(id);
  }, []);

  const ambience = useSettings((s) => s.volumes.ambience > 0);
  const music = useSettings((s) => s.volumes.music > 0);
  const musicInGame = useSettings((s) => s.musicInGame);
  const inGame = useUi((s) => s.screen === 'game' || s.screen === 'room');
  useEffect(() => { audio.setLoop('fire', ambience); audio.setLoop('wind', ambience); }, [ambience]);
  useEffect(() => { audio.setLoop('music', music && (!inGame || musicInGame)); }, [music, musicInGame, inGame]);
}
