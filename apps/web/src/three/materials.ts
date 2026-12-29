import {
  Color, DoubleSide, MeshPhysicalMaterial, ShaderMaterial, MeshStandardMaterial, Vector2, Vector3, Matrix4,
  type IUniform, type Material, type Texture, type WebGLProgramParametersWithUniforms,
} from 'three';
import lm from '@/assets/env/lightmaps.json';
import layout from '@/assets/room.json';
import type { HallAssets, Surface } from './assets';

/** Uniformes compartilhados por toda a cena: um único relógio e uma única chama. */
export const shared = {
  uTime: { value: 0 } as IUniform<number>,
  /** Oscilação da lareira e das velas, em torno de 1. */
  uFire: { value: 1 } as IUniform<number>,
  uReflect: { value: null } as IUniform<Texture | null>,
  uReflectMatrix: { value: new Matrix4() } as IUniform<Matrix4>,
  uReflectMix: { value: 0 } as IUniform<number>,
};
export const ROOM_SCALE = 1 / 0.055;
export const ROOM_Y = -0.032 / 0.055;
const world = (x: number, y: number, z: number) => new Vector3(x * ROOM_SCALE, y * ROOM_SCALE + ROOM_Y, z * ROOM_SCALE);

type Shader = WebGLProgramParametersWithUniforms;
const inject = (s: Shader, stage: 'vertexShader' | 'fragmentShader', anchor: string, code: string, where: 'after' | 'before' = 'after') => {
  const tag = `#include <${anchor}>`;
  s[stage] = s[stage].replace(tag, where === 'after' ? `${tag}\n${code}` : `${code}\n${tag}`);
};

export const NOISE = /* glsl */ `
float hash31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vnoise(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash31(i),hash31(i+vec3(1,0,0)),f.x),mix(hash31(i+vec3(0,1,0)),hash31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash31(i+vec3(0,0,1)),hash31(i+vec3(1,0,1)),f.x),mix(hash31(i+vec3(0,1,1)),hash31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float a=.5, s=0.; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+7.1; a*=.5; } return s; }
`;

// ── Peças ────────────────────────────────────────────────────────────────────

interface PieceLook { body: Color; deep: Color; edge: Color; trim: Color; trimDeep: Color; rough: number; trimRough: number; grain: number; coat: number }
const srgb = (hex: string) => new Color(hex);
const LOOKS: Record<'w' | 'b', PieceLook> = {
  w: { body: srgb('#e6dac2'), deep: srgb('#7d5c39'), edge: srgb('#f6efdf'), trim: srgb('#d9b26a'), trimDeep: srgb('#4a3114'), rough: 0.4, trimRough: 0.3, grain: 0.055, coat: 0.12 },
  b: { body: srgb('#222124'), deep: srgb('#08080a'), edge: srgb('#6b6866'), trim: srgb('#c08a55'), trimDeep: srgb('#2c1a0d'), rough: 0.3, trimRough: 0.32, grain: 0.02, coat: 0.5 },
};

