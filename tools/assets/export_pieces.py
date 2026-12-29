"""Empacota as peças esculpidas em um único GLB (nós <peça>_L0..L2) e gera as silhuetas vetoriais do modo 2D."""
import sys, json, struct
import numpy as np
from shapely.geometry import Polygon
from shapely.ops import unary_union

SRC, OUT, SVG = sys.argv[1:4]
NAMES = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king']
gltf = dict(asset=dict(version='2.0', generator='REGNUM tools/assets'), scene=0, scenes=[dict(nodes=[])], nodes=[], meshes=[], accessors=[], bufferViews=[], buffers=[], materials=[dict(name='piece')])
blob = bytearray()


def acc(a, target, typ, norm=False):
    comp = {np.dtype('float32'): 5126, np.dtype('uint16'): 5123, np.dtype('uint8'): 5121}[a.dtype]
    while len(blob) % 4: blob.append(0)
    gltf['bufferViews'].append(dict(buffer=0, byteOffset=len(blob), byteLength=a.nbytes, target=target)); blob.extend(a.tobytes())
    d = dict(bufferView=len(gltf['bufferViews']) - 1, componentType=comp, count=len(a) if typ != 'SCALAR' else a.size, type=typ)
    if norm: d['normalized'] = True
    if typ == 'VEC3': d['min'], d['max'] = a.min(0).tolist(), a.max(0).tolist()
    gltf['accessors'].append(d); return len(gltf['accessors']) - 1


paths = {}
for n in NAMES:
    z = np.load(f'{SRC}/{n}.npz')
    for l in range(3):
        V, N, C, I = (z[f'{k}{l}'] for k in 'VNCI')
        if l == 0: h0 = V[:, 1].max()
        col = (np.clip(np.c_[C, np.ones(len(C))], 0, 1) * 255 + .5).astype(np.uint8)
        prim = dict(attributes=dict(POSITION=acc(V.astype(np.float32), 34962, 'VEC3'), NORMAL=acc(N.astype(np.float32), 34962, 'VEC3'), COLOR_0=acc(col, 34962, 'VEC4', True)),
                    indices=acc(I.astype(np.uint16).ravel(), 34963, 'SCALAR'), material=0)
        gltf['meshes'].append(dict(name=f'{n}_L{l}', primitives=[prim])); gltf['nodes'].append(dict(name=f'{n}_L{l}', mesh=len(gltf['meshes']) - 1)); gltf['scenes'][0]['nodes'].append(len(gltf['nodes']) - 1)
    # Silhueta: projeção ortográfica do modelo, com as partes metálicas como linhas internas
    V, C, I = z['V1'], z['C1'], z['I1']
    def outline(mask, grow, tol):
        T = V[I[mask]][:, :, :2]; e, g = T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]; ar = np.abs(e[:, 0] * g[:, 1] - e[:, 1] * g[:, 0])
        g = unary_union([Polygon(t).buffer(grow, quad_segs=1) for t in T[ar > 1e-7]]).buffer(-grow * .9)
        g = g.buffer(.012).buffer(-.022).buffer(.010) if tol > .003 else g.buffer(.004).buffer(-.004)
        return g.simplify(tol)
    metal = C[I[:, 0], 1] > .5
    body = outline(np.ones(len(I), bool), .002, .0032); trim = outline(metal, .0025, .0025)
    k = 88 / 1.93 if n != 'pawn' else 88 / 1.75; k = k * (1.22 if n in ('knight', 'rook') else 1.12 if n == 'bishop' else 1.24 if n == 'pawn' else 1.0)
    kx = k * dict(pawn=1.12, knight=1.16, bishop=1.34, rook=1.12, queen=1.36, king=1.38)[n]  # mais corpo para leitura em telas pequenas
    ox = (V[:, 0].min() + V[:, 0].max()) / 2 if n == 'knight' else 0
    def d(g):
        out = []
        for p in (g.geoms if hasattr(g, 'geoms') else [g]):
            if p.is_empty or p.area < 2e-4: continue
            for r in [p.exterior, *[h for h in p.interiors if Polygon(h).area > 3e-4]]:
                out.append('M' + 'L'.join(f'{50 + (x - ox) * kx:.1f} {94 - y * k:.1f}' for x, y in r.coords[:-1]) + 'Z')
        return ''.join(out)
    paths[n] = dict(body=d(body), trim=d(trim))

gltf['buffers'] = [dict(byteLength=len(blob))]
while len(blob) % 4: blob.append(0)
gltf['buffers'][0]['byteLength'] = len(blob)
j = json.dumps(gltf, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
with open(OUT, 'wb') as f:
    f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(blob))); f.write(struct.pack('<II', len(j), 0x4E4F534A)); f.write(j); f.write(struct.pack('<II', len(blob), 0x004E4942)); f.write(blob)
json.dump(paths, open(SVG, 'w'), separators=(',', ':'))
print({n: (len(p['body']), len(p['trim'])) for n, p in paths.items()}, len(blob))
