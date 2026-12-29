import { Plane, Raycaster, Vector2, Vector3, type Camera, type Object3D, type Ray } from 'three';
import { audio } from '@/audio/engine';
import { attemptMove, canMoveNow, legalTargets, patchGame, tapSquare, useGame } from '@/game/store';
import type { PieceSet } from './PieceSet';
import { setFx } from './fx';
import { squareToXZ, xzToSquare } from './geometry';
import type { Rig } from './rig';

interface Deps { dom: HTMLElement; camera: () => Camera; board: Object3D; pieces: PieceSet; rig: Rig; invalidate: () => void }
const TAP = 7;

/**
 * Gestos do tabuleiro. Um dedo ou botão esquerdo move peças; dois dedos, botão direito ou arrasto
 * fora do tabuleiro movem a câmera. Um único tratador decide, portanto não há conflito.
 */
export function attachInput({ dom, camera, board, pieces, rig, invalidate }: Deps): () => void {
  const caster = new Raycaster(), ndc = new Vector2(), plane = new Plane(new Vector3(0, 1, 0), 0), hit = new Vector3();
  const pointers = new Map<number, { x: number; y: number }>();
  let gesture: { kind: 'idle' } | { kind: 'press'; id: number; x: number; y: number; square: string | null; piece: string | null; touch: boolean } | { kind: 'drag'; id: number; from: string; touch: boolean } | { kind: 'orbit'; id: number } | { kind: 'pinch'; spread: number; cx: number; cy: number } = { kind: 'idle' };

  const localRay = (x: number, y: number): Ray => {
    const r = dom.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2);
    caster.setFromCamera(ndc, camera());
    board.updateWorldMatrix(true, false);
    return caster.ray.clone().applyMatrix4(board.matrixWorld.clone().invert());
  };
  const onPlane = (ray: Ray) => (ray.intersectPlane(plane, hit) ? hit : null);

  /** Casa visada: a peça sob o ponteiro prevalece, salvo se encobre um destino legal. */
  const aim = (x: number, y: number) => {
    const ray = localRay(x, y), p = pieces.pick(ray), g = onPlane(ray), ground = g && xzToSquare(g.x, g.z);
    const s = useGame.getState(), turn = canMoveNow(s);
    if (p && p.color !== turn && ground && ground !== p.square && s.selected) {
      const targets = legalTargets(s, s.selected).map((m) => m.to);
      const [cx, cz] = squareToXZ(ground);
      if (!targets.includes(p.square) && targets.includes(ground) && Math.hypot(g!.x - cx, g!.z - cz) < 0.32) return { square: ground, piece: null };
    }
    return { square: p?.square ?? ground, piece: p && p.color === turn ? p.square : null };
  };
  const squareUnder = (x: number, y: number) => { const g = onPlane(localRay(x, y)); return g ? xzToSquare(g.x, g.z) : null; };
  const cancelDrag = () => { if (gesture.kind === 'drag') { pieces.release(gesture.from); setFx({ dragging: null, hover: null }); } };

  const down = (e: PointerEvent) => {
    if (rig.introRunning) return;
    dom.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      cancelDrag();
      const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      gesture = { kind: 'pinch', spread: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      return;
    }
    if (pointers.size > 2) return;
    if (e.button !== 0) { gesture = { kind: 'orbit', id: e.pointerId }; return; }
    gesture = { kind: 'press', id: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse', ...aim(e.clientX, e.clientY) };
    invalidate();
  };
  const move = (e: PointerEvent) => {
    const last = pointers.get(e.pointerId);
    if (!last) {
      if (e.pointerType === 'mouse') dom.style.cursor = canMoveNow(useGame.getState()) && aim(e.clientX, e.clientY).piece ? 'grab' : '';
      return;
    }
    const dx = e.clientX - last.x, dy = e.clientY - last.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture.kind === 'pinch') {
      const [a, b] = [...pointers.values()];
      if (!a || !b) return;
      const spread = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      rig.zoom(gesture.spread / Math.max(20, spread));
      rig.rotate((cx - gesture.cx) * 0.006, (cy - gesture.cy) * 0.005);
      gesture = { kind: 'pinch', spread, cx, cy };
    } else if (gesture.kind === 'orbit') rig.rotate(dx * 0.006, dy * 0.005);
    else if (gesture.kind === 'press' && Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) > TAP) {
      if (gesture.piece) {
        const { id, piece, touch } = gesture;
        gesture = { kind: 'drag', id, from: piece, touch };
        patchGame({ selected: piece }); setFx({ dragging: piece }); audio.play('lift', 0.7);
        dom.style.cursor = 'grabbing';
      } else if (!gesture.square || rig.mode === 'free') gesture = { kind: 'orbit', id: gesture.id };
    }
    if (gesture.kind === 'drag' && gesture.id === e.pointerId) {
      const g = onPlane(localRay(e.clientX, e.clientY));
      if (g) { pieces.drag(gesture.from, g, gesture.touch ? 0.95 : 0.42); setFx({ hover: xzToSquare(g.x, g.z) }); }
    }
    invalidate();
  };
  const up = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return;
    const g = gesture;
    if (g.kind === 'pinch') { if (pointers.size === 0) gesture = { kind: 'idle' }; return; }
    gesture = { kind: 'idle' };
    dom.style.cursor = '';
    if (g.kind === 'press' && g.id === e.pointerId) {
      if (e.type === 'pointercancel') return;
      if (g.square) { if (tapSquare(g.square) === 'selected') audio.play('lift', 0.45); } else if (useGame.getState().selected) patchGame({ selected: null });
    } else if (g.kind === 'drag') {
      const to = e.type === 'pointercancel' ? null : squareUnder(e.clientX, e.clientY);
      const played = !!to && to !== g.from && attemptMove(g.from, to);
      if (!played) pieces.release(g.from);
      if (!played && to !== g.from) patchGame({ selected: null });
      setFx({ dragging: null, hover: null });
      // Promoção: a peça espera sobre a casa de destino enquanto o jogador escolhe.
      if (played && !useGame.getState().promotion) invalidate();
    }
    invalidate();
  };
  const wheel = (e: WheelEvent) => { e.preventDefault(); rig.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.0022)); invalidate(); };
  const menu = (e: Event) => e.preventDefault();

  // Ponto da tela em que uma casa (ou a peça sobre ela) está visível: usado pelos testes para clicar no 3D real.
  Object.assign(dom, { squareOnScreen: (sq: string) => {
    const [x, z] = squareToXZ(sq), r = dom.getBoundingClientRect();
    board.updateWorldMatrix(true, false);
    const at = (h: number) => { const v = new Vector3(x, h, z).applyMatrix4(board.matrixWorld).project(camera()); return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height }; };
    for (let h = 0; h < 1.6; h += 0.1) { const p = at(h); if (aim(p.x, p.y).square === sq) return p; }
    return at(0);
  } });
  dom.style.touchAction = 'none';
  dom.addEventListener('pointerdown', down);
  dom.addEventListener('pointermove', move);
  dom.addEventListener('pointerup', up);
  dom.addEventListener('pointercancel', up);
  dom.addEventListener('wheel', wheel, { passive: false });
  dom.addEventListener('contextmenu', menu);
  return () => {
    cancelDrag();
    dom.removeEventListener('pointerdown', down);
    dom.removeEventListener('pointermove', move);
    dom.removeEventListener('pointerup', up);
    dom.removeEventListener('pointercancel', up);
    dom.removeEventListener('wheel', wheel);
    dom.removeEventListener('contextmenu', menu);
    dom.style.cursor = '';
  };
}
