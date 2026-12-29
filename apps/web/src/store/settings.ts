import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export type CameraMode = 'player' | 'strategic' | 'top' | 'free' | 'flat';
export type AnimationMode = 'full' | 'reduced' | 'off';

export interface Settings {
  quality: Quality;
  /** `true` até o jogador escolher uma predefinição manualmente. */
  qualityDetected: boolean;
  autoQuality: boolean;
  resolution: number;
  showFps: boolean;
  camera: CameraMode;
  animation: AnimationMode;
  intro: boolean;
  ambientMotion: boolean;
  hints: boolean;
  coords: boolean;
  muted: boolean;
  volumes: { music: number; ambience: number; effects: number; alerts: number };
  musicInGame: boolean;
  nickname: string;
  panelOpen: boolean;
  set: (patch: Partial<Omit<Settings, 'set' | 'setVolume'>>) => void;
  setVolume: (channel: keyof Settings['volumes'], value: number) => void;
}

const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export const useSettings = create<Settings>()(persist((set) => ({
  quality: 'medium', qualityDetected: true, autoQuality: true, resolution: 1, showFps: false,
  camera: 'player', animation: reducedMotion ? 'reduced' : 'full', intro: !reducedMotion, ambientMotion: !reducedMotion,
  hints: true, coords: true, muted: false, volumes: { music: 0.4, ambience: 0.45, effects: 0.8, alerts: 0.6 }, musicInGame: false,
  nickname: '', panelOpen: true,
  set: (patch) => set(patch),
  setVolume: (channel, value) => set((s) => ({ volumes: { ...s.volumes, [channel]: value } })),
}), {
  name: 'regnum.settings', version: 1,
  partialize: ({ set: _s, setVolume: _v, ...rest }) => rest,
}));

export const animationMs = (mode: AnimationMode, distance: number): number =>
  mode === 'off' ? 0 : mode === 'reduced' ? 200 : Math.min(450, 260 + distance * 28);
