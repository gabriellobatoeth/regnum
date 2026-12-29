/** Prévia estática (VITE_PREVIEW=1): sem servidor, logo sem partidas online. Serve para avaliar visual, IA e análise. */
declare global { const __PREVIEW__: boolean }
export const PREVIEW: boolean = typeof __PREVIEW__ !== 'undefined' && __PREVIEW__;
/** Endereço de um arquivo de `public/`, qualquer que seja a raiz da publicação. */
export const publicUrl = (path: string) => import.meta.env.BASE_URL + path;
/** Repositório público do jogo. A GPL-3.0 exige oferecer o código a quem recebe o cliente. */
export const SOURCE_URL: string = import.meta.env.VITE_SOURCE_URL ?? '';
