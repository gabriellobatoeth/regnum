import { create } from 'zustand';

/** Estado efêmero do ponteiro e do teclado sobre o tabuleiro 3D. */
export const useFx = create<{ hover: string | null; dragging: string | null; cursor: string | null }>()(() => ({ hover: null, dragging: null, cursor: null }));
export const setFx = (p: Partial<ReturnType<typeof useFx.getState>>) => {
  const s = useFx.getState();
  if (Object.entries(p).some(([k, v]) => s[k as keyof typeof s] !== v)) useFx.setState(p);
};
