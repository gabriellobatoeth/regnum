"""Texturas PBR procedurais e ladrilháveis do REGNUM (numpy). Todas originais.

Cada material gera: *_color (sRGB), *_normal (OpenGL, +Y) e *_orm (R=AO, G=roughness, B=metalness).
Uso: python textures.py <saida> [material ...]
"""
import sys, os
import numpy as np
from scipy import ndimage as ndi
from PIL import Image

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)


def rng(seed): return np.random.default_rng(seed)


def fbm(n, seed, beta=2.0, lo=1, hi=None, aniso=(1, 1)):
    """Ruído fractal periódico por síntese espectral, normalizado para média 0 e desvio 1."""
    g = rng(seed).standard_normal((n, n))
    fy = np.fft.fftfreq(n)[:, None] * n * aniso[1]
    fx = np.fft.rfftfreq(n)[None, :] * n * aniso[0]
    f = np.hypot(fx, fy)
    amp = np.where(f > 0, np.maximum(f, 1e-6) ** (-beta / 2), 0)
    amp *= f >= lo
    if hi: amp *= np.exp(-(f / hi) ** 2)
    x = np.fft.irfft2(np.fft.rfft2(g) * amp, s=(n, n))
    return (x - x.mean()) / x.std()


def warp(img, dx, dy):
    n = img.shape[0]
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    return ndi.map_coordinates(img, [(yy + dy) % n, (xx + dx) % n], order=1, mode='wrap')


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    a, b = np.asarray(a, float), np.asarray(b, float)
    return a + (b - a) * t[..., None]


