import type { Color } from '@regnum/shared';
import type { PieceState } from '@/game/timeline';

/** Coordenadas do tabuleiro: 1 = lado da casa, topo do mármore em y=0, primeira fila em +z. */
export const TABLE_Y = -0.578;
export const squareToXZ = (sq: string): [number, number] => [sq.charCodeAt(0) - 97 - 3.5, 3.5 - (Number(sq[1]) - 1)];
export function xzToSquare(x: number, z: number): string | null {
  const f = Math.floor(x + 4), r = Math.floor(4 - z);
  return f < 0 || f > 7 || r < 0 || r > 7 ? null : 'abcdefgh'[f]! + (r + 1);
}
/** Peças capturadas alinham-se sobre a mesa, do lado de quem as tomou. */
export function trayPosition(color: Color, index: number): [number, number, number] {
  const col = Math.floor(index / 8), row = index % 8, side = color === 'b' ? 1 : -1;
  return [side * (5.5 + col * 0.8), TABLE_Y, side * (3.1 - row * 0.8)];
}
export const placeOf = (p: PieceState): [number, number, number] => {
  if (!p.square) return trayPosition(p.color, p.tray ?? 0);
  const [x, z] = squareToXZ(p.square);
  return [x, 0, z];
};
/** Perfil de toque de uma peça: raio por fatia de altura, medido na própria geometria. */
export interface Profile { slab: number; radii: number[] }
export function profileOf(position: ArrayLike<number>, slabs = 14): Profile {
  let top = 0;
  for (let i = 1; i < position.length; i += 3) top = Math.max(top, position[i]!);
  const slab = top / slabs, radii = new Array<number>(slabs).fill(0);
  for (let i = 0; i < position.length; i += 3) {
    const k = Math.min(slabs - 1, Math.max(0, Math.floor(position[i + 1]! / slab)));
    radii[k] = Math.max(radii[k]!, Math.hypot(position[i]!, position[i + 2]!));
  }
  return { slab, radii };
}
/** Distância até a pilha de cilindros do perfil, com o eixo em (x, z); `Infinity` se o raio não a toca. */
export function hitProfile(o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, x: number, z: number, { slab, radii }: Profile): number {
  const cx = o.x - x, cz = o.z - z, A = d.x * d.x + d.z * d.z, B = cx * d.x + cz * d.z;
  let t = Infinity;
  for (let i = 0; i < radii.length; i++) {
    const r = radii[i]! + 0.02, C = cx * cx + cz * cz - r * r, disc = B * B - A * C, top = (i + 1) * slab;
    if (A > 1e-9 && disc >= 0) { const q = (-B - Math.sqrt(disc)) / A, y = o.y + d.y * q; if (q > 0 && y >= i * slab && y <= top) t = Math.min(t, q); }
    if (d.y < -1e-6) { const q = (top - o.y) / d.y, px = cx + d.x * q, pz = cz + d.z * q; if (q > 0 && px * px + pz * pz <= r * r) t = Math.min(t, q); }
  }
  return t;
}
