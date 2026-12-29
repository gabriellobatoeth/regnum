import {
  Group, InstancedMesh, Matrix4, Mesh, PlaneGeometry, ShaderMaterial, Vector3, InstancedBufferAttribute, DynamicDrawUsage,
  type Material, type Ray, type Vector3Like,
} from 'three';
import type { Color, PieceType } from '@regnum/shared';
import type { PieceState } from '@/game/timeline';
import { contactTexture, type HallAssets } from './assets';
import { TABLE_Y, hitProfile, placeOf, profileOf, type Profile } from './geometry';

interface Actor {
  id: string; type: PieceType; color: Color; square: string | null; where: string; mesh: Mesh; lod: number;
  from: Vector3; to: Vector3; t: number; duration: number; delay: number; arc: number;
  drag: Vector3 | null;
  /** Promoção: troca de forma com a peça recolhida e erguida de novo. */
  morph: { t: number; to: PieceType } | null;
}
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const yawOf = (type: PieceType, color: Color) => (type === 'n' ? Math.PI * 0.84 : 0) + (color === 'b' ? Math.PI : 0);
const RADIUS: Record<PieceType, number> = { p: 0.42, n: 0.5, b: 0.47, r: 0.5, q: 0.52, k: 0.54 };
const MAX = 40;

/** As 32 peças: posição, animação, sombra de contato e teste de toque, fora do ciclo do React. */
export class PieceSet {
  readonly group = new Group();
  private actors = new Map<string, Actor>();
  private blobs: InstancedMesh;
  private lodBase = 1;