/** Marfim e obsidiana. Oclusão, metal e curvatura vêm assados por vértice em `aData`. */
export function pieceMaterial(color: 'w' | 'b', detail: boolean): MeshPhysicalMaterial {
  const l = LOOKS[color];
  const m = new MeshPhysicalMaterial({ color: 0xffffff, roughness: l.rough, metalness: 0, clearcoat: l.coat, clearcoatRoughness: 0.32, envMapIntensity: color === 'b' ? 2.1 : 1 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uBody: { value: l.body }, uDeep: { value: l.deep }, uEdge: { value: l.edge }, uTrim: { value: l.trim }, uTrimDeep: { value: l.trimDeep }, uTrimRough: { value: l.trimRough }, uGrain: { value: l.grain } });
    inject(s, 'vertexShader', 'common', 'attribute vec4 aData; varying vec4 vData; varying vec3 vObj;');
    inject(s, 'vertexShader', 'begin_vertex', 'vData=aData; vObj=position;');
    inject(s, 'fragmentShader', 'common', `${NOISE}
      varying vec4 vData; varying vec3 vObj; uniform vec3 uBody,uDeep,uEdge,uTrim,uTrimDeep; uniform float uTrimRough,uGrain;`);
    inject(s, 'fragmentShader', 'map_fragment', /* glsl */ `
      float pAo=vData.r, pMetal=smoothstep(.42,.58,vData.g), pCurve=vData.b*2.-1.;
      float cavity=clamp(max(-pCurve,0.)*1.5+(1.-pAo)*.75,0.,1.), ridge=clamp(pCurve*1.1,0.,1.);
      ${detail ? `
      float grain=color_grain(vObj);` : 'float grain=0.;'}
      vec3 body=mix(uBody,uDeep,cavity*cavity*.85); body=mix(body,uEdge,ridge*.55); body*=1.+grain;
      vec3 metal=mix(uTrim,uTrimDeep,clamp(cavity*1.15,0.,1.)); metal*=1.+grain*1.5;
      diffuseColor.rgb=mix(body,metal,pMetal);`);
    if (detail) s.fragmentShader = s.fragmentShader.replace('void main() {', /* glsl */ `
      float color_grain(vec3 p){ float a=vnoise(p*vec3(5.,2.2,5.))-.5, b=vnoise(p*vec3(38.,9.,38.))-.5, c=vnoise(p*110.)-.5; return (a*1.5+b+c*.8)*uGrain*2.; }
      void main() {`);
    inject(s, 'fragmentShader', 'roughnessmap_fragment', `roughnessFactor=mix(roughnessFactor+cavity*.25${detail ? '+(vnoise(vObj*26.)-.5)*.09' : ''},uTrimRough+cavity*.35${detail ? '+(vnoise(vObj*60.)-.5)*.16' : ''},pMetal);`);
    inject(s, 'fragmentShader', 'metalnessmap_fragment', 'metalnessFactor=pMetal;');
    // Oclusão tingida: a luz que resta nas reentrâncias já rebateu no próprio material.
    inject(s, 'fragmentShader', 'aomap_fragment', /* glsl */ `
      vec3 tinted=pow(vec3(pAo),vec3(1.25)-.45*diffuseColor.rgb);
      reflectedLight.indirectDiffuse*=tinted; reflectedLight.directDiffuse*=mix(1.,pAo,.35);
      float sAo=clamp(pow(saturate(dot(geometryNormal,geometryViewDir))+pAo,exp2(-16.*material.roughness-1.))-1.+pAo,0.,1.);
      reflectedLight.indirectSpecular*=sAo; clearcoatSpecularIndirect*=sAo;`);
  };
  m.customProgramCacheKey = () => `piece-${detail}`;
  return m;
}

// ── Tabuleiro ────────────────────────────────────────────────────────────────

const standard = (assets: HallAssets, s: Surface, p: ConstructorParameters<typeof MeshStandardMaterial>[0] = {}) => {
  const t = assets.maps[s];
  return new MeshStandardMaterial({ map: t.color, normalMap: t.normal, roughnessMap: t.orm, metalnessMap: t.orm, roughness: 1, metalness: 1, ...p });
};

/** Mármore que devolve, em baixa definição, o reflexo real das peças. */
function marble(assets: HallAssets, s: 'marble_ivory' | 'marble_nero') {
  const m = standard(assets, s, { normalScale: new Vector2(0.35, 0.35), envMapIntensity: s === 'marble_nero' ? 1.05 : 0.95 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uReflect: shared.uReflect, uReflectMatrix: shared.uReflectMatrix, uReflectMix: shared.uReflectMix });
    inject(sh, 'vertexShader', 'common', 'uniform mat4 uReflectMatrix; varying vec4 vReflect;');
    inject(sh, 'vertexShader', 'project_vertex', 'vReflect=uReflectMatrix*modelMatrix*vec4(transformed,1.);');
    inject(sh, 'fragmentShader', 'common', 'uniform sampler2D uReflect; uniform float uReflectMix; varying vec4 vReflect;');
    inject(sh, 'fragmentShader', 'lights_fragment_maps', /* glsl */ `
      if(uReflectMix>0.){ vec2 q=vReflect.xy/vReflect.w; float sp=.0035;
        vec4 r=texture2D(uReflect,q,1.2)*.4+(texture2D(uReflect,q+vec2(sp,0.),2.)+texture2D(uReflect,q-vec2(sp,0.),2.)+texture2D(uReflect,q+vec2(0.,sp*1.6),2.)+texture2D(uReflect,q-vec2(0.,sp*1.6),2.))*.15;
        r*=uReflectMix; radiance=radiance*(1.-r.a)+r.rgb; }`);
  };
  m.customProgramCacheKey = () => 'marble';
  return m;
}

