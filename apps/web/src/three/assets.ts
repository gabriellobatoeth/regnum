import {
  CanvasTexture, EquirectangularReflectionMapping, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace, TextureLoader,
  type BufferGeometry, type DataTexture, type Group, type Mesh, type Texture, type WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { Float32BufferAttribute } from 'three';
import type { PieceType } from '@regnum/shared';
import boardUrl from '@/assets/models/board.glb?url';
import { PREVIEW, publicUrl } from '@/preview';
import piecesUrl from '@/assets/models/pieces.glb?url';
import roomUrl from '@/assets/models/room.glb?url';
import envUrl from '@/assets/env/hall.hdr?url';

const textureUrls = import.meta.glob<string>('../assets/textures/*.ktx2', { eager: true, query: '?url', import: 'default' });
const lightmapUrls = import.meta.glob<string>('../assets/env/lm_*.webp', { eager: true, query: '?url', import: 'default' });

export const SURFACES = ['marble_ivory', 'marble_nero', 'walnut', 'oak_floor', 'stone_wall', 'stone_carved', 'velvet', 'leather', 'brass'] as const;
export type Surface = (typeof SURFACES)[number];
export interface SurfaceMaps { color: Texture; normal: Texture; orm: Texture }
export type TextureLevel = 'lite' | 'std' | 'hi';
const SIZE: Record<Surface, Record<TextureLevel, 512 | 1024 | 2048>> = {
  marble_ivory: { lite: 1024, std: 1024, hi: 1024 }, marble_nero: { lite: 1024, std: 1024, hi: 1024 },
  walnut: { lite: 512, std: 1024, hi: 2048 }, oak_floor: { lite: 512, std: 1024, hi: 2048 }, stone_wall: { lite: 512, std: 1024, hi: 2048 }, stone_carved: { lite: 512, std: 1024, hi: 1024 },
  velvet: { lite: 512, std: 512, hi: 512 }, leather: { lite: 512, std: 512, hi: 512 }, brass: { lite: 512, std: 512, hi: 512 },
};

export type PieceLods = [BufferGeometry, BufferGeometry, BufferGeometry];
export interface HallAssets {
  room: Group;
  board: Group;
  pieces: Record<PieceType, PieceLods>;
  maps: Record<Surface, SurfaceMaps>;
  lightmaps: { day: Texture; fire: Texture };
  env: DataTexture;
}

const NAMES: Record<string, PieceType> = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' };

// `__PREVIEW__` direto, e não `PREVIEW`: só assim o compilador descarta os módulos embutidos na versão de produção.
const inline = async (url: string, source: string) => { if (typeof __PREVIEW__ !== 'undefined' && __PREVIEW__) await (await import('./inlineAssets')).preload(url, `../assets/${source}`); };

let ktx2: KTX2Loader | null = null;
function ktx(renderer: WebGLRenderer) {
  ktx2 ??= new KTX2Loader().setTranscoderPath(publicUrl('vendor/basis/')).setWorkerLimit(Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 4) - 1)));
  return ktx2.detectSupport(renderer);
}

async function surface(renderer: WebGLRenderer, name: Surface, level: TextureLevel, anisotropy: number, done: () => void): Promise<SurfaceMaps> {
  const loader = ktx(renderer), size = PREVIEW ? Math.min(1024, SIZE[name][level]) : SIZE[name][level];
  const load = async (kind: 'color' | 'normal' | 'orm') => {
    const file = `${name}_${kind}_${size}.ktx2`, url = textureUrls[`../assets/textures/${file}`]!;
    await inline(url, `textures/${file}`);
    const t = await loader.loadAsync(url);
    t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = anisotropy; t.colorSpace = kind === 'color' ? SRGBColorSpace : NoColorSpace;
    renderer.initTexture(t);
    done();
    return t;
  };
  const [color, normal, orm] = await Promise.all([load('color'), load('normal'), load('orm')]);
  return { color, normal, orm };
}

async function lightmap(name: string): Promise<Texture> {
  const t = await new TextureLoader().loadAsync(lightmapUrls[`../assets/env/${name}.webp`]!);
  t.flipY = false; t.channel = 1; t.colorSpace = SRGBColorSpace; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter;
  return t;
}

/**
 * Fuste encurtado [início, fim, redução]: aproxima as peças altas da proporção de torneio (rei ≈ 1,65 casa)
 * sem achatar coroas nem bases, para que não escondam os peões à frente.
 */