  constructor(private assets: HallAssets, private materials: Record<Color, Material>) {
    const g = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    g.setAttribute('aFade', new InstancedBufferAttribute(new Float32Array(MAX), 1).setUsage(DynamicDrawUsage));
    this.blobs = new InstancedMesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: { uMap: { value: contactTexture() } },
      vertexShader: 'attribute float aFade; varying vec2 vUv; varying float vF; void main(){ vUv=uv; vF=aFade; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.); }',
      fragmentShader: 'uniform sampler2D uMap; varying vec2 vUv; varying float vF; void main(){ gl_FragColor=vec4(.012,.009,.007,texture2D(uMap,vUv).a*vF*.72); }',
    }), MAX);
    this.blobs.frustumCulled = false; this.blobs.renderOrder = 2;
    this.group.add(this.blobs);
  }

  setLod(base: number) { this.lodBase = base; }

  private geometry(a: Actor) { return this.assets.pieces[a.type][a.lod as 0 | 1 | 2]; }

  /** Leva as peças ao estado informado. `ms` = duração por distância; 0 posiciona de imediato. */
  sync(states: PieceState[], ms: (distance: number) => number) {
    const seen = new Set<string>();
    for (const s of states) {
      seen.add(s.id);
      const [x, y, z] = placeOf(s), where = s.square ?? `tray${s.tray}`;
      let a = this.actors.get(s.id);
      if (!a) {
        const mesh = new Mesh(this.assets.pieces[s.type][this.lodBase as 0 | 1 | 2], this.materials[s.color]);
        mesh.castShadow = mesh.receiveShadow = true; mesh.layers.enable(1); mesh.name = s.id;
        a = { id: s.id, type: s.type, color: s.color, square: s.square, where, mesh, lod: this.lodBase, from: new Vector3(x, y, z), to: new Vector3(x, y, z), t: 1, duration: 0, delay: 0, arc: 0, drag: null, morph: null };
        mesh.position.set(x, y, z); mesh.rotation.y = yawOf(s.type, s.color);
        this.actors.set(s.id, a); this.group.add(mesh);
        continue;
      }
      if (a.where !== where) {
        const wasTray = !a.square, toTray = !s.square, dragged = a.drag !== null;
        a.from.copy(a.mesh.position); a.to.set(x, y, z); a.drag = null;
        const distance = Math.hypot(a.to.x - a.from.x, a.to.z - a.from.z), base = ms(distance);
        a.t = 0; a.duration = base === 0 ? 0 : dragged ? 120 : toTray || wasTray ? base * 1.35 : base;
        a.delay = toTray && base ? base * 0.42 : 0;
        a.arc = dragged ? 0 : toTray || wasTray ? 1.9 : a.type === 'n' ? 1.75 : 0.16;
        a.square = s.square; a.where = where;
      } else if (a.drag) this.release(s.id);
      if (a.type !== s.type) {
        if (ms(1) === 0) { a.type = s.type; a.morph = null; this.refresh(a); }
        else a.morph = { t: a.t < 1 ? -(a.duration / 1000) : 0, to: s.type };
      }
    }
    for (const [id, a] of this.actors) if (!seen.has(id)) { this.group.remove(a.mesh); this.actors.delete(id); }
  }
  clear() { for (const a of this.actors.values()) this.group.remove(a.mesh); this.actors.clear(); }
  private refresh(a: Actor) { a.mesh.geometry = this.geometry(a); a.mesh.rotation.y = yawOf(a.type, a.color); }

  drag(square: string, point: Vector3Like | null, lift = 0.42) {
    const a = this.at(square);
    if (!a || !point) return;
    (a.drag ??= new Vector3()).set(point.x, lift, point.z);
  }
  /** Solta a peça de volta à casa atual. */
  release(idOrSquare: string) {
    const a = this.actors.get(idOrSquare) ?? this.at(idOrSquare);
    if (!a?.drag) return;
    a.drag = null; a.from.copy(a.mesh.position); a.t = 0; a.duration = 180; a.delay = 0; a.arc = 0;
  }
  private at(square: string) { for (const a of this.actors.values()) if (a.square === square) return a; return null; }

  /** Avança as animações. Devolve se algo se moveu. */
  update(dt: number, camera: Vector3): boolean {
    let moving = false, i = 0;
    const m = new Matrix4(), fade = this.blobs.geometry.getAttribute('aFade') as InstancedBufferAttribute;
    for (const a of this.actors.values()) {
      const p = a.mesh.position;
      if (a.drag) {
        if (p.distanceToSquared(a.drag) > 1e-6) { p.lerp(a.drag, 1 - Math.exp(-dt * 32)); moving = true; }
      } else if (a.t < 1) {
        moving = true;
        if (a.delay > 0) a.delay -= dt * 1000;
        else a.t = a.duration ? Math.min(1, a.t + (dt * 1000) / a.duration) : 1;
        const k = easeInOut(a.t), base = a.from.y + (a.to.y - a.from.y) * k;
        p.set(a.from.x + (a.to.x - a.from.x) * k, base + a.arc * Math.sin(Math.PI * Math.min(1, k * 1.02)) ** (a.arc > 1 ? 0.8 : 0.45), a.from.z + (a.to.z - a.from.z) * k);
        if (a.t >= 1) p.copy(a.to);
      }
      if (a.morph) {
        moving = true;
        a.morph.t += dt;
        const u = a.morph.t / 0.44;
        if (u >= 0.5 && a.type !== a.morph.to) { a.type = a.morph.to; this.refresh(a); }
        const s = u < 0 ? 1 : u < 0.5 ? 1 - easeInOut(u * 2) * 0.96 : 0.04 + easeInOut(Math.min(1, u * 2 - 1)) * 0.96;
        a.mesh.scale.set(0.55 + 0.45 * s, s, 0.55 + 0.45 * s);
        if (u >= 1) { a.morph = null; a.mesh.scale.setScalar(1); }
      }
      // LOD: aproximações da câmera ganham um nível de detalhe.
      const near = p.distanceToSquared(camera) < 100 ? 1 : 0, lod = Math.max(0, this.lodBase - near);
      if (lod !== a.lod) { a.lod = lod; a.mesh.geometry = this.geometry(a); }
      if (i < MAX) {
        const ground = a.square || a.t < 0.5 ? 0 : TABLE_Y, h = Math.max(0, p.y - ground), r = RADIUS[a.type] * 2 * (1 + h * 0.5);
        m.makeScale(r, 1, r).setPosition(p.x, ground + 0.004, p.z);
        this.blobs.setMatrixAt(i, m); fade.setX(i, Math.max(0, 1 - h * 1.5)); i++;
      }
    }
    this.blobs.count = i; this.blobs.instanceMatrix.needsUpdate = true; fade.needsUpdate = true;
    return moving;
  }

  /** Peça atingida pelo raio (em coordenadas do tabuleiro), pela silhueta real e não por uma caixa folgada. */
  pick(ray: Ray): { square: string; color: Color; distance: number } | null {
    let best: { square: string; color: Color; distance: number } | null = null;
    for (const a of this.actors.values()) {
      if (!a.square) continue;
      const t = hitProfile(ray.origin, ray.direction, a.to.x, a.to.z, this.profile(a.type));
      if (t < (best?.distance ?? Infinity)) best = { square: a.square, color: a.color, distance: t };
    }
    return best;
  }
  private profiles = new Map<PieceType, Profile>();
  private profile(type: PieceType) {
    let p = this.profiles.get(type);
    if (!p) this.profiles.set(type, (p = profileOf(this.assets.pieces[type][2].getAttribute('position').array)));
    return p;
  }
  dispose() { this.clear(); this.blobs.geometry.dispose(); (this.blobs.material as Material).dispose(); this.blobs.dispose(); }
}