def hexc(h): return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def normal_from_height(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * strength
    nz = 1 / np.sqrt(dx * dx + dy * dy + 1)
    return np.stack([-dx * nz, dy * nz, nz], -1) * 0.5 + 0.5


def ao_from_height(h, radius=12, k=1.6):
    blur = ndi.gaussian_filter(h, radius, mode='wrap')
    return np.clip(1 - np.maximum(blur - h, 0) * k, 0, 1)


def save(name, color, height, rough, strength, ao=None, metal=0.0, size=None, q=88):
    n = color.shape[0]
    ao = np.ones((n, n)) if ao is None else ao
    orm = np.stack([ao, np.clip(rough, 0.02, 1), np.broadcast_to(metal, (n, n))], -1)
    for suffix, arr in (('color', color), ('normal', normal_from_height(height, strength)), ('orm', orm)):
        im = Image.fromarray((np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8))
        if size and size != n: im = im.resize((size, size), Image.LANCZOS)
        im.save(f'{OUT}/{name}_{suffix}.webp', quality=q if suffix == 'color' else 90, method=5)
    print('ok', name, flush=True)


# ── Mármores do tabuleiro ────────────────────────────────────────────────────

def ridged_veins(n, seed, k, amp, width, octave=0.35):
    """Veios longos: cruzamentos de zero de ondas planas (vetor de onda inteiro, logo ladrilhável) distorcidas por fBm."""
    yy, xx = np.mgrid[0:n, 0:n] / n
    f = np.sin(2 * np.pi * (k[0] * xx + k[1] * yy) + amp * fbm(n, seed, 3.4, lo=1, hi=30) + amp * octave * 0.4 * fbm(n, seed + 1, 2.2, lo=8, hi=260))
    g = np.hypot(np.roll(f, -1, 0) - np.roll(f, 1, 0), np.roll(f, -1, 1) - np.roll(f, 1, 1)) / 2 + 2e-3
    w = width * np.exp(0.55 * fbm(n, seed + 2, 2.4, lo=3, hi=60))  # espessura varia ao longo do veio
    return np.exp(-(np.abs(f) / g / w) ** 1.3)


def marble_ivory():
    n = 2048
    cloud = fbm(n, 11, 2.6, lo=1, hi=60)
    cloud2 = fbm(n, 12, 2.2, lo=3, hi=200)
    presence = smooth(-0.1, 1.5, fbm(n, 13, 2.8, lo=1, hi=8))
    v1 = ridged_veins(n, 21, (1, 2), 2.6, 4.0) * presence
    v2 = ridged_veins(n, 31, (4, 3), 4.2, 1.7) * smooth(0.0, 1.7, fbm(n, 14, 2.8, lo=2, hi=12))
    halo = ndi.gaussian_filter(v1, 16, mode='wrap') * 2.0
    c = mix(hexc('#e6dcc8'), hexc('#f2ebdc'), smooth(-1.6, 1.6, cloud))
    c = mix(c, hexc('#d6c8ae'), np.clip(smooth(0.2, 2.4, cloud2) * 0.32, 0, 1))
    c = mix(c, hexc('#bfae92'), np.clip(halo * 0.36, 0, 0.5))
    c = mix(c, hexc('#94805f'), np.clip(v1 * 0.5, 0, 1))
    c = mix(c, hexc('#a8977b'), np.clip(v2 * 0.42, 0, 1))
    c *= (1 + fbm(n, 15, 0.6, lo=100) * 0.006)[..., None]
    h = -v1 * 0.5 - v2 * 0.3 + fbm(n, 16, 1.0, lo=60) * 0.10
    r = 0.27 + cloud2 * 0.022 + v1 * 0.12 + fbm(n, 17, 1.4, lo=8) * 0.018
    save('marble_ivory', c, h, r, 0.5)


def marble_nero():
    n = 2048
    cloud = fbm(n, 41, 2.6, lo=1, hi=80)
    presence = smooth(0.0, 1.3, fbm(n, 42, 2.8, lo=1, hi=6))
    v1 = ridged_veins(n, 51, (2, -1), 3.0, 3.2) * presence
    v2 = ridged_veins(n, 61, (3, 4), 4.4, 1.5) * smooth(0.2, 1.6, fbm(n, 43, 2.6, lo=2, hi=14))
    v3 = ridged_veins(n, 71, (-6, 5), 5.5, 1.1) * smooth(0.5, 2.0, fbm(n, 44, 2.6, lo=2, hi=18))
    c = mix(hexc('#131315'), hexc('#1f1f21'), smooth(-1.8, 1.8, cloud))
    c = mix(c, hexc('#6f6a62'), np.clip(ndi.gaussian_filter(v1, 5, mode='wrap') * 0.35, 0, 1))
    c = mix(c, hexc('#cfc7b8'), np.clip(v1 * 0.62, 0, 1))
    c = mix(c, hexc('#a59d90'), np.clip(v2 * 0.46, 0, 1))
    c = mix(c, hexc('#7d766c'), np.clip(v3 * 0.34, 0, 1))
    h = -v1 * 0.4 + fbm(n, 45, 1.0, lo=60) * 0.10
    r = 0.24 + cloud * 0.018 + v1 * 0.14 + fbm(n, 46, 1.4, lo=8) * 0.02
    save('marble_nero', c, h, r, 0.5)


# ── Madeiras ─────────────────────────────────────────────────────────────────

def wood(name, seed, dark, mid, light, n=2048, planks=0, rough=0.42, wear=0.0, pores=1.0, figure=0.8, count=14):
    """Veio ao longo de X: anéis de crescimento cortados em plano, poros e raios medulares."""
    yy, xx = np.mgrid[0:n, 0:n] / n
    flow = fbm(n, seed, 3.2, lo=1, hi=14, aniso=(3.2, 1))
    fine = fbm(n, seed + 1, 2.4, lo=2, hi=90, aniso=(9, 1))
    offs = np.zeros((n, n)); tone = np.zeros((n, n)); seam = np.zeros((n, n))
    if planks:
        r = rng(seed + 9)
        edges = np.linspace(0, 1, planks + 1)
        for i in range(planks):
            m = (yy >= edges[i]) & (yy < edges[i + 1])
            cut = r.random()
            half = ((xx - cut) % 1) > 0.5 + r.random() * 0.12
            offs[m] = np.where(half, r.random(), r.random())[m] * 7
            tone[m] = np.where(half, r.normal(), r.normal())[m]
            d = np.minimum(np.abs(yy - edges[i]), np.abs(yy - edges[i + 1]))
            seam = np.maximum(seam, np.exp(-(d * n / 3.0) ** 2) * m)
        # emendas de topo
        gx = np.abs(np.diff(offs, axis=1, prepend=offs[:, -1:])) > 1e-6
        seam = np.maximum(seam, ndi.gaussian_filter(gx.astype(float), 1.4, mode='wrap') * 3)
    rings = np.sin(2 * np.pi * (count * (yy + offs) + flow * figure + fine * 0.14))
    rings = np.sign(rings) * np.abs(rings) ** 0.7
    late = smooth(0.25, 1.0, rings)
    pore = fbm(n, seed + 2, 0.5, lo=30, aniso=(22, 1))
    pore = smooth(1.35, 2.6, pore) * (0.45 + 0.55 * (1 - late)) * pores
    ray = fbm(n, seed + 3, 1.2, lo=20, aniso=(5, 1))
    t = np.clip(0.5 + 0.24 * rings + 0.16 * fine + 0.05 * ray + tone * 0.13, 0, 1)
    c = np.where((t < 0.5)[..., None], mix(hexc(dark), hexc(mid), t * 2), mix(hexc(mid), hexc(light), t * 2 - 1))
    c = c * (1 - 0.55 * pore)[..., None]
    c = c * (1 - 0.82 * np.clip(seam, 0, 1))[..., None]
    scratch = smooth(1.7, 3.2, fbm(n, seed + 5, 0.8, lo=40, aniso=(1, 14))) * wear
    h = -pore * 1.0 - late * 0.12 - np.clip(seam, 0, 1) * 1.1 - scratch * 0.4 + ray * 0.05
    r = rough + pore * 0.25 + 0.05 * fine + 0.10 * np.clip(seam, 0, 1) + fbm(n, seed + 6, 2.4, lo=1, hi=20) * 0.035 + scratch * 0.12
    save(name, c, h, r, 1.6, ao=ao_from_height(h, 6, 0.25))


# ── Pedra ────────────────────────────────────────────────────────────────────

def ashlar(name, seed, rows, base_cols, tints, mortar, n=2048, groove=0.011, bevel=0.018, strength=9.0, rough=0.82, relief=1.0):
    """Cantaria: blocos de comprimento irregular, arestas gastas, argamassa recuada e tom próprio por bloco."""
    r = rng(seed)
    yy, xx = np.mgrid[0:n, 0:n] / n
    wx = fbm(n, seed + 1, 2.6, lo=3, hi=60) * 0.0028
    wy = fbm(n, seed + 2, 2.6, lo=3, hi=60) * 0.0028
    y = (yy + wy) % 1; x = (xx + wx) % 1
    hts = r.uniform(0.85, 1.18, rows); hts /= hts.sum()
    ye = np.concatenate([[0], np.cumsum(hts)])
    row = np.clip(np.searchsorted(ye, y, side='right') - 1, 0, rows - 1)
    dist = np.full((n, n), 9.0); bid = np.zeros((n, n), int); nb = 0
    for i in range(rows):
        cols = base_cols + int(r.integers(0, 2))
        w = r.uniform(0.7, 1.35, cols); w /= w.sum()
        xe = np.concatenate([[0], np.cumsum(w)]); off = r.random()
        m = row == i
        xs = (x[m] + off) % 1
        ci = np.clip(np.searchsorted(xe, xs, side='right') - 1, 0, cols - 1)
        dx = np.minimum(xs - xe[ci], xe[ci + 1] - xs)
        dy = np.minimum(y[m] - ye[i], ye[i + 1] - y[m])
        # canto arredondado
        rad = 0.014
        ex, ey = np.maximum(rad - dx, 0), np.maximum(rad - dy, 0)
        dist[m] = np.where((dx < rad) & (dy < rad), rad - np.hypot(ex, ey), np.minimum(dx, dy))
        bid[m] = nb + ci; nb += cols
    chip = fbm(n, seed + 3, 2.2, lo=6, hi=220)
    dist = dist + chip * 0.0016
    face = smooth(groove * 0.5, groove * 0.5 + bevel, dist)
    solid = smooth(groove * 0.35, groove * 0.75, dist)
    tone, tilt_x, tilt_y, lift = r.normal(size=nb), r.normal(size=nb), r.normal(size=nb), r.normal(size=nb)
    pick = r.random(nb)
    grain = fbm(n, seed + 4, 1.5, lo=10)
    broad = fbm(n, seed + 5, 2.6, lo=2, hi=40)
    pits = smooth(1.5, 2.9, fbm(n, seed + 6, 1.7, lo=26))
    chisel = fbm(n, seed + 7, 1.0, lo=30, hi=160, aniso=(1, 3))
    c = mix(hexc(tints[0]), hexc(tints[1]), np.clip(pick[bid] * 0.75 + 0.12 * broad + 0.12, 0, 1))
    c = mix(c, hexc(tints[2]), smooth(0.6, 2.4, broad + 0.5 * tone[bid]) * 0.5)
    c = c * (1 + tone[bid] * 0.055 + grain * 0.045 - pits * 0.28)[..., None]
    c = c * solid[..., None] + (hexc(mortar) * (1 + grain * 0.07)[..., None]) * (1 - solid)[..., None]
    grime = 1 - 0.20 * np.exp(-np.maximum(dist, 0) / 0.012)
    c = c * grime[..., None]
    h = face * 1.0 + solid * (0.10 * lift[bid] + 0.09 * broad + 0.030 * grain - 0.24 * pits + 0.016 * chisel) * relief + (1 - solid) * 0.03 * grain
    rr = rough + 0.04 * grain * 0.5 + 0.06 * pits + (1 - solid) * 0.1
    save(name, c, h, rr, strength, ao=ao_from_height(h, 14, 0.42), q=84)


def carved_stone():
    """Pedra lisa lavrada para arcos, colunas e lareira."""
    n = 1024
    b = fbm(n, 301, 2.6, lo=1, hi=30); g = fbm(n, 302, 1.3, lo=8); p = smooth(1.5, 3.0, fbm(n, 303, 1.7, lo=18))
    c = mix(hexc('#8d8170'), hexc('#b0a48f'), smooth(-1.7, 1.7, b)) * (1 + 0.045 * g - 0.3 * p)[..., None]
    save('stone_carved', c, 0.35 * b * 0.2 + 0.05 * g - 0.45 * p, 0.78 + 0.03 * g, 5.0, ao=1 - 0.4 * p, q=84)


# ── Tecidos, couro e metal ───────────────────────────────────────────────────

def velvet():
    n = 1024
    pile = fbm(n, 401, 0.8, lo=40); crush = fbm(n, 402, 2.4, lo=2, hi=40, aniso=(2.5, 1))
    c = mix(hexc('#3c141d'), hexc('#5c2230'), smooth(-1.8, 1.8, crush)) * (1 + 0.07 * pile)[..., None]
    save('velvet', c, 0.2 * pile + 0.15 * crush, 0.86 - 0.03 * crush, 1.0, q=80)


def leather():
    n = 1024
    pts = rng(501).random((1500, 2)) * n
    t = np.concatenate([pts + [i * n, j * n] for i in (-1, 0, 1) for j in (-1, 0, 1)])
    from scipy.spatial import cKDTree
    yy, xx = np.mgrid[0:n, 0:n]
    d = cKDTree(t).query(np.stack([yy + 5 * fbm(n, 502, 2, lo=4, hi=50), xx + 5 * fbm(n, 503, 2, lo=4, hi=50)], -1).reshape(-1, 2), k=2)[0]
    cell = np.clip((d[:, 1] - d[:, 0]).reshape(n, n) / 9, 0, 1)
    broad = fbm(n, 504, 2.4, lo=1, hi=20)
    v = np.clip(0.62 + 0.10 * broad + 0.24 * cell, 0, 1)
    save('leather', np.repeat(v[..., None], 3, -1), cell ** 0.6 + 0.05 * broad, 0.56 + 0.05 * broad - 0.1 * cell, 2.2, q=80)


def metal():
    """Latão envelhecido: pátina nas depressões, desgaste claro e micro-riscos."""
    n = 1024
    pat = fbm(n, 601, 2.3, lo=2, hi=120); fine = fbm(n, 602, 1.0, lo=30)
    s = smooth(1.6, 3.0, fbm(n, 603, 0.8, lo=30, aniso=(16, 1))) + smooth(1.6, 3.0, fbm(n, 604, 0.8, lo=30, aniso=(1, 16)))
    p = smooth(-0.2, 1.8, pat)
    c = mix(hexc('#d2ae70'), hexc('#7d5f35'), p * 0.75) * (1 + 0.03 * fine)[..., None]
    save('brass', c, 0.06 * fine - 0.1 * p - 0.12 * s, 0.30 + 0.26 * p + 0.03 * fine + 0.06 * s, 1.4, metal=1.0, q=84)


JOBS = {
    'marble_ivory': marble_ivory,
    'marble_nero': marble_nero,
    'walnut': lambda: wood('walnut', 81, '#1d120d', '#3a251a', '#5f402a', rough=0.40),
    'oak_floor': lambda: wood('oak_floor', 101, '#2c1d12', '#533a24', '#7a5a39', planks=8, rough=0.46, wear=1.0),
    'stone_wall': lambda: ashlar('stone_wall', 201, 9, 4, ('#8c8070', '#a89b86', '#74695a'), '#857a69', groove=.0065, bevel=.012, strength=6.0),
    'stone_carved': carved_stone,
    'velvet': velvet, 'leather': leather, 'brass': metal,
}
if __name__ == '__main__':
    for k in (sys.argv[2:] or JOBS): JOBS[k]()