export function boardMaterials(assets: HallAssets): Record<string, Material> {
  return {
    marble_ivory: marble(assets, 'marble_ivory'),
    marble_nero: marble(assets, 'marble_nero'),
    walnut: standard(assets, 'walnut', { color: new Color(0.95, 0.86, 0.8) }),
    // metal parcial: a incrustação continua legível mesmo quando reflete o teto escuro
    brass: standard(assets, 'brass', { color: new Color(1, 0.94, 0.84), metalness: 0.62, envMapIntensity: 1.5 }),
    grout: new MeshStandardMaterial({ color: 0x0b0a09, roughness: 0.9 }),
  };
}

// ── Salão ────────────────────────────────────────────────────────────────────

const FIRE_POS = world(0, -0.5, -5.7), DAY_POS = world(-5.6, 1.4, -1.45);
interface RoomOptions { sway?: boolean; relief?: number; specular?: number }

/** Superfície iluminada pelos lightmaps do Cycles: um da luz do dia, outro do fogo, que oscila. */
function baked(m: MeshStandardMaterial, assets: HallAssets, o: RoomOptions = {}) {
  m.lightMap = assets.lightmaps.day;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      uTime: shared.uTime, uFire: shared.uFire, uLmFire: { value: assets.lightmaps.fire }, uFirePos: { value: FIRE_POS }, uDayPos: { value: DAY_POS },
      uLmScale: { value: new Vector2(lm.day * Math.PI * 1.55, lm.fire * Math.PI * 1.45) },
    });
    if (o.sway) {
      inject(s, 'vertexShader', 'common', 'uniform float uTime;');
      inject(s, 'vertexShader', 'project_vertex', /* glsl */ `
        { vec4 w=modelMatrix*vec4(transformed,1.); float h=clamp((62.-w.y)/70.,0.,1.); float k=sin(uTime*.42+w.z*.11)+.6*sin(uTime*.71+w.z*.23+w.y*.03);
          w.x+=k*h*h*.42; w.z+=cos(uTime*.37+w.y*.05)*h*h*.18; mvPosition=viewMatrix*w; gl_Position=projectionMatrix*mvPosition; }`);
    }
    inject(s, 'fragmentShader', 'common', 'uniform sampler2D uLmFire; uniform float uFire; uniform vec3 uFirePos,uDayPos; uniform vec2 uLmScale;');
    // As luzes em tempo real existem só para o tabuleiro; aqui a luz já está assada.
    inject(s, 'fragmentShader', 'lights_fragment_begin', '#undef RE_Direct', 'before');
    s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_maps>', /* glsl */ `
      vec3 pV=-vViewPosition;
      vec3 dF=normalize((viewMatrix*vec4(uFirePos,1.)).xyz-pV), dD=normalize((viewMatrix*vec4(uDayPos,1.)).xyz-pV);
      vec3 gN=nonPerturbedNormal;
      float rF=clamp((.42+.58*dot(normal,dF))/max(.2,.42+.58*dot(gN,dF)),.25,1.9), rD=clamp((.42+.58*dot(normal,dD))/max(.2,.42+.58*dot(gN,dD)),.25,1.9);
      vec3 lDay=texture2D(lightMap,vLightMapUv).rgb*uLmScale.x, lFire=texture2D(uLmFire,vLightMapUv).rgb*uLmScale.y*uFire;
      irradiance+=lDay*mix(1.,rD,${(o.relief ?? 1).toFixed(2)})+lFire*mix(1.,rF,${(o.relief ?? 1).toFixed(2)});
      float lum=dot(lDay+lFire,vec3(.3333));
      #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
        radiance+=getIBLRadiance(geometryViewDir,geometryNormal,material.roughness)*clamp(lum*${(o.specular ?? 0.9).toFixed(2)},0.,1.);
      #endif`);
  };
  m.customProgramCacheKey = () => `baked-${!!o.sway}-${o.relief ?? 1}-${o.specular ?? 0.9}`;
  return m;
}

