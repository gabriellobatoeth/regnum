import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ACESFilmicToneMapping, PCFShadowMap, type Material, type PerspectiveCamera } from 'three';
import { audio } from '@/audio/engine';
import { t } from '@/i18n';
import { useSettings } from '@/store/settings';
import { useUi } from '@/store/ui';
import { loadHall, upgradeSurfaces, type HallAssets } from './assets';
import { Board } from './Board';
import { Effects } from './Effects';
import { Hall } from './Hall';
import { Lights } from './Lights';
import { shared, swapTexture } from './materials';
import { TIERS, lowerTier, type Tier } from './quality';
import { Reflection } from './Reflection';
import { insets, rig } from './rig';

/** Relógio da cena, chama, câmera e medição de quadros. */
function Director({ tier }: { tier: Tier }) {
  const { camera, size, gl, invalidate } = useThree();
  const resetKey = useUi((s) => s.cameraResetKey), screen = useUi((s) => s.screen), intro = useUi((s) => s.introPlaying);
  const mode = useSettings((s) => s.camera), ambient = useSettings((s) => s.ambientMotion);
  const stats = useRef({ frames: 0, since: performance.now(), slow: 0, warm: 0 });

  useEffect(() => { if (mode !== 'flat') rig.mode = mode; rig.reset(); invalidate(); }, [mode, resetKey, invalidate]);
  useEffect(() => { rig.scene = screen === 'game' ? 'game' : 'home'; rig.reset(); invalidate(); }, [screen, invalidate]);
  useEffect(() => { if (intro) rig.startIntro(); else rig.skipIntro(); invalidate(); }, [intro, invalidate]);
  useEffect(() => { stats.current = { frames: 0, since: performance.now(), slow: 0, warm: 0 }; }, [tier]);
  useEffect(() => {
    // O enquadramento segue a interface: painéis que abrem ou fecham reposicionam a câmera.
    const id = setInterval(() => { const k = `${insets.top},${insets.right},${insets.bottom},${insets.left}`; if (k !== last.current) { last.current = k; invalidate(); } }, 120);
    return () => clearInterval(id);
  }, [invalidate]);
  const last = useRef('');

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.1), running = rig.introRunning;
    if (ambient && tier.continuous) {
      const time = (shared.uTime.value += dt);
      shared.uFire.value = 1 + 0.09 * Math.sin(time * 2.3) * Math.sin(time * 1.1 + 0.6) + 0.055 * Math.sin(time * 6.7 + 1.3) + 0.035 * Math.sin(time * 13.1);
    }
    const moving = rig.update(camera as PerspectiveCamera, size.width, size.height, dt, ambient);
    if (running && !rig.introRunning) useUi.getState().set({ introPlaying: false });
    if (moving && (rig.scene === 'game' || tier.continuous)) invalidate();

    // Média por janela de 1 s; três janelas ruins seguidas rebaixam a qualidade.
    const s = stats.current, now = performance.now();
    s.frames++;
    if (now - s.since >= 1000) {
      const fps = (s.frames * 1000) / (now - s.since);
      s.frames = 0; s.since = now; s.warm++;
      if (useSettings.getState().showFps) useUi.getState().set({ fps: Math.round(fps) });
      const { autoQuality, quality, set } = useSettings.getState();
      if (tier.continuous && ambient && autoQuality && s.warm > 3 && document.visibilityState === 'visible') {
        s.slow = fps < 26 ? s.slow + 1 : Math.max(0, s.slow - 1);
        const lower = lowerTier(quality);
        if (s.slow >= 3 && lower) set({ quality: lower });
      }
    }
  });
  useEffect(() => { gl.shadowMap.autoUpdate = false; gl.shadowMap.needsUpdate = true; }, [gl]);
  return null;
}

