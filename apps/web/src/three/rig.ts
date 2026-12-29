import type { PerspectiveCamera } from 'three';
import type { CameraMode } from '@/store/settings';

const RAD = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const INTRO_SECONDS = 3.6;

/** Faixas da tela ocupadas pela interface (px). O tabuleiro é enquadrado no que sobra. */
export const insets = { top: 0, right: 0, bottom: 0, left: 0 };

interface Pose { az: number; pol: number; dist: number; tx: number; ty: number; tz: number; ox: number; oy: number }
interface ModeSpec { pol: number; polPortrait: number; min: number; max: number; tops: boolean; rotate: boolean }
const MODES: Record<Exclude<CameraMode, 'flat'>, ModeSpec> = {
  player: { pol: 41, polPortrait: 30, min: 24, max: 66, tops: true, rotate: true },
  strategic: { pol: 27, polPortrait: 19, min: 10, max: 50, tops: true, rotate: true },
  top: { pol: 0.6, polPortrait: 0.6, min: 0.6, max: 0.6, tops: false, rotate: false },
  free: { pol: 64, polPortrait: 52, min: 5, max: 84, tops: true, rotate: true },
};

/** Distância mínima e deslocamento óptico que enquadram o tabuleiro na área livre. */
export function fitBoard(polDeg: number, fovDeg: number, w: number, h: number, area: { cx: number; cy: number; w: number; h: number }, tops: boolean, portrait: boolean) {
  const pol = polDeg * RAD, s = Math.sin(pol), c = Math.cos(pol), tan = Math.tan((fovDeg * RAD) / 2), aspect = w / h;
  const hx = portrait ? 4.42 : 5.25, hz = portrait ? 4.7 : 5.05;
  const pts: [number, number, number][] = [[-hx, 0, -hz], [hx, 0, -hz], [-hx, 0, hz], [hx, 0, hz]];
  if (tops) pts.push([-3.9, 1.1, -3.5], [3.9, 1.1, -3.5], [0.5, 1.7, -3.5]);
  const bounds = (d: number) => {
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
    for (const [px, py, pz] of pts) {
      const depth = d - (py * c + pz * s);
      const x = px / (depth * tan * aspect), y = (py * s - pz * c) / (depth * tan);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    return { x0, x1, y0, y1 };
  };
  let lo = 7, hi = 120;
  for (let i = 0; i < 28; i++) {
    const d = (lo + hi) / 2, b = bounds(d);
    if ((b.x1 - b.x0) / 2 <= area.w / w && (b.y1 - b.y0) / 2 <= area.h / h) hi = d; else lo = d;
  }
  const b = bounds(hi);
  return { dist: hi, ox: (area.cx / w) * 2 - 1 - (b.x0 + b.x1) / 2, oy: 1 - (area.cy / h) * 2 - (b.y0 + b.y1) / 2 };
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Câmera orbital própria: um único dono dos gestos, sem disputa com o movimento das peças. */
export class Rig {
  mode: Exclude<CameraMode, 'flat'> = 'player';
  scene: 'home' | 'game' = 'home';
  private user = { az: 0, pol: 0, zoom: 1 };
  private pose: Pose | null = null;
  private introT = 1;
  private introFrom: Pose | null = null;
  private time = 0;
  moving = true;

  reset() { this.user = { az: 0, pol: 0, zoom: 1 }; this.moving = true; }
  get canRotate() { return this.scene === 'game' && MODES[this.mode].rotate; }
  rotate(dx: number, dy: number) {
    if (!this.canRotate) return;
    const m = MODES[this.mode], limit = this.mode === 'free' ? Infinity : 62 * RAD;
    this.user.az = clamp(this.user.az - dx, -limit, limit);
    const base = this.basePol();
    this.user.pol = clamp(this.user.pol - dy / RAD, m.min - base, m.max - base);
    this.moving = true;
  }
  zoom(factor: number) {
    if (this.scene !== 'game') return;
    this.user.zoom = clamp(this.user.zoom * factor, 0.42, this.mode === 'free' ? 2.6 : 1.5);
    this.moving = true;
  }
  startIntro() {
    this.introT = 0;
    this.introFrom = { az: 0.62, pol: 74, dist: 74, tx: 0, ty: 3, tz: -6, ox: 0, oy: 0 };
    this.moving = true;
  }
  skipIntro() { this.introT = 1; this.moving = true; }
  get introRunning() { return this.introT < 1; }

  private portrait = false;
  private basePol() { const m = MODES[this.mode]; return this.portrait ? m.polPortrait : m.pol; }

  private goal(w: number, h: number, drift: number): Pose & { fov: number } {
    this.portrait = w / h < 0.85;
    if (this.scene === 'home') {
      const az = 0.46 + Math.sin(this.time * 0.05) * 0.2 * drift, pol = 69 + Math.sin(this.time * 0.037 + 1) * 1.6 * drift;
      return this.portrait
        ? { az, pol: pol - 7, dist: 31, tx: 0, ty: 0.6, tz: 0, ox: 0, oy: 0.6, fov: 34 }
        : { az, pol, dist: 17.5, tx: 0, ty: 0.85, tz: 0, ox: 0.34, oy: -0.06, fov: 32 };
    }
    const m = MODES[this.mode], fov = this.portrait ? 32 : 30;
    const pol = clamp(this.basePol() + this.user.pol, m.min, m.max);
    const area = { w: Math.max(80, w - insets.left - insets.right), h: Math.max(80, h - insets.top - insets.bottom), cx: 0, cy: 0 };
    area.cx = insets.left + area.w / 2; area.cy = insets.top + area.h / 2;
    const f = fitBoard(pol, fov, w, h, area, m.tops, this.portrait);
    return { az: this.user.az, pol, dist: f.dist * this.user.zoom, tx: 0, ty: 0, tz: 0, ox: f.ox, oy: f.oy, fov };
  }

  /** Avança a câmera; devolve se ainda há movimento. */
  update(camera: PerspectiveCamera, w: number, h: number, dt: number, drift: boolean): boolean {
    this.time += dt;
    const g = this.goal(w, h, drift ? 1 : 0);
    if (!this.pose) this.pose = { ...g };
    const p = this.pose;
    let delta = 0;
    if (this.introT < 1 && this.introFrom) {
      this.introT = Math.min(1, this.introT + dt / INTRO_SECONDS);
      const k = ease(this.introT);
      for (const key of ['az', 'pol', 'tx', 'ty', 'tz', 'ox', 'oy'] as const) p[key] = lerp(this.introFrom[key], g[key], k);
      p.dist = Math.exp(lerp(Math.log(this.introFrom.dist), Math.log(g.dist), k));
      delta = 1;
    } else {
      const k = 1 - Math.exp(-dt * (this.scene === 'home' ? 2.2 : 6.5));
      for (const key of ['az', 'pol', 'dist', 'tx', 'ty', 'tz', 'ox', 'oy'] as const) { const d = g[key] - p[key]; p[key] += d * k; delta = Math.max(delta, Math.abs(d)); }
    }
    const pol = p.pol * RAD, s = Math.sin(pol);
    camera.position.set(p.tx + p.dist * s * Math.sin(p.az), p.ty + p.dist * Math.cos(pol), p.tz + p.dist * s * Math.cos(p.az));
    camera.up.set(0, 1, 0);
    camera.lookAt(p.tx, p.ty, p.tz);
    camera.fov += (g.fov - camera.fov) * (this.introT < 1 ? 0.06 : 0.2);
    camera.near = 1; camera.far = 420;
    camera.setViewOffset(w, h, (-p.ox * w) / 2, (p.oy * h) / 2, w, h);
    this.moving = delta > 1e-4 || this.scene === 'home';
    return this.moving;
  }
  get distance() { return this.pose?.dist ?? 20; }
}
export const rig = new Rig();
