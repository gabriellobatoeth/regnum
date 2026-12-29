import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Color, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, NoToneMapping, PerspectiveCamera, Vector3, WebGLRenderTarget } from 'three';
import { shared } from './materials';

/** Reflexão planar apenas das peças, em baixa resolução, consumida pelo mármore. */
export function Reflection({ size }: { size: number }) {
  const { gl, scene, camera } = useThree();
  const kit = useMemo(() => {
    const target = new WebGLRenderTarget(size, size, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, samples: 0 });
    const cam = new PerspectiveCamera(); cam.layers.set(1); cam.matrixAutoUpdate = false;
    return { target, cam, look: new Vector3(), up: new Vector3(), clear: new Color(), bias: new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1) };
  }, [size]);
  useEffect(() => {
    shared.uReflect.value = kit.target.texture; shared.uReflectMix.value = 1;
    return () => { shared.uReflectMix.value = 0; shared.uReflect.value = null; kit.target.dispose(); };
  }, [kit]);

  useFrame(() => {
    const { target, cam, look, up, clear, bias } = kit, main = camera as PerspectiveCamera;
    main.updateMatrixWorld();
    look.set(0, 0, -1).applyQuaternion(main.quaternion); up.set(0, 1, 0).applyQuaternion(main.quaternion);
    cam.position.set(main.position.x, -main.position.y, main.position.z);
    cam.up.set(up.x, -up.y, up.z);
    cam.lookAt(cam.position.x + look.x, cam.position.y - look.y, cam.position.z + look.z);
    cam.updateMatrix(); cam.updateMatrixWorld(true);
    cam.projectionMatrix.copy(main.projectionMatrix);
    // A câmera virtual vê a cena espelhada na horizontal: o deslocamento óptico troca de sinal.
    cam.projectionMatrix.elements[8]! *= -1;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    shared.uReflectMatrix.value.copy(bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);

    const previous = gl.getRenderTarget(), alpha = gl.getClearAlpha(), tone = gl.toneMapping, mix = shared.uReflectMix.value;
    gl.getClearColor(clear);
    shared.uReflectMix.value = 0;
    gl.toneMapping = NoToneMapping;
    const background = scene.background; scene.background = null;
    gl.setClearColor(0x000000, 0); gl.setRenderTarget(target); gl.clear(); gl.render(scene, cam);
    gl.setRenderTarget(previous); gl.setClearColor(clear, alpha);
    scene.background = background; gl.toneMapping = tone; shared.uReflectMix.value = mix;
  });
  return null;
}
