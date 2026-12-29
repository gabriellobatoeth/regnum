import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  AdditiveBlending, BoxGeometry, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, InstancedBufferAttribute, InstancedMesh, Matrix4,
  Mesh, PlaneGeometry, Points, ShaderMaterial, Vector3, type Material, type MeshStandardMaterial,
} from 'three';
import layout from '@/assets/room.json';
import type { HallAssets } from './assets';
import { NOISE, ROOM_SCALE, ROOM_Y, roomMaterials, shared } from './materials';

const at = ([x, y, z]: number[]) => new Vector3(x! * ROOM_SCALE, y! * ROOM_SCALE + ROOM_Y, z! * ROOM_SCALE);
const OUTPUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

/** Chamas de vela: um quadrilátero por chama, sempre de frente para a câmera, com forma e cor calculadas. */
function candleFlames() {
  const flames = layout.flames, g = new PlaneGeometry(1, 1).translate(0, 0.42, 0);
  const seed = new Float32Array(flames.length);
  const mesh = new InstancedMesh(g, new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uTime: shared.uTime },
    vertexShader: /* glsl */ `
      attribute float aSeed; varying vec2 vUv; varying float vS; uniform float uTime;
      void main(){ vUv=uv; vS=aSeed; vec4 c=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
        vec3 up=normalize((modelViewMatrix*vec4(0.,1.,0.,0.)).xyz); vec3 right=normalize(cross(up,-normalize(c.xyz)));
        float sway=(sin(uTime*2.1+aSeed*9.)*.5+sin(uTime*5.3+aSeed*17.)*.25)*.10*max(0.,position.y);
        c.xyz+=(right*(position.x+sway)*1.35+up*(position.y)*1.55); gl_Position=projectionMatrix*c; }`,
    fragmentShader: /* glsl */ `
      ${NOISE} varying vec2 vUv; varying float vS; uniform float uTime;
      void main(){
        vec2 p=vec2(vUv.x-.5,vUv.y-.08); float y=p.y/.62;
        p.x+=(vnoise(vec3(vS*31.,vUv.y*2.2-uTime*1.7,uTime*.6))-.5)*.10*max(0.,y);
        float w=.092*pow(max(0.,1.-y),.62)*(.55+1.05*smoothstep(-.12,.26,y)); float inside=step(-.1,y)*step(y,1.);
        float d=abs(p.x)/max(w,1e-3); float body=(1.-smoothstep(.45,1.05,d))*inside;
        float core=(1.-smoothstep(0.,.75,d))*inside*smoothstep(-.05,.18,y)*(1.-smoothstep(.45,.95,y));
        vec3 col=mix(vec3(1.,.30,.05),vec3(1.,.62,.22),core)*body*2.4+vec3(1.,.86,.55)*core*4.2;
        col+=vec3(.05,.12,.42)*body*(1.-smoothstep(0.,.2,y))*.8;
        float halo=exp(-dot(vUv-vec2(.5,.36),vUv-vec2(.5,.36))*26.)*smoothstep(.5,.2,length(vUv-.5));
        col*=.9+.14*sin(uTime*7.+vS*40.); col+=vec3(1.,.45,.13)*halo*.16;
        if(max(col.r,col.b)<.004) discard; gl_FragColor=vec4(col,1.); ${OUTPUT} }`,
  }), flames.length);
  flames.forEach((f, i) => { mesh.setMatrixAt(i, new Matrix4().setPosition(at(f))); seed[i] = (i * 0.618) % 1; });
  g.setAttribute('aSeed', new InstancedBufferAttribute(seed, 1));
  mesh.frustumCulled = false; mesh.renderOrder = 6;
  return mesh;
}

