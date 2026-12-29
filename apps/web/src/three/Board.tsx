import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Group, Vector3, type Mesh } from 'three';
import { piecesAt } from '@/game/timeline';
import { useGame } from '@/game/store';
import { animationMs, useSettings } from '@/store/settings';
import type { HallAssets } from './assets';
import { Highlights } from './Highlights';
import { attachInput } from './input';
import { boardMaterials, pieceMaterial } from './materials';
import { PieceSet } from './PieceSet';
import { rig } from './rig';

/** Tabuleiro, peças e interação. Girar o tabuleiro sobre a mesa mantém a composição do salão para os dois lados. */
export function Board({ assets, lod, detail, register }: { assets: HallAssets; lod: 0 | 1 | 2; detail: boolean; register: (m: ReturnType<typeof boardMaterials>) => void }) {
  const { gl, camera, invalidate } = useThree();
  const group = useRef<Group>(null!);
  const angle = useRef<number | null>(null);

  const pieceMats = useMemo(() => ({ w: pieceMaterial('w', detail), b: pieceMaterial('b', detail) }), [detail]);
  useEffect(() => () => { pieceMats.w.dispose(); pieceMats.b.dispose(); }, [pieceMats]);
  const set = useMemo(() => new PieceSet(assets, pieceMats), [assets, pieceMats]);
  useEffect(() => () => set.dispose(), [set]);
  useEffect(() => { set.setLod(lod); invalidate(); }, [set, lod, invalidate]);

  const board = useMemo(() => {
    const materials = boardMaterials(assets);
    assets.board.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      const name = (m.material as { name: string }).name || (m.userData.surface as string);
      m.userData.surface = name;
      m.material = materials[name]!;
      m.receiveShadow = true;
      m.castShadow = name === 'walnut';
    });
    return { object: assets.board, materials };
  }, [assets]);
  useEffect(() => { register(board.materials); return () => Object.values(board.materials).forEach((m) => m.dispose()); }, [board, register]);

  // Estado da partida → posições. Uma nova sessão posiciona tudo de imediato.
  useEffect(() => {
    let session = -1;
    const apply = () => {
      const s = useGame.getState(), instant = s.session !== session;
      session = s.session;
      if (instant) set.clear();
      const mode = useSettings.getState().animation;
      set.sync(piecesAt(s.initialFen, s.moves, s.cursor), (d) => (instant ? 0 : animationMs(mode, d)));
      gl.shadowMap.needsUpdate = true;
      invalidate();
    };
    apply();
    return useGame.subscribe((s, p) => {
      if (s.moves !== p.moves || s.cursor !== p.cursor || s.session !== p.session || s.initialFen !== p.initialFen) apply();
      else if (s.orientation !== p.orientation || (p.promotion && !s.promotion)) {
        if (p.promotion && !s.promotion) set.release(p.promotion.from);
        invalidate();
      }
    });
  }, [set, gl, invalidate]);

  useEffect(() => attachInput({ dom: gl.domElement, camera: () => camera, board: group.current, pieces: set, rig, invalidate }), [gl, camera, set, invalidate]);

  const local = useMemo(() => new Vector3(), []);
  useFrame((_, dt) => {
    const g = group.current, target = useGame.getState().orientation === 'b' ? Math.PI : 0;
    angle.current ??= target;
    let turning = false;
    if (Math.abs(target - angle.current) > 1e-4) {
      turning = true;
      const speed = useSettings.getState().animation === 'off' ? 1 : 1 - Math.exp(-Math.min(dt, 0.05) * 6.5);
      angle.current += (target - angle.current) * speed;
      if (Math.abs(target - angle.current) < 0.002) angle.current = target;
    }
    g.rotation.y = angle.current;
    local.copy(camera.position).applyAxisAngle(g.up, -angle.current);
    const moving = set.update(Math.min(dt, 0.05), local);
    if (moving || turning) { gl.shadowMap.needsUpdate = true; invalidate(); }
  });

  return (
    <group ref={group}>
      <primitive object={board.object} />
      <primitive object={set.group} />
      <Highlights />
    </group>
  );
}
