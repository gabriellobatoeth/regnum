import { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import { DataTexture, NearestFilter, PlaneGeometry, RGBAFormat, ShaderMaterial, UnsignedByteType } from 'three';
import { fenAt, legalTargets, probe, turnOf, useGame } from '@/game/store';
import { useSettings } from '@/store/settings';
import { useFx } from './fx';

const index = (sq: string) => ((Number(sq[1]) - 1) * 8 + sq.charCodeAt(0) - 97) * 4;

/**
 * Marcações sobre o mármore em um único plano: último lance (lustro dourado), seleção (filete),
 * destinos (incrustação), capturas (cantoneiras) e xeque (borgonha). R: lance · G: destino · B: foco · A: xeque.
 */
export function Highlights() {
  const invalidate = useThree((s) => s.invalidate);
  const { mesh, texture } = useMemo(() => {
    const t = new DataTexture(new Uint8Array(256), 8, 8, RGBAFormat, UnsignedByteType);
    t.minFilter = t.magFilter = NearestFilter;
    const material = new ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, uniforms: { uMap: { value: t } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; varying vec2 vUv;
        float line(float d,float at,float w){ float a=fwidth(d)*.9; return smoothstep(at-w-a,at-w,d)*(1.-smoothstep(at+w,at+w+a,d)); }
        void over(inout vec4 c, vec3 col, float a){ c.rgb=mix(c.rgb,col,a/(a+c.a*(1.-a)+1e-5)); c.a=a+c.a*(1.-a); }
        void main(){
          vec2 g=vUv*8., q=fract(g)-.5; vec4 s=texture2D(uMap,(floor(g)+.5)/8.);
          float e=max(abs(q.x),abs(q.y)), r=length(q), aa=fwidth(r); vec4 c=vec4(0.);
          vec3 gold=vec3(.60,.38,.13), bright=vec3(.93,.68,.33), wine=vec3(.30,.022,.035);
          if(s.r>.01){ over(c,gold,s.r*(.30+.20*smoothstep(.28,.5,e))*(1.-smoothstep(.485,.497,e))); }
          if(s.a>.01){ over(c,wine,s.a*(.92-.55*smoothstep(.1,.5,r))*(1.-smoothstep(.485,.497,e))); over(c,vec3(.62,.06,.07),s.a*line(e,.462,.012)*.9); }
          if(s.g>.4&&s.g<.6){ over(c,vec3(.03,.018,.006),(1.-smoothstep(.118-aa,.118+aa,r))*.55); over(c,bright,(1.-smoothstep(.098-aa,.098+aa,r))*.85); }
          if(s.g>.9){ float cor=step(.27,min(abs(q.x),abs(q.y))); over(c,bright,line(e,.446,.020)*cor*.95); }
          if(s.b>.9){ over(c,gold,.26*(1.-smoothstep(.485,.497,e))); over(c,bright,line(e,.462,.013)*.95); }
          else if(s.b>.4){ over(c,bright,line(e,.462,.010)*.75); }
          if(c.a<.004) discard;
          gl_FragColor=vec4(c.rgb,c.a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    return { mesh: { geometry: new PlaneGeometry(8, 8).rotateX(-Math.PI / 2), material }, texture: t };
  }, []);

  useEffect(() => {
    const paint = () => {
      const s = useGame.getState(), fx = useFx.getState(), d = texture.image.data as Uint8Array;
      d.fill(0);
      if (s.mode) {
        const last = s.moves[s.cursor - 1];
        if (last) { d[index(last.from)] = 150; d[index(last.to)] = 230; }
        const from = fx.dragging ?? s.selected ?? s.promotion?.from ?? null;
        if (from) {
          d[index(from) + 2] = 255;
          if (useSettings.getState().hints) for (const m of legalTargets(s, from)) d[index(m.to) + 1] = m.captured ? 255 : 128;
        }
        for (const f of [fx.hover, fx.cursor]) if (f && f !== from) d[index(f) + 2] = Math.max(d[index(f) + 2]!, 128);
        const fen = fenAt(s, s.cursor), match = probe(fen);
        if (match.inCheck) { const k = match.kingSquare(turnOf(fen)); if (k) d[index(k) + 3] = 255; }
      }
      texture.needsUpdate = true;
      invalidate();
    };
    paint();
    const off = [useGame.subscribe(paint), useFx.subscribe(paint), useSettings.subscribe((a, b) => { if (a.hints !== b.hints) paint(); })];
    return () => off.forEach((f) => f());
  }, [texture, invalidate]);
  useEffect(() => () => { mesh.geometry.dispose(); mesh.material.dispose(); texture.dispose(); }, [mesh, texture]);

  return <mesh geometry={mesh.geometry} material={mesh.material} position-y={0.003} renderOrder={1} />;
}