/** Vidro antigo entre chumbos: cada losango deixa passar um pouco mais ou menos da luz do dia encoberto. */
function leadedGlass() {
  return new ShaderMaterial({
    side: DoubleSide,
    vertexShader: `varying vec3 vR; void main(){ vec4 w=modelMatrix*vec4(position,1.); vR=vec3(w.x,w.y-(${ROOM_Y.toFixed(4)}),w.z)/${ROOM_SCALE.toFixed(4)}; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */ `
      ${NOISE} varying vec3 vR;
      void main(){
        float c=0.; ${layout.windows.map((w) => `if(abs(vR.z-(${w[2]!.toFixed(3)}))<1.2) c=${w[2]!.toFixed(3)};`).join(' ')}
        float u=-(vR.z-c), h=vR.y-${layout.windows[0]![1]!.toFixed(3)};
        vec2 cell=floor((vec2(h-1.35*u,h+1.35*u)+5.)/.155);
        float pane=fract(sin(dot(cell,vec2(12.9898,78.233)))*43758.5453), wave=vnoise(vec3(vR.z*9.+pane*7.,vR.y*7.,pane*3.));
        vec3 sky=mix(vec3(.34,.40,.43),vec3(.80,.92,1.06),smoothstep(-.1,2.3,h+.35*vnoise(vec3(vR.z*1.4,vR.y*1.1,3.))));
        gl_FragColor=vec4(sky*(.62+.34*pane+.26*wave)*vec3(1.,1.-.03*pane,1.-.10*pane),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Cópia das texturas com outro ladrilho (a imagem na GPU continua compartilhada). */
function retile(m: MeshStandardMaterial, repeat: number) {
  for (const k of ['map', 'normalMap', 'roughnessMap'] as const) { const t = m[k]!.clone(); t.repeat.set(repeat, repeat); m[k] = t; }
  m.metalnessMap = m.roughnessMap;
  return m;
}

export function roomMaterials(assets: HallAssets): Record<string, Material> {
  const s = (name: Surface, p?: ConstructorParameters<typeof MeshStandardMaterial>[0]) => standard(assets, name, p);
  const plain = (r: number, g: number, b: number, roughness: number, metalness = 0) => new MeshStandardMaterial({ color: new Color(r, g, b), roughness, metalness });
  const books = [[0.24, 0.06, 0.055], [0.05, 0.13, 0.09], [0.22, 0.12, 0.055], [0.07, 0.065, 0.085], [0.3, 0.2, 0.1]] as const;
  const ember = new MeshStandardMaterial({ color: 0x0c0503, roughness: 0.9, emissive: new Color(1, 0.24, 0.04), emissiveIntensity: 7 });
  return {
    stone_wall: baked(s('stone_wall'), assets),
    stone_carved: baked(s('stone_carved'), assets, { relief: 0.8 }),
    oak_floor: baked(s('oak_floor'), assets, { specular: 1.4 }),
    walnut: baked(s('walnut'), assets, { relief: 0.6, specular: 1.2 }),
    walnut_table: baked(retile(s('walnut', { color: new Color(0.6, 0.56, 0.55), normalScale: new Vector2(0.4, 0.4) }), 1.8), assets, { relief: 0.3, specular: 1.1 }),
    velvet: baked(s('velvet', { color: new Color(0.92, 0.8, 0.52), side: DoubleSide }), assets, { sway: true, relief: 0.7, specular: 0.25 }),
    velvet_green: baked(s('velvet', { color: new Color(0.08, 3.8, 1.7) }), assets, { relief: 0.6, specular: 0.2 }),
    ...Object.fromEntries(books.map((c, i) => [`book${i}`, baked(s('leather', { color: new Color(...c) }), assets, { relief: 0.5, specular: 0.6 })])),
    soot: baked(plain(0.018, 0.015, 0.013, 0.95), assets, { specular: 0 }),
    log: baked(plain(0.045, 0.028, 0.018, 0.95), assets, { specular: 0 }),
    brass: s('brass', { color: new Color(0.8, 0.74, 0.66), envMapIntensity: 0.8 }),
    iron: plain(0.035, 0.033, 0.032, 0.5, 0.9),
    lead: plain(0.03, 0.03, 0.032, 0.6, 0.6),
    wax: new MeshStandardMaterial({ color: new Color(0.78, 0.68, 0.5), roughness: 0.5, emissive: new Color(0.9, 0.42, 0.14), emissiveIntensity: 0.16 }),
    paper: plain(0.55, 0.47, 0.34, 0.9),
    glass: leadedGlass(),
    ember,
  };
}

/** Substitui uma textura em todos os materiais que a usam. */
export function swapTexture(materials: Iterable<Material>, from: Texture, to: Texture) {
  for (const m of materials) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap'] as const) {
    const s = m as MeshStandardMaterial;
    if (s[k] === from) s[k] = to;
  }
}
