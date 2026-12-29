import { useSettings, type Settings } from '@/store/settings';

const urls = import.meta.glob<string>('../assets/audio/*.mp3', { eager: true, query: '?url', import: 'default' });
const url = (name: string) => urls[`../assets/audio/${name}.mp3`]!;

export type Channel = keyof Settings['volumes'];
const SFX = {
  move: ['move1', 'move2', 'move3', 'move4'], capture: ['capture1', 'capture2'], lift: ['lift'],
  check: ['check'], lowtime: ['lowtime'], start: ['start'], promote: ['promote'], notify: ['notify'], end: ['end'],
} as const;
export type Sound = keyof typeof SFX;
const CHANNEL: Record<Sound, Channel> = { move: 'effects', capture: 'effects', lift: 'effects', promote: 'effects', check: 'alerts', lowtime: 'alerts', start: 'alerts', notify: 'alerts', end: 'alerts' };

/** Duração exata do ciclo (s). Os arquivos trazem 0,25 s de folga periódica em cada ponta. */
const LOOPS = {
  fire: { channel: 'ambience', length: 20, gain: 0.75 },
  wind: { channel: 'ambience', length: 28, gain: 0.6 },
  music: { channel: 'music', length: (32 * 3 * 60) / 69, gain: 1 },
} as const;
type LoopName = keyof typeof LOOPS;

/** Mixagem em quatro canais. Só existe após um gesto do usuário, como exigem os navegadores. */
class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private bus!: Record<Channel, GainNode>;
  private buffers = new Map<string, Promise<AudioBuffer>>();
  private loops = new Map<LoopName, { source: AudioBufferSourceNode; gain: GainNode }>();
  private wanted = new Set<LoopName>();
  private last = -1;

  constructor() {
    const unlock = () => {
      this.start();
      if (this.ctx?.state === 'running') for (const e of ['pointerdown', 'keydown', 'touchend'] as const) removeEventListener(e, unlock);
    };
    for (const e of ['pointerdown', 'keydown', 'touchend'] as const) addEventListener(e, unlock);
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      // Em segundo plano só os alertas importam: silencia ambiente e música.
      const hidden = document.visibilityState === 'hidden';
      for (const c of ['ambience', 'music'] as const) this.ramp(this.bus[c], hidden ? 0 : this.level(c), 0.4);
      if (!hidden && this.ctx.state !== 'running') void this.ctx.resume();
    });
    useSettings.subscribe((s, p) => { if (s.volumes !== p.volumes || s.muted !== p.muted) this.applyVolumes(); });
  }

  private start() {
    if (this.ctx) { if (this.ctx.state !== 'running') void this.ctx.resume(); return; }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = this.ctx = new Ctx({ latencyHint: 'interactive' });
    void ctx.resume();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -9; limiter.ratio.value = 8; limiter.release.value = 0.18;
    this.master = ctx.createGain();
    this.master.connect(limiter).connect(ctx.destination);
    const make = () => { const g = ctx.createGain(); g.gain.value = 0; g.connect(this.master); return g; };
    this.bus = { music: make(), ambience: make(), effects: make(), alerts: make() };
    this.applyVolumes();
    for (const name of ['move1', 'move2', 'move3', 'move4', 'capture1', 'capture2', 'lift', 'check'] as const) void this.load(name);
    for (const l of this.wanted) void this.startLoop(l);
  }

  private level(c: Channel) { return useSettings.getState().volumes[c] ** 1.6; }
  private ramp(node: GainNode, value: number, seconds: number) {
    const now = this.ctx!.currentTime;
    node.gain.cancelScheduledValues(now);
    node.gain.setTargetAtTime(value, now, seconds / 3);
  }
  private applyVolumes() {
    if (!this.ctx) return;
    this.ramp(this.master, useSettings.getState().muted ? 0 : 1, 0.12);
    for (const c of Object.keys(this.bus) as Channel[]) this.ramp(this.bus[c], this.level(c), 0.12);
  }

  private load(name: string): Promise<AudioBuffer> {
    let p = this.buffers.get(name);
    if (!p) {
      p = fetch(url(name)).then((r) => r.arrayBuffer()).then((b) => this.ctx!.decodeAudioData(b));
      p.catch(() => this.buffers.delete(name));
      this.buffers.set(name, p);
    }
    return p;
  }

  play(sound: Sound, gain = 1): void {
    if (!this.ctx || useSettings.getState().muted) return;
    const set = SFX[sound];
    let i = Math.floor(Math.random() * set.length);
    if (set.length > 1 && i === this.last) i = (i + 1) % set.length;
    this.last = i;
    const ctx = this.ctx;
    void this.load(set[i]!).then((buffer) => {
      const src = ctx.createBufferSource(), g = ctx.createGain();
      src.buffer = buffer;
      src.playbackRate.value = CHANNEL[sound] === 'effects' ? 0.965 + Math.random() * 0.07 : 1;
      g.gain.value = gain;
      src.connect(g).connect(this.bus[CHANNEL[sound]]);
      src.start();
    }).catch(() => {});
  }

  setLoop(name: LoopName, on: boolean): void {
    if (on === this.wanted.has(name)) return;
    if (on) { this.wanted.add(name); if (this.ctx) void this.startLoop(name); }
    else {
      this.wanted.delete(name);
      const l = this.loops.get(name);
      if (!l || !this.ctx) return;
      this.loops.delete(name);
      this.ramp(l.gain, 0, 1.8);
      l.source.stop(this.ctx.currentTime + 2.2);
    }
  }
  private async startLoop(name: LoopName) {
    if (this.loops.has(name)) return;
    const { channel, length, gain } = LOOPS[name];
    const buffer = await this.load(name).catch(() => null);
    if (!buffer || !this.wanted.has(name) || this.loops.has(name)) return;
    const ctx = this.ctx!, source = ctx.createBufferSource(), g = ctx.createGain();
    source.buffer = buffer; source.loop = true;
    source.loopStart = 0.15; source.loopEnd = Math.min(0.15 + length, buffer.duration);
    g.gain.value = 0;
    source.connect(g).connect(this.bus[channel]);
    source.start(0, name === 'music' ? 0.2 : 0.15 + Math.random() * length * 0.9);
    this.ramp(g, gain, 3);
    this.loops.set(name, { source, gain: g });
  }
}

export const audio = new AudioEngine();
