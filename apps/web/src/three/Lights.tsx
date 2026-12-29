import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { DirectionalLight, PointLight } from 'three';
import { shared } from './materials';
import type { Tier } from './quality';

/** Luzes em tempo real, só para tabuleiro e peças: janela (principal), lareira (contraluz) e duas velas. */
export function Lights({ tier }: { tier: Tier }) {
  const { gl, invalidate } = useThree();
  const key = useRef<DirectionalLight>(null!), fire = useRef<DirectionalLight>(null!), c1 = useRef<PointLight>(null!), c2 = useRef<PointLight>(null!);
  useEffect(() => {
    for (const l of [key.current, fire.current]) {
      const c = l.shadow.camera;
      c.left = -8.2; c.right = 8.2; c.top = 8.2; c.bottom = -8.2; c.near = 10; c.far = 70; c.updateProjectionMatrix();
      l.layers.enable(1);
    }
    c1.current.layers.enable(1); c2.current.layers.enable(1);
  }, []);
  useEffect(() => {
    for (const l of [key.current, fire.current]) { l.shadow.map?.dispose(); l.shadow.map = null; }
    gl.shadowMap.needsUpdate = true; invalidate();
  }, [tier.shadow, tier.fireShadow, gl, invalidate]);
  useFrame(() => {
    const f = shared.uFire.value, t = shared.uTime.value;
    fire.current.intensity = 0.8 * f;
    c1.current.intensity = 34 * (0.94 + 0.08 * Math.sin(t * 7.3) * Math.sin(t * 2.9));
    c2.current.intensity = 30 * (0.94 + 0.08 * Math.sin(t * 6.1 + 2) * Math.sin(t * 3.7));
  });
  const size = tier.shadow || 1024;
  return <>
    <directionalLight ref={key} position={[-30, 25, 5]} color="#dfe9f7" intensity={2.1} castShadow={tier.shadow > 0}
      shadow-mapSize={[size, size]} shadow-bias={-0.0004} shadow-normalBias={0.02} shadow-radius={size >= 2048 ? 4 : 2.2} shadow-intensity={0.92} />
    <directionalLight ref={fire} position={[4, 13, -34]} color="#ff9a4e" intensity={0.8} castShadow={tier.fireShadow}
      shadow-mapSize={[size / 2, size / 2]} shadow-bias={-0.0005} shadow-normalBias={0.03} shadow-radius={5} shadow-intensity={0.75} />
    <pointLight ref={c1} position={[-9.45, 3.1, -6]} color="#ffa552" intensity={34} distance={26} decay={2} />
    <pointLight ref={c2} position={[9.45, 2.7, -6]} color="#ffa552" intensity={30} distance={26} decay={2} />
  </>;
}