/** Fogo da lareira: três lâminas de labaredas procedurais em profundidades diferentes. */
function hearthFire() {
  const group = new Group(), base = at(layout.fire);
  for (let i = 0; i < 3; i++) {
    const m = new Mesh(new PlaneGeometry(1, 1).translate(0, 0.5, 0), new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, uniforms: { uTime: shared.uTime, uFire: shared.uFire, uSeed: { value: i * 11.3 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: /* glsl */ `
        ${NOISE} varying vec2 vUv; uniform float uTime,uFire,uSeed;
        void main(){
          vec2 p=vUv; float x=(p.x-.5)*2.;
          float n=fbm(vec3(p.x*4.2,p.y*2.4-uTime*1.15,uTime*.32+uSeed)), n2=fbm(vec3(p.x*9.,p.y*4.6-uTime*1.9,uTime*.5+uSeed+4.));
          float env=(1.-x*x)*(.62+.38*vnoise(vec3(p.x*5.+uSeed,uTime*.55,2.)));
          float f=n*.95+n2*.42-p.y*(1.02/max(env,.12))-.10; f*=smoothstep(1.,.82,abs(x));
          float a=smoothstep(.0,.42,f)*smoothstep(0.,.05,p.y);
          vec3 col=mix(vec3(.75,.09,.012),vec3(1.,.36,.06),smoothstep(.05,.35,f)); col=mix(col,vec3(1.,.74,.32),smoothstep(.34,.72,f));
          col*=a*(1.1+2.6*smoothstep(.2,.8,f))*uFire; if(col.r<.004) discard; gl_FragColor=vec4(col,1.); ${OUTPUT} }`,
    }));
    m.position.copy(base).add(new Vector3((i - 1) * 1.4, 0.6, 3.4 - i * 2.4));
    m.scale.set(17 - i * 2, 13.5 + i * 1.5, 1);
    m.renderOrder = 5;
    group.add(m);
  }
  return group;
}

