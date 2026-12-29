import { useSettings, type Quality } from '@/store/settings';
import type { TextureLevel } from './assets';

export interface Tier {
  maxDpr: number;
  /** Nível de detalhe base das peças (0 = máximo). */
  lod: 0 | 1 | 2;
  shadow: 0 | 1024 | 2048 | 4096;
  fireShadow: boolean;
  /** Lado do alvo de reflexão do mármore; 0 desliga. */
  reflection: 0 | 512 | 1024;
  post: boolean;
  msaa: 0 | 2 | 4 | 8;
  dof: boolean;
  texture: TextureLevel;
  dust: number;
  shafts: boolean;
  anisotropy: number;
  /** Desenha continuamente; desligado, só quando algo muda. */
  continuous: boolean;
}

export const TIERS: Record<Quality, Tier> = {
  low: { maxDpr: 1, lod: 2, shadow: 1024, fireShadow: false, reflection: 0, post: false, msaa: 0, dof: false, texture: 'lite', dust: 0, shafts: false, anisotropy: 2, continuous: false },
  medium: { maxDpr: 1.5, lod: 1, shadow: 1024, fireShadow: false, reflection: 0, post: false, msaa: 0, dof: false, texture: 'lite', dust: 160, shafts: true, anisotropy: 4, continuous: true },
  high: { maxDpr: 1.75, lod: 1, shadow: 2048, fireShadow: true, reflection: 512, post: true, msaa: 4, dof: true, texture: 'std', dust: 320, shafts: true, anisotropy: 8, continuous: true },
  ultra: { maxDpr: 2, lod: 0, shadow: 4096, fireShadow: true, reflection: 1024, post: true, msaa: 8, dof: true, texture: 'hi', dust: 520, shafts: true, anisotropy: 16, continuous: true },
};
const ORDER: Quality[] = ['low', 'medium', 'high', 'ultra'];
export const lowerTier = (q: Quality): Quality | null => ORDER[ORDER.indexOf(q) - 1] ?? null;

export interface DeviceInfo { webgl2: boolean; gpu: string; suggested: Quality }
let cached: DeviceInfo | null = null;

/** Lê a GPU por WEBGL_debug_renderer_info e estima a predefinição inicial. Nada disso sai do navegador. */
export function detectDevice(): DeviceInfo {
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
  if (!gl) return (cached = { webgl2: false, gpu: '', suggested: 'low' });
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  const mobile = matchMedia('(pointer: coarse)').matches;
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  const cores = navigator.hardwareConcurrency || 4;
  let suggested: Quality;
  if (/swiftshader|llvmpipe|software|basic render/i.test(gpu) || maxTexture < 4096 || memory <= 2) suggested = 'low';
  else if (mobile) suggested = /apple gpu|adreno.*[78]\d\d|mali-g(7[1-9]|[6-9]1\d)|immortalis|xclipse/i.test(gpu) && memory >= 4 ? 'medium' : 'low';
  else if (/rtx|radeon (rx|pro) (6|7|9)\d{3}|apple m\d (pro|max|ultra)|apple m[3-9]|arc a7|arc b/i.test(gpu)) suggested = 'ultra';
  else if (/gtx|radeon (rx|pro)|apple|quadro|arc/i.test(gpu) && cores >= 6) suggested = 'high';
  else suggested = 'medium';
  return (cached = { webgl2: true, gpu: gpu.replace(/^ANGLE \((.*)\)$/, '$1').replace(/ Direct3D.*| \(0x.*?\).*|, OpenGL.*/g, ''), suggested });
}

export function applyDetectedQuality() {
  const s = useSettings.getState();
  if (s.qualityDetected) s.set({ quality: detectDevice().suggested });
}