const SHORTEN: Partial<Record<PieceType, [number, number, number]>> = { k: [0.3, 1.22, 0.29], q: [0.3, 1.12, 0.22], b: [0.28, 0.85, 0.09] };

/** Converte atributos quantizados em geometria própria, com oclusão, metal e curvatura em `aData`. */
function pieceGeometry(mesh: Mesh, type: PieceType): BufferGeometry {
  mesh.updateWorldMatrix(true, false);
  const g = mesh.geometry, p = g.getAttribute('position'), v = mesh.position.clone(), out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld).toArray(out, i * 3);
  const cut = SHORTEN[type];
  if (cut) {
    const [a, b, less] = cut, q = g.getAttribute('normal'), normals = new Float32Array(q.count * 3);
    for (let i = 0; i < p.count; i++) {
      const t = Math.min(1, Math.max(0, (out[i * 3 + 1]! - a) / (b - a)));
      out[i * 3 + 1]! -= less * t * t * (3 - 2 * t);
      v.fromBufferAttribute(q, i); v.y /= 1 - (less * 6 * t * (1 - t)) / (b - a); v.normalize().toArray(normals, i * 3);
    }
    g.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  }
  g.setAttribute('position', new Float32BufferAttribute(out, 3));
  g.setAttribute('aData', g.getAttribute('color'));
  g.deleteAttribute('color');
  g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
}

/** Carrega o salão em paralelo. `onProgress` recebe de 0 a 1. */
export async function loadHall(renderer: WebGLRenderer, level: TextureLevel, anisotropy: number, onProgress: (p: number) => void): Promise<HallAssets> {
  const total = SURFACES.length * 3 + 3 * 3 + 2 + 1;
  let n = 0;
  const tick = (w = 1) => onProgress(Math.min(1, (n += w) / total));
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const glb = async (url: string, name: string) => { await inline(url, `models/${name}.glb`); const g = await gltf.loadAsync(url); tick(3); return g.scene; };
  const map = async (name: string) => { const t = await lightmap(name); tick(); return t; };
  const [room, board, pieceScene, day, fire, env, ...sets] = await Promise.all([
    glb(roomUrl, 'room'), glb(boardUrl, 'board'), glb(piecesUrl, 'pieces'), map(`lm_day_${level === 'lite' ? '1k' : '2k'}`), map(`lm_fire_${level === 'lite' ? '1k' : '2k'}`),
    inline(envUrl, 'env/hall.hdr').then(() => new HDRLoader().loadAsync(envUrl)).then((t) => { t.mapping = EquirectangularReflectionMapping; tick(); return t; }),
    ...SURFACES.map((s) => surface(renderer, s, level, anisotropy, tick)),
  ]);
  const pieces = {} as Record<PieceType, PieceLods>;
  pieceScene.updateMatrixWorld(true);
  pieceScene.traverse((o) => {
    const m = /^(\w+)_L(\d)$/.exec(o.name);
    if (m && (o as Mesh).isMesh) ((pieces[NAMES[m[1]!]!] ??= [] as unknown as PieceLods))[Number(m[2])] = pieceGeometry(o as Mesh, NAMES[m[1]!]!);
  });
  const maps = Object.fromEntries(SURFACES.map((s, i) => [s, sets[i]!])) as Record<Surface, SurfaceMaps>;
  return { room, board, pieces, maps, lightmaps: { day, fire }, env };
}

/** Troca, sem interromper a cena, as superfícies que têm versão maior no nível pedido. */
export async function upgradeSurfaces(renderer: WebGLRenderer, assets: HallAssets, from: TextureLevel, to: TextureLevel, anisotropy: number, swap: (from: Texture, to: Texture) => void) {
  for (const name of SURFACES) {
    if (SIZE[name][to] <= SIZE[name][from]) continue;
    const next = await surface(renderer, name, to, anisotropy, () => {});
    for (const k of ['color', 'normal', 'orm'] as const) { const old = assets.maps[name][k]; swap(old, next[k]); old.dispose(); }
    assets.maps[name] = next;
  }
}

let blob: CanvasTexture | null = null;
/** Mancha radial usada como oclusão de contato sob cada peça. */
export function contactTexture(): CanvasTexture {
  if (blob) return blob;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!, r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [o, a] of [[0, 1], [0.5, 0.94], [0.62, 0.6], [0.76, 0.24], [0.9, 0.06], [1, 0]] as const) r.addColorStop(o, `rgba(255,255,255,${a})`);
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return (blob = new CanvasTexture(c));
}