function World({ tier, dpr }: { tier: Tier; dpr: number }) {
  const { gl, scene, invalidate } = useThree();
  const [assets, setAssets] = useState<HallAssets | null>(null);
  const materials = useRef(new Set<Material>());
  const level = useRef(tier.texture);
  const initial = useRef(tier);

  useEffect(() => {
    let alive = true;
    loadHall(gl, initial.current.texture, initial.current.anisotropy, (p) => alive && useUi.getState().set({ loadProgress: p }))
      .then((a) => { if (!alive) return; scene.environment = a.env; scene.environmentIntensity = 1; setAssets(a); })
      .catch((e: unknown) => { console.error(e); if (alive) useUi.getState().set({ webglFailed: true }); });
    return () => { alive = false; scene.environment = null; };
  }, [gl, scene]);

  useEffect(() => {
    const from = level.current, order = ['lite', 'std', 'hi'];
    if (!assets || order.indexOf(tier.texture) <= order.indexOf(from)) return;
    level.current = tier.texture;
    void upgradeSurfaces(gl, assets, from, tier.texture, tier.anisotropy, (from, to) => { swapTexture(materials.current, from, to); invalidate(); });
  }, [assets, tier, gl, invalidate]);

  // Compila os programas antes de revelar a cena: evita o engasgo do primeiro quadro.
  const [compiled, setCompiled] = useState(false);
  const { camera } = useThree();
  useEffect(() => {
    if (!assets) return;
    let alive = true;
    const reveal = () => { if (alive) { setCompiled(true); useUi.getState().set({ sceneReady: true }); invalidate(); } };
    gl.compileAsync(scene, camera).then(reveal, reveal);
    return () => { alive = false; };
  }, [assets, gl, scene, camera, invalidate]);

  const register = useCallback((m: Record<string, Material>) => { for (const x of Object.values(m)) materials.current.add(x); }, []);
  if (!assets) return null;
  return <>
    <Lights tier={tier} />
    <Hall assets={assets} dustCount={tier.dust} shafts={tier.shafts} dpr={dpr} register={register} />
    <Board assets={assets} lod={tier.lod} detail={tier.lod < 2} register={register} />
    {tier.reflection > 0 && <Reflection size={tier.reflection} />}
    {tier.post && compiled && <Effects tier={tier} />}
  </>;
}

/** Palco 3D persistente: menu e partida dividem a mesma cena, sem recarregar nada. */
export default function Scene() {
  const quality = useSettings((s) => s.quality), resolution = useSettings((s) => s.resolution), ambient = useSettings((s) => s.ambientMotion);
  const flat = useSettings((s) => s.camera === 'flat'), inGame = useUi((s) => s.screen === 'game');
  const tier = TIERS[quality];
  const hidden = flat && inGame;
  const dpr = useMemo(() => Math.max(0.5, Math.min(window.devicePixelRatio || 1, tier.maxDpr) * resolution), [tier, resolution]);

  return (
    <Canvas
      aria-hidden
      frameloop={hidden ? 'never' : tier.continuous && ambient ? 'always' : 'demand'}
      dpr={dpr}
      shadows={{ type: PCFShadowMap }}
      gl={{ antialias: true, powerPreference: 'high-performance', alpha: false, stencil: false, toneMapping: ACESFilmicToneMapping, toneMappingExposure: 1.15 }}
      camera={{ fov: 32, near: 1, far: 420, position: [6, 6, 15] }}
      style={{ position: 'fixed', inset: 0, visibility: hidden ? 'hidden' : 'visible' }}
      onCreated={({ gl }) => {
        gl.setClearColor(0x070707, 1);
        gl.domElement.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          // A partida nunca depende do 3D: perdeu o contexto, o tabuleiro 2D assume.
          useUi.getState().set({ webglFailed: true, introPlaying: false }); useUi.getState().toast(t.errors.contextLost); audio.play('notify');
        });
      }}
    >
      <Director tier={tier} />
      <World tier={tier} dpr={dpr} />
    </Canvas>
  );
}
