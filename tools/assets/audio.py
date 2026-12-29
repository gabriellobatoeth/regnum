"""Identidade sonora do REGNUM, inteiramente sintetizada. Uso: python audio.py <saida>"""
import sys, os, subprocess
import numpy as np
from scipy.signal import fftconvolve, butter, sosfilt

SR = 44100; OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
R = np.random.default_rng(12)
t_ = lambda d: np.arange(int(d * SR)) / SR
def filt(x, kind, f, order=2): return sosfilt(butter(order, f, kind, fs=SR, output='sos'), x, axis=-1)


def impulse_response(dur=1.9, seed=1):
    """Salão de pedra com tecidos: agudos morrem antes dos graves; reflexões iniciais esparsas."""
    r = np.random.default_rng(seed); t = t_(dur); out = []
    for ch in range(2):
        n = r.standard_normal(len(t)); y = np.zeros(len(t))
        for lo, hi, rt in ((60, 300, 1.7), (300, 1200, 1.5), (1200, 4000, .95), (4000, 11000, .45)):
            y += filt(n, 'band', (lo, hi)) * np.exp(-6.9 * t / rt)
        y *= np.clip(t / .035, 0, 1)
        for d, g in zip(r.uniform(.009, .060, 9), r.uniform(.5, 1.5, 9)): y[int(d * SR)] += g * r.choice([-1, 1]) * 2
        out.append(y)
    ir = np.array(out); return ir / np.sqrt((ir ** 2).sum(1, keepdims=True))
IR = impulse_response()


def wet(x, mix, tail=None):
    x = np.atleast_2d(x); x = np.repeat(x, 2, 0) if len(x) == 1 else x
    w = np.array([fftconvolve(x[c], IR[c]) for c in range(2)]); d = np.pad(x, ((0, 0), (0, w.shape[1] - x.shape[1])))
    y = d * (1 - mix * .4) + w * mix
    if tail: n = int(tail * SR); y = y[:, :n]; y[:, -int(.06 * SR):] *= np.linspace(1, 0, int(.06 * SR))
    return y


def write(name, x, peak=.8, rate='128k'):
    x = np.atleast_2d(x); x = x / np.abs(x).max() * peak
    p = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', str(len(x)), '-i', '-', '-c:a', 'libmp3lame', '-b:a', rate, f'{OUT}/{name}.mp3'], stdin=subprocess.PIPE)
    p.communicate(x.T.astype('<f4').tobytes()); print('ok', name, f'{x.shape[1] / SR:.1f}s', flush=True)


# ── Peças sobre mármore: síntese modal ───────────────────────────────────────
def clack(seed, weight=1.0, bright=1.0, dur=.40):
    r = np.random.default_rng(seed); t = t_(dur); y = np.zeros(len(t))
    for f, a, d in ((1320, 1.0, .020), (2070, .75, .015), (2890, .52, .011), (4180, .34, .008), (5900, .20, .006), (7700, .10, .004)):
        f *= r.uniform(.95, 1.06) / weight ** .35
        y += a * bright ** (f / 3000) * np.sin(2 * np.pi * f * t + r.uniform(0, 6)) * np.exp(-t / (d * weight * r.uniform(.85, 1.2)))
    for f, a, d in ((182, .85, .050), (268, .55, .038), (415, .42, .026), (640, .32, .018)):   # corpo do tabuleiro de madeira
        y += a * weight * np.sin(2 * np.pi * f * r.uniform(.97, 1.03) * t) * np.exp(-t / d)
    n = filt(r.standard_normal(len(t)), 'band', (1800, 9000)) * np.exp(-t / .0022) * .9            # contato
    n += filt(r.standard_normal(len(t)), 'band', (300, 1600)) * np.exp(-t / .012) * .35            # feltro
    y = (y + n) * np.clip(t / .0006, 0, 1); return y
def place(*parts, dur):
    y = np.zeros(int(dur * SR))
    for at, x, g in parts: i = int(at * SR); m = min(len(x), len(y) - i); y[i:i + m] += x[:m] * g
    return y
for i in range(4): write(f'move{i + 1}', wet(place((0, clack(20 + i, 1.0 + .06 * i, .8), 1), (.017 + .004 * i, clack(40 + i, .8, .6), .16), dur=.45), .10, .9), .62)
for i in range(2):
    scrape = filt(R.standard_normal(int(.10 * SR)), 'band', (900, 5200)) * np.hanning(int(.10 * SR)) * .10
    write(f'capture{i + 1}', wet(place((0, clack(60 + i, .82, 1.25), .85), (.030, scrape, 1), (.082, clack(70 + i, 1.30, .85), 1.0), (.118, clack(80 + i, .7, .7), .15), dur=.6), .13, 1.1), .80)
write('lift', wet(place((0, filt(R.standard_normal(int(.05 * SR)), 'band', (500, 3000)) * np.hanning(int(.05 * SR)), .5), (.004, clack(90, .7, .4), .10), dur=.15), .08, .4), .16)


