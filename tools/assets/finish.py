"""Finaliza a iluminação assada: remove ruído dos lightmaps, codifica em sRGB com fator de escala e funde os panoramas.

Uso: python finish.py <pasta_do_salao> <saida>
"""
import sys, json
import numpy as np
from PIL import Image
from scipy import ndimage as nd

SRC, OUT = sys.argv[1:3]


def denoise(a, r=2, eps=.02):
    """Filtro guiado (auto-guiado) em log: preserva sombras de contato e elimina granulação."""
    l = np.log1p(a * 8); box = lambda x: nd.uniform_filter(x, (2 * r + 1, 2 * r + 1, 1))
    g = l.mean(-1, keepdims=True); m = box(l); mg = box(g); cov = box(l * g) - m * mg; var = box(g * g) - mg * mg
    k = cov / (var + eps ** 2 * 4); b = m - k * mg
    return np.expm1(np.maximum(0, box(k) * g + box(b))) / 8


meta = {}
for kind in ('day', 'fire'):
    a = np.load(f'{SRC}/lm_{kind}.npy')[..., :3].astype(np.float32); a = np.nan_to_num(np.maximum(a, 0))
    mask = a.sum(-1) > 1e-5
    # vaza-lume: texels mortos (dentro de objetos) recebem o vizinho iluminado mais próximo
    if (~mask).any(): idx = nd.distance_transform_edt(~mask, return_distances=False, return_indices=True); a = a[idx[0], idx[1]]
    a = denoise(denoise(a, 2), 3, .015)
    # acima de 3 o ACES já satura: preserva a precisão nas sombras
    scale = min(3.0, float(np.percentile(a.max(-1), 99.7))); x = np.clip(a / scale, 0, 1)
    s = np.where(x <= .0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - .055)
    im = Image.fromarray((s * 255 + .5).astype(np.uint8)); meta[kind] = round(scale, 4)
    im.save(f'{OUT}/lm_{kind}_2k.webp', quality=88, method=6); im.resize((1024, 1024), Image.LANCZOS).save(f'{OUT}/lm_{kind}_1k.webp', quality=88, method=6)
    print(kind, 'escala', scale, 'média', a.mean((0, 1)))


def read_hdr(p):
    d = open(p, 'rb').read(); i = d.index(b'\n\n') + 2; j = d.index(b'\n', i); _, h, _, w = d[i:j].split(); h, w = int(h), int(w); p = j + 1
    out = np.empty((h, w, 4), np.uint8)
    for y in range(h):
        assert d[p] == 2 and d[p + 1] == 2; p += 4
        for c in range(4):
            x = 0
            while x < w:
                n = d[p]; p += 1
                if n > 128: out[y, x:x + n - 128, c] = d[p]; p += 1; x += n - 128
                else: out[y, x:x + n, c] = np.frombuffer(d, np.uint8, n, p); p += n; x += n
    return out[..., :3].astype(np.float32) * np.exp2(out[..., 3:].astype(np.float32) - 136)


def write_hdr(p, a):
    m = a.max(-1); e = np.where(m > 1e-9, np.floor(np.log2(np.maximum(m, 1e-9))) + 1, 0); s = np.where(m > 1e-9, np.exp2(8 - e), 0)
    px = np.concatenate([np.clip(a * s[..., None], 0, 255), np.where(m > 1e-9, e + 128, 0)[..., None]], -1).astype(np.uint8); h, w = m.shape
    f = open(p, 'wb'); f.write(b'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n' + f'-Y {h} +X {w}\n'.encode())
    for y in range(h):
        f.write(bytes([2, 2, w >> 8, w & 255]))
        for c in range(4):
            r = px[y, :, c]; x = 0
            while x < w:
                n = 1
                while x + n < w and n < 127 and r[x + n] == r[x]: n += 1
                if n > 2: f.write(bytes([128 + n, r[x]])); x += n; continue
                n = 1
                while x + n < w and n < 127 and not (x + n + 2 < w and r[x + n] == r[x + n + 1] == r[x + n + 2]): n += 1
                f.write(bytes([n]) + r[x:x + n].tobytes()); x += n


env = read_hdr(f'{SRC}/env_day.hdr') + read_hdr(f'{SRC}/env_fire.hdr')
# o centro do panorama aponta para a lareira (−z); o three.js espera +x no centro
env = np.roll(env.reshape(256, 2, 512, 2, 3).mean((1, 3)), -128, axis=1); write_hdr(f'{OUT}/hall.hdr', env); print('env média', env.mean((0, 1)), 'máx', env.max())
json.dump(meta, open(f'{OUT}/lightmaps.json', 'w'))
