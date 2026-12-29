import { create } from 'zustand';
import { PREVIEW } from '@/preview';

export type Screen = 'home' | 'online' | 'join' | 'ai' | 'local' | 'analysis' | 'room' | 'game';
export type Toast = { id: number; text: string };

interface UiState {
  screen: Screen;
  settingsOpen: boolean;
  creditsOpen: boolean;
  focus: boolean;
  /** Falha do WebGL: força o tabuleiro 2D independentemente da câmera escolhida. */
  webglFailed: boolean;
  sceneReady: boolean;
  loadProgress: number;
  introPlaying: boolean;
  cameraResetKey: number;
  toasts: Toast[];
  fps: number;
  set: (p: Partial<Omit<UiState, 'set' | 'toast' | 'go' | 'resetCamera'>>) => void;
  go: (s: Screen, path?: string) => void;
  toast: (text: string) => void;
  resetCamera: () => void;
}

let toastId = 0;
export const useUi = create<UiState>()((set, get) => ({
  screen: 'home', settingsOpen: false, creditsOpen: false, focus: false, webglFailed: false, sceneReady: false, loadProgress: 0,
  introPlaying: false, cameraResetKey: 0, toasts: [], fps: 0,
  set: (p) => set(p),
  go: (screen, path) => {
    const target = path ?? '/';
    if (!PREVIEW && location.pathname !== target) history.pushState(null, '', target);
    set({ screen, settingsOpen: false, ...(screen === 'game' ? {} : { focus: false, introPlaying: false }) });
  },
  toast: (text) => {
    if (get().toasts.some((x) => x.text === text)) return;
    const id = ++toastId;
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })), 4200);
  },
  resetCamera: () => set((s) => ({ cameraResetKey: s.cameraResetKey + 1 })),
}));