# ── Cordas: Karplus-Strong com decaimento por frequência e ponto de ataque ───
def pluck(f, dur, bright=.5, seed=0, pos=.18):
    r = np.random.default_rng(seed + int(f * 10)); N = SR / f; n = int(N); frac = N - n
    e = r.uniform(-1, 1, n); e = np.convolve(np.r_[e, e, e], np.ones(k := max(1, int(5 - bright * 4))) / k, 'same')[n:2 * n]
    e -= np.roll(e, max(1, int(pos * n))) * .9
    L = int(dur * SR); y = np.zeros(L + n + 2); y[:n] = e
    damp = .9965 if f < 200 else .9950 if f < 400 else .9925
    i = n
    while i < L:                                  # vetorizado por período
        m = min(n - 1, L - i); a = y[i - n:i - n + m]; b = y[i - n - 1:i - n - 1 + m] if i > n else np.r_[0, y[:m - 1]]
        s = .5 + .5 * (.30 + .35 * bright); y[i:i + m] = damp * (s * a + (1 - s) * ((1 - frac) * b + frac * a) + 0); i += m
    y = y[:L]; body = filt(y, 'band', (90, 420)) * .55 + filt(y, 'band', (420, 900)) * .25
    return (y * .8 + body) * np.clip(np.arange(L) / 60, 0, 1) * np.exp(-t_(dur) * .8)[:L]
def bow(f, dur, seed=0):
    t = t_(dur); r = np.random.default_rng(seed); vib = 1 + .0028 * np.sin(2 * np.pi * 4.7 * t + r.uniform(0, 6)) * np.clip((t - .8) / 1.2, 0, 1)
    ph = 2 * np.pi * np.cumsum(f * vib) / SR; y = sum(np.sin(k * ph + r.uniform(0, 6)) / k ** 1.25 * (1 if k * f < 5200 else 0) for k in range(1, 18))
    y += filt(r.standard_normal(len(t)), 'band', (1500, 4500)) * .05
    env = np.clip(t / 1.1, 0, 1) ** 1.4 * np.clip((dur - t) / 1.3, 0, 1) ** 1.2 * (1 + .06 * np.sin(2 * np.pi * .31 * t))
    return filt(y, 'low', 2100) * env
N = lambda s: 440 * 2 ** (({'C': -9, 'D': -7, 'E': -5, 'F': -4, 'G': -2, 'A': 0, 'B': 2}[s[0]] + (1 if '#' in s else -1 if 'b' in s else 0)) / 12 + int(s[-1]) - 4)
def bell(f, dur, g=1.0):
    t = t_(dur); return g * sum(a * np.sin(2 * np.pi * f * m * t) * np.exp(-t / (dur * d)) for m, a, d in ((.5, .35, .34), (1, 1, .26), (1.19, .45, .18), (1.5, .35, .15), (2, .5, .11), (2.74, .25, .07), (3.76, .13, .05))) * np.clip(t / .003, 0, 1)
write('check', wet(place((0, pluck(N('D4'), 1.2, .45), .8), (.105, pluck(N('A4'), 1.4, .45), .8), (.0, bell(N('D5'), 1.2), .035), dur=1.5), .22, 2.0), .34)
write('lowtime', wet(place((0, clack(101, .62, .5), .9), (.16, clack(102, .55, .5), .7), dur=.4), .10, .7), .40)
write('start', wet(place((0, pluck(N('D3'), 2.2, .4), .9), (.09, pluck(N('A3'), 2.2, .4), .7), (.18, pluck(N('D4'), 2.2, .4), .7), dur=2.4), .26, 3.2), .42)
write('promote', wet(place(*[(i * .075, pluck(N(n), 1.5, .5), .7) for i, n in enumerate(('D4', 'F4', 'A4', 'D5'))], dur=1.9), .24, 2.6), .38)
write('notify', wet(place((0, pluck(N('A4'), .9, .35), .7), dur=1.0), .2, 1.4), .24)
end = place((0, bell(N('D3'), 5.0), .30), *[(.05 + i * .10, pluck(N(n), 3.6, .42), .75) for i, n in enumerate(('D3', 'A3', 'D4', 'F4', 'A4'))], (.9, bow(N('D3'), 4.2, 3), .055), (.9, bow(N('A3'), 4.2, 4), .045), dur=5.4)
write('end', wet(end, .28, 6.6), .55)


# ── Ambiências em laço contínuo ──────────────────────────────────────────────
def periodic_noise(L, shape, seed):
    r = np.random.default_rng(seed); X = np.fft.rfft(r.standard_normal(L)); f = np.fft.rfftfreq(L, 1 / SR); y = np.fft.irfft(X * shape(np.maximum(f, 1)), L); return y / y.std()
def lfo(L, seed, k=9, floor=.3):
    r = np.random.default_rng(seed); t = np.arange(L) / L; y = sum(np.sin(2 * np.pi * (i * t + r.random())) / i ** .7 for i in range(1, k)); y = (y - y.min()) / np.ptp(y); return floor + (1 - floor) * y
def loop(name, x, peak, rate):
    """Sinal periódico com folga nas pontas: qualquer janela de duração L é um laço perfeito, apesar do atraso do codec."""
    pad = int(.25 * SR); write(name, np.c_[x[:, -pad:], x, x[:, :pad]], peak, rate)