const SUN = new Vector3(0.86, -0.5, 0.12).normalize();
/** Feixes de luz das janelas: volumes aditivos que se dissolvem nas bordas e ao longo do percurso. */
function lightShafts() {
  const group = new Group();
  layout.windows.forEach(([x, y, z, w, h], i) => {
    const L = 128, g = new BoxGeometry(L, h! * ROOM_SCALE * 0.92, w! * ROOM_SCALE * 1.7).translate(L / 2, 0, 0);
    const m = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, uniforms: { uTime: shared.uTime, uL: { value: L }, uH: { value: h! * ROOM_SCALE * 0.46 }, uK: { value: i === 1 ? 1 : 0.8 } },
      vertexShader: /* glsl */ `varying vec3 vP,vN,vV; void main(){ vP=position; vec4 mv=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: /* glsl */ `
        ${NOISE} varying vec3 vP,vN,vV; uniform float uTime,uL,uH,uK;
        void main(){ float t=vP.x/uL, v=abs(vP.y)/uH; float edge=pow(abs(dot(normalize(vN),normalize(vV))),1.6);
          float a=edge*(1.-smoothstep(.45,1.,v))*pow(1.-t,1.7)*smoothstep(0.,.05,t)*(.72+.5*vnoise(vec3(vP.x*.045-uTime*.05,vP.y*.07,vP.z*.07+uTime*.03)));
          gl_FragColor=vec4(vec3(.62,.74,.90)*a*.040*uK,1.); ${OUTPUT} }`,
    }));
    m.position.copy(at([x! + 0.15, y! + h! / 2 + 0.1, z!]));
    m.quaternion.setFromUnitVectors(new Vector3(1, 0, 0), SUN);
    m.renderOrder = 7;
    group.add(m);
  });
  return group;
}

/** Poeira suspensa: deriva lenta calculada na GPU. */
function dust(count: number) {
  const pos = new Float32Array(count * 3), seed = new Float32Array(count);
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) { pos.set([(rnd() - 0.5) * 46, rnd() * 20 + 1, (rnd() - 0.6) * 46], i * 3); seed[i] = rnd(); }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('aSeed', new Float32BufferAttribute(seed, 1));
  const p = new Points(g, new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uTime: shared.uTime, uPx: { value: 1 } },
    vertexShader: /* glsl */ `attribute float aSeed; varying float vA; uniform float uTime,uPx;
      void main(){ vec3 p=position; float t=uTime*.05+aSeed*60.; p+=vec3(sin(t*1.3+aSeed*9.)*2.2+t*.12,sin(t*.9+aSeed*23.)*1.6,cos(t*1.1+aSeed*5.)*2.); p.x=mod(p.x+23.,46.)-23.;
        vec4 mv=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv; float d=-mv.z;
        gl_PointSize=uPx*(16.+18.*aSeed)/d; vA=(.35+.65*sin(uTime*.6+aSeed*40.)*.5+.3)*smoothstep(4.,12.,d)*smoothstep(12.,-10.,p.x)*(.3+.7*aSeed); }`,
    fragmentShader: `varying float vA; void main(){ float r=length(gl_PointCoord-.5); float a=smoothstep(.5,.0,r); gl_FragColor=vec4(vec3(.95,.86,.70)*a*a*vA*.30,1.); ${OUTPUT} }`,
  }));
  p.frustumCulled = false; p.renderOrder = 8;
  return p;
}

/** Céu logo atrás dos vitrais: fecha a fresta entre o caixilho e a espessura da parede. */
function skyBacking(glass: Material) {
  const group = new Group();
  for (const [x, y, z, w, h] of layout.windows) {
    const m = new Mesh(new PlaneGeometry((w! * 2 + 0.5) * ROOM_SCALE, (h! + 1.7) * ROOM_SCALE).rotateY(Math.PI / 2), glass);
    m.position.copy(at([x! - 0.03, y! + (h! + 1.7) / 2 - 0.2, z!]));
    group.add(m);
  }
  return group;
}

const disposeTree = (o: { traverse: Group['traverse'] }) => o.traverse((c) => { const m = c as Mesh; m.geometry?.dispose?.(); if (m.geometry) (m.material as Material).dispose(); });

export function Hall({ assets, dustCount, shafts, dpr, register }: { assets: HallAssets; dustCount: number; shafts: boolean; dpr: number; register: (m: Record<string, Material>) => void }) {
  const materials = useMemo(() => roomMaterials(assets), [assets]);
  const room = useMemo(() => {
    assets.room.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      const own = (m.material as Material).name, name = (m.userData.surface as string) ?? (own === 'walnut' && /table/.test(`${m.name} ${m.parent?.name}`) ? 'walnut_table' : own);
      m.userData.surface = name;
      m.material = materials[name] ?? materials.iron!;
      m.matrixAutoUpdate = false; m.updateMatrix();
    });
    assets.room.scale.setScalar(ROOM_SCALE); assets.room.position.y = ROOM_Y; assets.room.updateMatrixWorld(true);
    return assets.room;
  }, [assets, materials]);
  useEffect(() => { register(materials); return () => Object.values(materials).forEach((m) => m.dispose()); }, [materials, register]);

  const candles = useMemo(candleFlames, []), fire = useMemo(hearthFire, []);
  const sky = useMemo(() => skyBacking(materials.glass!), [materials]);
  useEffect(() => () => sky.children.forEach((c) => (c as Mesh).geometry.dispose()), [sky]);
  const beams = useMemo(() => (shafts ? lightShafts() : null), [shafts]);
  const motes = useMemo(() => (dustCount ? dust(dustCount) : null), [dustCount]);
  useEffect(() => () => { disposeTree(candles); disposeTree(fire); }, [candles, fire]);
  useEffect(() => () => { if (beams) disposeTree(beams); }, [beams]);
  useEffect(() => () => { if (motes) disposeTree(motes); }, [motes]);
  useEffect(() => { if (motes) (motes.material as ShaderMaterial).uniforms.uPx!.value = dpr * 1.6; }, [motes, dpr]);

  const emberBase = useMemo(() => ({ m: materials.ember as MeshStandardMaterial, c: new Color(1, 0.24, 0.04) }), [materials]);
  useFrame(() => { emberBase.m.emissiveIntensity = 7 * shared.uFire.value ** 1.5; });

  return <>
    <primitive object={room} />
    <primitive object={sky} />
    <primitive object={candles} />
    <primitive object={fire} />
    {beams && <primitive object={beams} />}
    {motes && <primitive object={motes} />}
  </>;
}