L = 20 * SR
fire = np.array([periodic_noise(L, lambda f: (f / 90) / (1 + (f / 90) ** 2) ** 1.25, 200 + c) * .30 * lfo(L, 210 + c, 14, .55) + periodic_noise(L, lambda f: np.exp(-((np.log(f) - np.log(900)) / .9) ** 2), 220 + c) * .030 * lfo(L, 230 + c, 30, .2) for c in range(2)])
for _ in range(430):
    i = R.integers(L); a = R.pareto(1.9) * .20; d = R.uniform(.0008, .006); n = int(d * 9 * SR); f = R.uniform(900, 6500)
    c = filt(R.standard_normal(n), 'band', (f * .6, min(f * 1.6, 15000))) * np.exp(-np.arange(n) / SR / d) * min(a, 2.2); pan = R.uniform(.25, .75); idx = (i + np.arange(n)) % L
    fire[0, idx] += c * (1 - pan); fire[1, idx] += c * pan
loop('fire', fire, .55, '96k')
L = 28 * SR
wind = np.zeros((2, L))
for c in range(2):
    for fc, g, s in ((210, .8, 1), (430, .45, 2), (760, .16, 3)): wind[c] += periodic_noise(L, lambda f, fc=fc: np.exp(-((np.log(f) - np.log(fc)) / .20) ** 2), 300 + 10 * s + c) * g * lfo(L, 330 + s, 7, .05) ** 2
    wind[c] += periodic_noise(L, lambda f: 1 / (1 + (f / 70) ** 2), 390 + c) * .16                          # respiro grave do salão
loop('wind', wind, .40, '80k')

# ── Trilha original: "Câmara do Rei", para alaúde e violas, ré dórico, 3/4 ───
beat = 60 / 69; bars = 32; L = int(bars * 3 * beat * SR); mus = np.zeros((2, L))
def put(at, x, g, pan):
    idx = (int(at * beat * SR) + np.arange(len(x))) % L; mus[0, idx] += x * g * np.cos(pan * np.pi / 2); mus[1, idx] += x * g * np.sin(pan * np.pi / 2)
A1 = 'A4:1 G4:.5 F4:.5 E4:1|F4:1.5 E4:.5 D4:1|C4:1 D4:.5 E4:.5 F4:1|E4:2 A3:1|D4:1 E4:.5 F4:.5 G4:1|A4:1.5 B4:.5 A4:1|G4:.5 F4:.5 E4:1 C4:1|D4:3'
B1 = 'D5:1.5 C5:.5 B4:1|A4:1 B4:.5 C5:.5 A4:1|G4:1.5 A4:.5 F4:1|E4:2 E4:1|F4:1 G4:.5 A4:.5 B4:1|C5:1.5 B4:.5 A4:1|G4:.5 A4:.5 F4:.5 E4:.5 C4:1|D4:3'
harm = ['D3 A3 F4', 'D3 A3 D4', 'C3 G3 E4', 'A2 E3 C4', 'D3 A3 F4', 'F3 C4 A4', 'C3 G3 E4', 'D3 A3 D4'], ['G2 D3 B3', 'A2 E3 C4', 'G2 D3 B3', 'C3 G3 C4', 'D3 A3 F4', 'F3 C4 A3', 'C3 G3 E4', 'D3 A3 D4']
for sec, (mel, h) in enumerate(((A1, harm[0]), (A1, harm[0]), (B1, harm[1]), (A1, harm[0]))):
    for b, (m, ch) in enumerate(zip(mel.split('|'), h)):
        at = (sec * 8 + b) * 3; notes = ch.split()
        put(at, pluck(N(notes[0]), 3.4, .30, 1), .85, .42)
        for k, (o, n) in enumerate(((1, notes[1]), (1.5, notes[2]), (2, notes[1])) if (b + sec) % 2 == 0 else ((1, notes[2]), (2, notes[1]))): put(at + o + R.normal() * .012, pluck(N(n), 2.2, .28, 2), .36, .36)
        if sec:
            pos = 0
            for tok in m.split():
                n, d = tok.split(':'); put(at + pos + R.normal() * .010, pluck(N(n), 2.8, .52, 3), .74 * (1 + .1 * R.normal()), .60)
                if sec == 3 and float(d) >= 2: put(at + pos + .06, pluck(N(n) * 1.5, 2.2, .4, 5), .20, .64)
                pos += float(d)
        if b % 2 == 0:
            dur = 6 * beat + 1.6
            put(at - .3, bow(N(notes[0]), dur, sec * 10 + b), .070, .22)
            if sec >= 1: put(at - .1, bow(N(notes[1]), dur, sec * 10 + b + 5), .046, .78)
            if sec >= 2: put(at + .2, bow(N(notes[2]), dur, sec * 10 + b + 7), .030, .30)
w = np.array([fftconvolve(np.r_[mus[c][-len(IR[0]):], mus[c]], IR[c])[len(IR[0]):len(IR[0]) + L] for c in range(2)])
loop('music', mus * .85 + w * .30, .70, '128k')
