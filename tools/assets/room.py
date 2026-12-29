"""Salão do REGNUM: modelagem, lightmaps (Cycles) e panorama HDR para iluminação por imagem.

Uso: python room.py <texturas> <saida> <etapa> [qualidade]
Etapas: preview | hdri | bake-day | bake-fire | export
Unidade de trabalho: metro. O tabuleiro fica na origem; a aplicação escala por 1/0,055 (uma casa = 1).
"""
import bpy, bmesh, sys, math, os
import numpy as np
from mathutils import Vector, Matrix

TEX, OUT, STAGE = sys.argv[1:4]
Q = float(sys.argv[4]) if len(sys.argv) > 4 else 1.0
os.makedirs(OUT, exist_ok=True)
rnd = np.random.default_rng(7)
SQ = 0.055                        # lado da casa
TOP = 0.0                         # tampo da mesa em z=0 → piso em z=FLOOR
FLOOR = -0.76
W, D0, D1, H = 5.2, -3.6, 5.6, 5.2  # meia-largura, frente (y−), fundo (y+), altura

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
MATS = {}
GROUPS = {}


def img(name, nc=False):
    im = bpy.data.images.load(f'{TEX}/{name}.webp', check_existing=True)
    if nc: im.colorspace_settings.name = 'Non-Color'
    return im


def material(name, tex=None, tint=(1, 1, 1), rough=0.6, metal=0.0, color=(.5, .5, .5), emit=None, strength=0.0, nrm=1.0):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    n = m.node_tree; b = n.nodes['Principled BSDF']
    if tex:
        uv = n.nodes.new('ShaderNodeUVMap'); uv.uv_map = 'UVMap'
        def t(s, nc):
            x = n.nodes.new('ShaderNodeTexImage'); x.image = img(f'{tex}_{s}', nc); n.links.new(uv.outputs[0], x.inputs[0]); return x
        c = t('color', False); mul = n.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'
        mul.inputs['Factor'].default_value = 1; mul.inputs[7].default_value = (*tint, 1)
        n.links.new(c.outputs[0], mul.inputs[6]); n.links.new(mul.outputs[2], b.inputs['Base Color'])
        o = t('orm', True); sep = n.nodes.new('ShaderNodeSeparateColor'); n.links.new(o.outputs[0], sep.inputs[0])
        n.links.new(sep.outputs[1], b.inputs['Roughness']); n.links.new(sep.outputs[2], b.inputs['Metallic'])
        nm = n.nodes.new('ShaderNodeNormalMap'); nm.inputs[0].default_value = nrm; nm.uv_map = 'UVMap'; n.links.new(t('normal', True).outputs[0], nm.inputs[1]); n.links.new(nm.outputs[0], b.inputs['Normal'])
    else:
        b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1); b.inputs['Emission Strength'].default_value = strength
    MATS[name] = m
    return m


stone = material('stone_wall', 'stone_wall')
carved = material('stone_carved', 'stone_carved')
oak = material('oak_floor', 'oak_floor')
walnut = material('walnut', 'walnut')
velvet = material('velvet', 'velvet')
green = material('velvet_green', 'velvet', tint=(.08, 3.8, 1.7))
brass = material('brass', 'brass')
soot = material('soot', color=(.018, .015, .013), rough=.95)
iron = material('iron', color=(.035, .033, .032), rough=.5, metal=.9)
wax = material('wax', color=(.78, .68, .50), rough=.5)
glass = material('glass', color=(.55, .62, .66), rough=.35, emit=(.62, .74, .88), strength=2.1)
lead = material('lead', color=(.03, .03, .032), rough=.6, metal=.6)
paper = material('paper', color=(.55, .47, .34), rough=.9)
ember = material('ember', color=(.05, .02, .01), rough=.9, emit=(1.0, .24, .04), strength=9)
log = material('log', color=(.045, .028, .018), rough=.95)
for i, c in enumerate([(.24, .06, .055), (.05, .13, .09), (.22, .12, .055), (.07, .065, .085), (.30, .20, .10)]):
    material(f'book{i}', 'leather', tint=c)


def add(name, bm_or_mesh, mat, group, uv_scale=None, smooth=False, matrix=None):
    """Registra a malha. `uv_scale` projeta em caixa: ladrilhos por metro."""
    if isinstance(bm_or_mesh, bmesh.types.BMesh):
        me = bpy.data.meshes.new(name); bm_or_mesh.to_mesh(me); bm_or_mesh.free()
    else: me = bm_or_mesh
    if matrix is not None: me.transform(matrix)
    if uv_scale is not None or not me.uv_layers:
        uv = me.uv_layers.active or me.uv_layers.new(name='UVMap'); s = uv_scale or 1.0
        for p in me.polygons:
            n = p.normal; ax = max(range(3), key=lambda i: abs(n[i]))
            for li in p.loop_indices:
                c = me.vertices[me.loops[li].vertex_index].co
                u, v = ((c.y, c.z), (c.x, c.z), (c.x, c.y))[ax]
                uv.data[li].uv = (u * s, v * s)
    me.uv_layers[0].name = 'UVMap'
    me.materials.clear(); me.materials.append(mat)
    if smooth: me.shade_smooth()
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o)
    GROUPS.setdefault(group, []).append(o)
    return o


def box(name, lo, hi, mat, group, bevel=0.0, uv=1.0, seg=2, rot=None, rotc=None):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    lo, hi = Vector(lo), Vector(hi)
    for v in bm.verts: v.co = Vector([(lo[i] + hi[i]) / 2 + v.co[i] * (hi[i] - lo[i]) for i in range(3)])
    if bevel: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=seg, affect='EDGES', profile=.6)
    m = None
    if rot is not None:
        c = Vector(rotc if rotc is not None else (lo + hi) / 2); m = Matrix.Translation(c) @ rot @ Matrix.Translation(-c)
    return add(name, bm, mat, group, uv, smooth=False, matrix=m)


def lathe(name, prof, mat, group, seg=24, matrix=None, uv=2.0, smooth=True):
    bm = bmesh.new(); rings = []
    for r, z in prof:
        rings.append([bm.verts.new((max(r, 1e-4) * math.cos(2 * math.pi * k / seg), max(r, 1e-4) * math.sin(2 * math.pi * k / seg), z)) for k in range(seg)])
    uvl = bm.loops.layers.uv.new('UVMap'); L = 0
    for i, (a, b) in enumerate(zip(rings[:-1], rings[1:])):
        dl = math.dist(prof[i], prof[i + 1])
        for k in range(seg):
            f = bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
            r = max(prof[i][0], prof[i + 1][0]) * 2 * math.pi
            for l, (u, v) in zip(f.loops, ((k / seg, L), ((k + 1) / seg, L), ((k + 1) / seg, L + dl), (k / seg, L + dl))): l[uvl].uv = (u * r * uv, v * uv)
        L += dl
    bm.normal_update()
    o = add(name, bm, mat, group, None, smooth, matrix)
    if smooth: o.data.set_sharp_from_angle(angle=math.radians(42))
    return o


def sweep(name, path, section, mat, group, closed=False, uv=1.0, smooth=False, matrix=None, up=Vector((0, 1, 0))):
    """Varre uma seção 2D (a: normal ao plano, b: radial) por um caminho plano cujo plano tem normal `up`."""
    bm = bmesh.new(); rings = []; P = [Vector(p) for p in path]; n = len(P)
    uvl = bm.loops.layers.uv.new('UVMap')
    dist = [0.0]
    for i in range(1, n): dist.append(dist[-1] + (P[i] - P[i - 1]).length)
    sl = [0.0]
    for i in range(len(section)): sl.append(sl[-1] + math.dist(section[i], section[(i + 1) % len(section)]))
    for i in range(n):
        t = ((P[min(i + 1, n - 1)] - P[max(i - 1, 0)])).normalized()
        nrm = t.cross(up).normalized()
        k = 1.0
        if 0 < i < n - 1:
            t0 = (P[i] - P[i - 1]).normalized(); k = 1 / max(.5, (t0.cross(up).normalized()).dot(nrm))
        rings.append([bm.verts.new(P[i] + up * a + nrm * b * k) for a, b in section])
    m = len(section)
    for i in range(n - 1):
        for j in range(m):
            f = bm.faces.new((rings[i][j], rings[i][(j + 1) % m], rings[i + 1][(j + 1) % m], rings[i + 1][j]))
            for l, (u, v) in zip(f.loops, ((dist[i], sl[j]), (dist[i], sl[j + 1]), (dist[i + 1], sl[j + 1]), (dist[i + 1], sl[j]))): l[uvl].uv = (u * uv, v * uv)
    if not closed:
        for r in (rings[0], rings[-1]): bm.faces.new(r)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return add(name, bm, mat, group, None, smooth, matrix)


def gothic(cx, z0, w, h_spring, n=14, y=0.0, pointed=1.0):
    """Contorno de arco ogival: pés direitos e dois arcos de círculo de raio 2w·pointed."""
    R = 2 * w * pointed; pts = [(cx - w, y, z0)]
    c = R - w; a1 = math.acos(c / R)
    for k in range(n + 1): a = math.pi - (math.pi - (math.pi - a1)) * 0 - a1 * k / n; pts.append((cx - w + R + R * math.cos(a), y, z0 + h_spring + R * math.sin(a)))
    right = [(2 * cx - x, yy, z) for x, yy, z in reversed(pts[1:-1])]
    return pts + right + [(cx + w, y, z0)]


def wall_with_openings(name, x0, x1, z0, z1, openings, depth, matrix, mat, group, uv):
    """Parede no plano XZ (face em y=0, vãos com intradorso até y=depth)."""
    import mathutils.geometry as G
    outer = [Vector((x0, z0, 0)), Vector((x1, z0, 0)), Vector((x1, z1, 0)), Vector((x0, z1, 0))]
    loops = [outer] + [[Vector((p[0], p[2], 0)) for p in o] for o in openings]
    tris = G.tessellate_polygon([[v for v in l] for l in loops]); flat = [v for l in loops for v in l]
    bm = bmesh.new(); vs = [bm.verts.new((v.x, 0, v.y)) for v in flat]
    for t in tris:
        try: bm.faces.new([vs[i] for i in t])
        except ValueError: pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if sum(f.normal.y for f in bm.faces) > 0:
        for f in bm.faces: f.normal_flip()
    # subdivide para o lightmap e o relevo não dependerem de triângulos longos
    k = len(outer)
    for o in openings:
        ring = vs[k:k + len(o)]; k += len(o)
        back = [bm.verts.new((v.co.x, depth, v.co.z)) for v in ring]
        for i in range(len(ring) - 1):
            bm.faces.new((ring[i], ring[i + 1], back[i + 1], back[i]))
    bm.normal_update()
    return add(name, bm, mat, group, uv, matrix=matrix)


RZ = lambda d: Matrix.Rotation(math.radians(d), 4, 'Z')
T = lambda *v: Matrix.Translation(v)

# ── Casca do salão ───────────────────────────────────────────────────────────
WUV = 1 / 2.9
bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=8, y_segments=8, size=1)
for v in bm.verts: v.co = Vector((v.co.x * W, (D0 + D1) / 2 + v.co.y * (D1 - D0) / 2, FLOOR))
add('floor', bm, oak, 'floor', 1 / 1.9)

WIN = [(-1.25, .30, .52, 2.15), (1.45, .30, .52, 2.15), (4.15, .30, .52, 2.15)]  # posição ao longo da parede, peitoril, meia-largura, pé-direito
def side_openings(): return [gothic(c, z, w, h) for c, z, w, h in WIN]
MW = T(-W, 0, 0) @ RZ(90) @ Matrix.Scale(1, 4)       # parede oeste (janelas): x local → y do mundo
wall_with_openings('wall_w', D0, D1, FLOOR, H, side_openings(), .55, MW, stone, 'walls', WUV)
ME = T(W, 0, 0) @ RZ(-90)
wall_with_openings('wall_e', -D1, -D0, FLOOR, H, [], .5, ME, stone, 'walls', WUV)
FW, FH = .92, 1.05  # vão da lareira
fire_open = [(-FW, 0, FLOOR), (-FW, 0, FLOOR + .30), *[(-FW * math.cos(a), 0, FLOOR + .58 + .50 * math.sin(a)) for a in np.linspace(0, math.pi / 2, 14)]]
fire_open += [(-x, 0, z) for x, _, z in reversed(fire_open[:-1])]
wall_with_openings('wall_n', -W, W, FLOOR, H, [fire_open], .75, T(0, D1, 0), stone, 'walls', WUV)
wall_with_openings('wall_s', -W, W, FLOOR, H, [], .5, T(0, D0, 0) @ RZ(180), stone, 'walls', WUV)

# Fundo da lareira
bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
for v in bm.verts: v.co = Vector((v.co.x * 2.1 * FW, D1 + .40 + v.co.y * .78, FLOOR + 1.2 + v.co.z * 2.4))
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.y < -.5], context='FACES')
for f in bm.faces: f.normal_flip()
add('firebox', bm, soot, 'hearth', 1)

# Teto de madeira com vigas
box('ceiling', (-W, D0, H), (W, D1, H + .1), walnut, 'ceiling', uv=.6)
for y in np.linspace(D0 + .7, D1 - .7, 6): box(f'beam{y:.1f}', (-W, y - .15, H - .36), (W, y + .15, H), walnut, 'ceiling', .02, .8)
for x in (-2.7, 0, 2.7): box(f'purlin{x}', (x - .10, D0, H - .16), (x + .10, D1, H), walnut, 'ceiling', .015, .8)

# Nervuras e colunelos góticos ao longo das paredes
rib = [(-.10, -.02), (-.10, .10), (-.055, .17), (0, .20), (.055, .17), (.10, .10), (.10, -.02)]
def column(x, y, z0, z1, r, group='trim', seg=20):
    p = [(r * 1.75, z0), (r * 1.75, z0 + .10), (r * 1.6, z0 + .13), (r * 1.55, z0 + .20), (r * 1.25, z0 + .24), (r * 1.35, z0 + .28), (r * 1.05, z0 + .32), (r, z0 + .36),
         (r, z1 - .34), (r * 1.18, z1 - .32), (r * 1.18, z1 - .285), (r, z1 - .27), (r * 1.1, z1 - .20), (r * 1.55, z1 - .08), (r * 1.7, z1 - .05), (r * 1.7, z1)]
    lathe(f'col{x:.1f}{y:.1f}{r}', p, carved, group, seg, T(x, y, 0), uv=1.2)
for y in (-2.6, .10, 2.80, 5.25):
    for sx in (-1, 1): column(sx * (W - .14), y, FLOOR, 2.55, .105)
for i, (y0, y1) in enumerate(((-2.6, .10), (.10, 2.80), (2.80, 5.25))):   # arcos cegos sobre as janelas
    c, w = (y0 + y1) / 2, (y1 - y0) / 2
    for sx in (-1, 1):
        path = [(sx * (W - .02), p[0], p[2]) for p in gothic(c, 2.55, w, 0.0, 16, pointed=.62)][1:-1]
        sweep(f'arch{i}{sx}', path, [(-a * 1.0, b * .75) for a, b in rib], carved, 'trim', up=Vector((sx, 0, 0)), uv=1.2)

# Molduras e caixilhos das janelas
for c, z, w, h in WIN:
    outer = gothic(c, z, w + .02, h)
    frame = [(-.10, -.06), (-.10, .06), (-.03, .13), (.05, .13), (.05, -.06)]
    sweep(f'winframe{c}', [(-W - .02, p[0], p[2]) for p in outer], [(a, b) for a, b in frame], carved, 'trim', up=Vector((-1, 0, 0)), uv=1.2)
    box(f'sill{c}', (-W - .12, c - w - .20, z - .16), (-W + .20, c + w + .20, z), carved, 'trim', .025, 1.2)
    # vitral claro
    pane = gothic(c, z, w, h); bm = bmesh.new(); f = bm.faces.new([bm.verts.new((-W - .42, p[0], p[2])) for p in pane]); bm.normal_update()
    if f.normal.x < 0: f.normal_flip()
    add(f'pane{c}', bm, glass, 'glass', 1)
    zt = z + h + math.sqrt((2 * w) ** 2 - w ** 2)
    box(f'mullion{c}', (-W - .46, c - .035, z), (-W - .34, c + .035, z + h + .42), carved, 'trim', .012, 1.2)
    for s in (-1, 1):
        sub = gothic(c + s * w / 2, z + h - .25, w / 2 - .02, 0.12, 10)
        sweep(f'tracery{c}{s}', [(-W - .40, p[0], p[2]) for p in sub], [(-.05, -.025), (-.05, .03), (.05, .03), (.05, -.025)], carved, 'trim', up=Vector((-1, 0, 0)), uv=1.2)
    ring = [(-W - .40, c + .20 * math.cos(a), z + h + .38 + .20 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 25)]
    sweep(f'oculus{c}', ring, [(-.05, -.025), (-.05, .03), (.05, .03), (.05, -.025)], carved, 'trim', up=Vector((-1, 0, 0)), uv=1.2)
    bmL = bmesh.new()
    def came(p, q):
        d = (q - p); L = d.length
        if L < .02: return
        m = T(*((p + q) / 2)) @ d.to_track_quat('Z', 'X').to_matrix().to_4x4()
        r = bmesh.ops.create_cube(bmL, size=1)
        for v in r['verts']: v.co = m @ Vector((v.co.x * .010, v.co.y * .010, v.co.z * L))
    def inside(y, zz):
        if zz < z: return False
        if zz <= z + h: return abs(y - c) < w
        R = 2 * w; return math.hypot(y - (c - w + R), zz - z - h) < R and math.hypot(y - (c + w - R), zz - z - h) < R
    step = .155
    for sg in (1, -1):
        for off in np.arange(-6, 6, step):
            seg = [(yy, off + sg * (yy - c) * 1.35 + z + 1) for yy in np.linspace(c - w, c + w, 60)]; run = [p for p in seg if inside(*p)]
            if len(run) > 2: came(Vector((-W - .405, *run[0])), Vector((-W - .405, *run[-1])))
    add(f'lead{c}', bmL, lead, 'lead', 1)

# Cortinas de veludo com pregas
def curtain(name, y0, y1, z0, z1, x, gather, group='curtains'):
    nx, nz = 110, 26; bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap'); g = []
    for j in range(nz + 1):
        v = j / nz; row = []
        squeeze = 1 - gather * math.exp(-((v - .40) / .20) ** 2)
        for i in range(nx + 1):
            u = i / nx; yy = y0 + (y1 - y0) * (.0 + u * squeeze)
            ph = 2 * math.pi * (u * 8.5 + .25 * math.sin(v * 3 + u * 5))
            amp = (.050 + .020 * math.sin(u * 17)) * (.62 + .38 * (1 - v)) * (1 + gather * .5 * math.exp(-((v - .40) / .2) ** 2))
            row.append(bm.verts.new((x + amp * (math.sin(ph) + .25 * math.sin(2.3 * ph + 1)), yy, z0 + (z1 - z0) * v)))
        g.append(row)
    for j in range(nz):
        for i in range(nx):
            f = bm.faces.new((g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i]))
            for l, (a, b) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))): l[uvl].uv = (a / nx * 1.6, b / nz * 3)
    bm.normal_update()
    o = add(name, bm, velvet, group, None, True); return o
for c, z, w, h in WIN:
    curtain(f'cur{c}a', c - w - .46, c - w + .22, FLOOR + .02, 3.05, -W + .30, .50)
    curtain(f'cur{c}b', c + w + .46, c + w - .22, FLOOR + .02, 3.05, -W + .30, .50)
    m = T(-W + .30, c, 3.09) @ Matrix.Rotation(math.radians(90), 4, 'X')
    lathe(f'rod{c}', [(0, -1.12), (.045, -1.11), (.05, -1.07), (.02, -1.04), (.02, 1.04), (.05, 1.07), (.045, 1.11), (0, 1.12)], brass, 'metal', 14, m)

# ── Lareira monumental ───────────────────────────────────────────────────────
Y = D1
sweep('hearth_arch', [(p[0], Y - .03, p[2]) for p in [(q[0], 0, q[2]) for q in fire_open]], [(-.10, -.02), (-.10, .10), (-.04, .20), (.04, .20), (.14, .16), (.14, -.02)], carved, 'trim', up=Vector((0, -1, 0)), uv=1.2)
for s in (-1, 1):
    box(f'jamb{s}', (min(s * 1.22, s * 1.62), Y - .34, FLOOR), (max(s * 1.22, s * 1.62), Y, FLOOR + 1.36), carved, 'trim', .02, 1.2)
    column(s * 1.42, Y - .40, FLOOR, FLOOR + 1.36, .085, 'trim')
box('mantel1', (-1.78, Y - .56, FLOOR + 1.36), (1.78, Y, FLOOR + 1.46), carved, 'trim', .03, 1.2, 3)
box('mantel0', (-1.70, Y - .47, FLOOR + 1.28), (1.70, Y, FLOOR + 1.36), carved, 'trim', .02, 1.2)
box('mantel2', (-1.86, Y - .62, FLOOR + 1.46), (1.86, Y, FLOOR + 1.53), carved, 'trim', .018, 1.2)
box('hearthstone', (-1.75, Y - 1.05, FLOOR), (1.75, Y + .2, FLOOR + .07), carved, 'trim', .015, 1.2)
bm = bmesh.new()   # coifa
sec = [(-1.62, Y - .50, FLOOR + 1.53), (1.62, Y - .50, FLOOR + 1.53), (1.62, Y, FLOOR + 1.53), (-1.62, Y, FLOOR + 1.53)]
top = [(-.95, Y - .16, 3.3), (.95, Y - .16, 3.3), (.95, Y, 3.3), (-.95, Y, 3.3)]
a = [bm.verts.new(p) for p in sec]; b = [bm.verts.new(p) for p in top]
for i in range(4): bm.faces.new((a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]))
bm.normal_update(); add('hood', bm, stone, 'walls', WUV)
box('hoodcap', (-1.03, Y - .24, 3.28), (1.03, Y, 3.40), carved, 'trim', .02, 1.2)

# Brasão: escudo com a coroa de REGNUM
def plate(name, outline, y0, y1, mat, group, bevel=.008, matrix=None):
    bm = bmesh.new(); f = bm.faces.new([bm.verts.new((x, y0, z)) for x, z in outline])
    r = bmesh.ops.extrude_face_region(bm, geom=[f]); 
    for v in [g for g in r['geom'] if isinstance(g, bmesh.types.BMVert)]: v.co.y = y1
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel: bmesh.ops.bevel(bm, geom=[e for e in bm.edges if abs(e.verts[0].co.y - e.verts[1].co.y) < 1e-6 and abs(e.verts[0].co.y - y0) < 1e-6], offset=bevel, segments=2, affect='EDGES')
    return add(name, bm, mat, group, 2.0, matrix=matrix)
def shield(s): 
    L = [(0, -.62)] + [(.42 * math.sin(t) ** .8 if t else 0, -.62 + .72 * (1 - math.cos(t))) for t in np.linspace(.25, math.pi / 2, 9)] + [(.42, .46)]
    return [(x * s, z * s) for x, z in L] + [(-x * s, z * s) for x, z in reversed(L[1:])]
crown2d = [(-.22, -.10), (.22, -.10), (.235, -.045), (.29, .19), (.155, .06), (.085, .20), (.0, .055), (-.085, .20), (-.155, .06), (-.29, .19), (-.235, -.045)]
zc = 2.42; ML = Matrix.Rotation(math.radians(-11.5), 4, 'X')
MS = T(0, Y - .40, zc) @ ML
plate('shield_rim', shield(1.10), -.045, .02, brass, 'metal', .012, MS)
plate('shield', shield(1.02), -.062, -.03, green, 'cloth', .008, MS)
plate('crown', crown2d, -.095, -.05, brass, 'metal', .010, MS)
plate('chevron', [(-.24, -.26), (0, -.14), (.24, -.26), (.24, -.33), (0, -.21), (-.24, -.33)], -.090, -.05, brass, 'metal', .008, MS)
def sword(sgn):
    m = T(0, Y - .345, zc - .05) @ ML @ Matrix.Rotation(math.radians(sgn * 48), 4, 'Y')
    plate(f'blade{sgn}', [(-.026, -.75), (.026, -.75), (.020, .62), (0, .74), (-.020, .62)], -.012, .012, iron, 'dark', .006, m)
    plate(f'guard{sgn}', [(-.15, -.77), (.15, -.77), (.155, -.735), (-.155, -.735)], -.02, .02, brass, 'metal', .006, m)
    lathe(f'pommel{sgn}', [(0, -1.02), (.030, -1.01), (.036, -.985), (.016, -.955), (.018, -.78), (.016, -.77)], brass, 'metal', 12, m)
sword(1); sword(-1)

# Lenha e brasas
for i, (x, y, z, r, L, ay, az) in enumerate([(-.20, .30, .17, .062, .80, 4, 8), (.18, .42, .17, .070, .86, -3, -7), (-.02, .33, .29, .060, .74, 9, 24), (.05, .24, .16, .048, .60, 0, -4)]):
    m = T(x, Y + y - .10, FLOOR + z) @ RZ(az) @ Matrix.Rotation(math.radians(90 + ay), 4, 'Y')
    lathe(f'log{i}', [(0, -L / 2), (r * .9, -L / 2), *[(r * (1 + .10 * rnd.normal()), t) for t in np.linspace(-L / 2 + .02, L / 2 - .02, 9)], (r * .9, L / 2), (0, L / 2)], log, 'hearth', 14, m)
bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1)
for v in bm.verts:
    k = 1 + .10 * math.sin(v.co.x * 17 + v.co.y * 9) * math.sin(v.co.y * 23 + v.co.z * 11); v.co = Vector((v.co.x * .52 * k, Y + .24 + v.co.y * .20 * k, FLOOR + .07 + max(v.co.z, 0) * .075 * k))
add('embers', bm, ember, 'ember', 1, True)
for s in (-1, 1):  # cães de ferro
    lathe(f'andiron{s}', [(.05, 0), (.05, .02), (.02, .05), (.017, .34), (.035, .37), (.045, .41), (.030, .45), (0, .47)], iron, 'dark', 12, T(s * .50, Y - .06, FLOOR + .07))
    box(f'anbar{s}', (s * .50 - .015, Y - .06, FLOOR + .15), (s * .50 + .015, Y + .45, FLOOR + .18), iron, 'dark')

# ── Estantes com livros ──────────────────────────────────────────────────────
def bookcase(name, w, h, depth, matrix, shelves=6):
    g = 'case'
    def B(n, lo, hi, mat=walnut, group=g, bev=.006, uv=1.3): box(f'{name}_{n}', lo, hi, mat, group, bev, uv).data.transform(matrix)
    B('l', (-w / 2, -depth, 0), (-w / 2 + .06, 0, h)); B('r', (w / 2 - .06, -depth, 0), (w / 2, 0, h)); B('back', (-w / 2, -.03, 0), (w / 2, 0, h), bev=0)
    B('plinth', (-w / 2 - .03, -depth - .03, 0), (w / 2 + .03, 0, .16), bev=.012)
    B('corn1', (-w / 2 - .04, -depth - .04, h), (w / 2 + .04, 0, h + .06), bev=.015); B('corn2', (-w / 2 - .08, -depth - .08, h + .06), (w / 2 + .08, 0, h + .12), bev=.02)
    zs = np.linspace(.16, h - .02, shelves + 1)
    for i, z in enumerate(zs): B(f's{i}', (-w / 2 + .06, -depth + .01, z - .02), (w / 2 - .06, -.03, z + .015), bev=.004)
    for z0, z1 in zip(zs[:-1], zs[1:]):
        x = -w / 2 + .075; gap = z1 - z0 - .035
        while x < w / 2 - .12:
            if rnd.random() < .055: x += rnd.uniform(.05, .16); continue
            t = rnd.uniform(.024, .062); hh = gap * rnd.uniform(.66, .92); dd = depth * rnd.uniform(.62, .80); col = int(rnd.choice(5, p=[.30, .18, .28, .12, .12]))
            tilt = Matrix.Rotation(math.radians(rnd.uniform(-1, 1) if rnd.random() < .85 else rnd.uniform(-9, 9)), 4, 'Y')
            z = z0 + .016; m = matrix @ T(x + t / 2, -.05, z) @ tilt
            bm = bmesh.new(); prof = [(-t / 2, 0), (-t / 2, -dd + .010), (-t * .36, -dd + .002), (0, -dd - .002), (t * .36, -dd + .002), (t / 2, -dd + .010), (t / 2, 0)]
            lo = [bm.verts.new((a, b, 0)) for a, b in prof]; hi = [bm.verts.new((a, b, hh)) for a, b in prof]
            for i in range(6): bm.faces.new((lo[i], lo[i + 1], hi[i + 1], hi[i]))
            bm.faces.new(list(reversed(hi)) if False else hi); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            add(f'{name}_bk', bm, MATS[f'book{col}'], 'books', 3.0, matrix=m)
            if rnd.random() < .55 and t > .032:   # nervos dourados na lombada
                for f in (.16, .80):
                    bm = bmesh.new(); zz = hh * f; q = [(a * 1.03, b - .0015) for a, b in prof[1:6]]
                    v0 = [bm.verts.new((a, b, zz)) for a, b in q]; v1 = [bm.verts.new((a, b, zz + .007)) for a, b in q]
                    for i in range(4): bm.faces.new((v0[i], v0[i + 1], v1[i + 1], v1[i]))
                    add(f'{name}_rib', bm, brass, 'gilt', 3.0, matrix=m)
            x += t + rnd.uniform(.001, .004)
bookcase('caseL', 1.75, 2.75, .40, T(-3.35, D1 - .02, FLOOR))
bookcase('caseR', 1.75, 2.75, .40, T(3.35, D1 - .02, FLOOR))
bookcase('caseE1', 2.1, 2.55, .40, T(W - .02, 1.45, FLOOR) @ RZ(-90))
bookcase('caseE2', 2.1, 2.55, .40, T(W - .02, -1.25, FLOOR) @ RZ(-90))

# Tapeçarias heráldicas
def banner(name, matrix, w, h, mat=green):
    nx, nz = 16, 30; bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap'); g = []
    for j in range(nz + 1):
        v = j / nz; row = []
        for i in range(nx + 1):
            u = i / nx; tail = .24 * (1 - abs(2 * u - 1)) if j == 0 else 0
            row.append(bm.verts.new(((u - .5) * w, -.03 - .018 * math.sin(u * 9 + v * 2) * (1 - v), v * h + (-.24 + 2 * 0) * 0 - tail)))
        g.append(row)
    for j in range(nz):
        for i in range(nx):
            f = bm.faces.new((g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i]))
            for l, (a, b) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))): l[uvl].uv = (a / nx, b / nz * 2)
    bm.normal_update(); add(name, bm, mat, 'cloth', None, True, matrix)
    ms = matrix @ T(0, -.050, h * .56) @ Matrix.Scale(w * 1.15, 4)
    plate(f'{name}_c', crown2d, -.012, .004, brass, 'metal', .004, ms)
    plate(f'{name}_b', [(-.26, -.17), (.26, -.17), (.26, -.145), (-.26, -.145)], -.008, .004, brass, 'metal', 0, ms)
    lathe(f'{name}_r', [(0, -w * .62), (.022, -w * .615), (.026, -w * .58), (.012, -w * .56), (.012, w * .56), (.026, w * .58), (.022, w * .615), (0, w * .62)], brass, 'metal', 12, matrix @ T(0, -.03, h + .01) @ Matrix.Rotation(math.radians(90), 4, 'Y'))
banner('ban1', T(W - .02, 4.10, .95) @ RZ(-90), .95, 2.1, velvet)
banner('ban0', T(W - .02, .10, 1.98) @ RZ(-90), .70, 1.05, velvet)

# Parede sul: portal gótico de carvalho com ferragens e tapeçarias
MP = T(0, D0, 0) @ RZ(180)
door = [(p[0], p[2]) for p in gothic(0, FLOOR, .74, 1.55, 12)]
plate('door', door, -.05, .01, walnut, 'case', .01, MP)
sweep('doorframe', [(p[0], -.02, p[2]) for p in gothic(0, FLOOR, .80, 1.55, 14)], [(-.10, -.04), (-.10, .10), (-.03, .22), (.10, .22), (.10, -.04)], carved, 'trim', up=Vector((0, 1, 0)), uv=1.2, matrix=MP)
for k, x in enumerate(np.linspace(-.60, .60, 6)): box(f'dplank{k}', (x - .004, -.056, FLOOR), (x + .004, -.049, FLOOR + 1.7), soot, 'dark', 0).data.transform(MP)
for z in (.35, 1.45): box(f'strap{z}', (-.66, -.066, FLOOR + z), (.52, -.05, FLOOR + z + .06), iron, 'dark', .006).data.transform(MP)
lathe('doorring', [(.055, -.012), (.070, 0), (.055, .012), (.045, 0), (.055, -.012)], iron, 'dark', 20, MP @ T(.52, -.075, FLOOR + 1.02) @ Matrix.Rotation(math.radians(90), 4, 'X'))
banner('banS1', MP @ T(-2.35, -.02, .55), 1.15, 2.6, green)
banner('banS2', MP @ T(2.35, -.02, .55), 1.15, 2.6, velvet)

# ── Candelabros, castiçais e lustre ──────────────────────────────────────────
FLAMES = []
def candle(x, y, z, h=.16, r=.019, g='wax'):
    lathe(f'candle{x:.2f}{y:.2f}{z:.2f}', [(r * 1.05, 0), (r, .012), (r, h * .55), (r * 1.06, h * .80), (r * .98, h - .004), (r * .72, h), (r * .55, h - .008), (0, h - .010)], wax, g, 14, T(x, y, z))
    FLAMES.append((x, y, z + h))
def sconce(x, y, z, g='metal'):
    lathe(f'cup{x:.2f}{y:.2f}{z:.2f}', [(.006, -.045), (.012, -.038), (.010, -.024), (.022, -.012), (.040, -.004), (.042, 0), (.024, .003), (.022, .022), (0, .022)], brass, g, 16, T(x, y, z))
def candelabrum(x, y, z, s=1.0, h=1.45, arms=5, R=.24):
    lathe(f'stand{x}{y}', [(.17 * s, 0), (.17 * s, .02), (.12 * s, .045), (.05 * s, .08), (.032 * s, .13), (.05 * s, .17), (.024 * s, .22), (.018 * s, h * .5), (.040 * s, h * .52), (.018 * s, h * .55), (.016 * s, h * .84), (.034 * s, h * .87), (.014 * s, h * .92), (.014 * s, h)], brass, 'metal', 18, T(x, y, z))
    sconce(x, y, z + h); candle(x, y, z + h, .17 * (.8 + .4 * rnd.random()))
    for k in range(arms - 1):
        a = 2 * math.pi * k / (arms - 1) + .4; dx, dy = math.cos(a), math.sin(a)
        path = [(x + dx * r, y + dy * r, z + h * .80 + dz) for r, dz in ((.01, 0), (R * .30, -.075), (R * .65, -.085), (R * .93, -.035), (R, .055))]
        P = [Vector(p) for p in path]; fine = []
        for i in range(len(P) - 1):
            for t in np.linspace(0, 1, 5)[:-1]:
                p0, p1, p2, p3 = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, len(P) - 1)]
                fine.append(.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
        fine.append(P[-1]); r0 = .0075 * s
        sweep(f'arm{x}{y}{k}', fine, [(r0 * math.cos(b), r0 * math.sin(b)) for b in np.linspace(0, 2 * math.pi, 9)[:-1]], brass, 'metal', up=Vector((-dy, dx, 0)), smooth=True, uv=2)
        sconce(x + dx * R, y + dy * R, z + h * .80 + .055 + .045); candle(x + dx * R, y + dy * R, z + h * .80 + .10, .15 * (.75 + .5 * rnd.random()))
candelabrum(-2.05, D1 - 1.0, FLOOR, 1.0, 1.55)
candelabrum(2.05, D1 - 1.0, FLOOR, 1.0, 1.55)
candelabrum(-1.45, D0 + .6, FLOOR, 1.0, 1.55); candelabrum(1.45, D0 + .6, FLOOR, 1.0, 1.55)
zm = FLOOR + 1.53
for x in (-1.45, -1.18, 1.12, 1.42): sconce(x, D1 - .34, zm + .045); candle(x, D1 - .34, zm + .045, rnd.uniform(.10, .20))
LC = Vector((0, 2.2, 2.75))  # lustre de roda
for r, zz in ((.62, 0),):
    ring = [(LC.x + r * math.cos(a), LC.y + r * math.sin(a), LC.z + zz) for a in np.linspace(0, 2 * math.pi, 49)]
    sweep('wheel', ring, [(-.030, -.016), (-.030, .016), (.030, .016), (.030, -.016)], iron, 'dark', up=Vector((0, 0, 1)), uv=2)
for k in range(4):
    a = math.pi * k / 4; d = Vector((math.cos(a), math.sin(a), 0)) * .62
    sweep(f'spoke{k}', [LC - d, LC + d], [(-.012, -.012), (-.012, .012), (.012, .012), (.012, -.012)], iron, 'dark', up=Vector((0, 0, 1)))
for k in range(4):
    a = math.pi * k / 2 + .39; p = LC + Vector((math.cos(a), math.sin(a), 0)) * .62
    sweep(f'chain{k}', [p, LC + Vector((0, 0, 1.0))], [(-.006, -.006), (-.006, .006), (.006, .006), (.006, -.006)], iron, 'dark', up=Vector((-math.sin(a), math.cos(a), 0)))
box('rodL', (LC.x - .012, LC.y - .012, LC.z + 1.0), (LC.x + .012, LC.y + .012, H), iron, 'dark')
for k in range(8):
    a = 2 * math.pi * k / 8 + .2; x, y = LC.x + .62 * math.cos(a), LC.y + .62 * math.sin(a); sconce(x, y, LC.z + .075); candle(x, y, LC.z + .075, .13 + .05 * rnd.random())

# ── Mesa entalhada, tapete e cadeiras ────────────────────────────────────────
TW, TD = .62, .48
box('tabletop', (-TW, -TD, TOP - .048), (TW, TD, TOP), walnut, 'table', .010, .8, 4)
box('tablemould', (-TW + .022, -TD + .022, TOP - .070), (TW - .022, TD - .022, TOP - .048), walnut, 'table', .008, 1.25, 3)
for (lo, hi) in (((-TW + .07, -TD + .06, TOP - .165), (TW - .07, -TD + .085, TOP - .070)), ((-TW + .07, TD - .085, TOP - .165), (TW - .07, TD - .06, TOP - .070)),
                 ((-TW + .06, -TD + .07, TOP - .165), (-TW + .085, TD - .07, TOP - .070)), ((TW - .085, -TD + .07, TOP - .165), (TW - .06, TD - .07, TOP - .070))):
    box(f'apron{lo}', lo, hi, walnut, 'table', .004, 1.25)
for i in range(11):  # arcaria entalhada no avental
    x = -TW + .115 + i * (2 * TW - .23) / 10
    for y in (-TD + .057, TD - .057):
        sweep(f'carve{i}{y:.2f}', [(p[0], y, p[2]) for p in gothic(x, TOP - .155, .040, .030, 5)], [(-.004, -.003), (-.004, .003), (.004, .003), (.004, -.003)], walnut, 'table', up=Vector((0, 1, 0)))
for sx in (-1, 1):
    for sy in (-1, 1):
        lathe(f'leg{sx}{sy}', [(.030, 0), (.040, .012), (.042, .05), (.030, .075), (.024, .095), (.034, .13), (.050, .20), (.053, .26), (.040, .33), (.026, .37), (.036, .39), (.036, .41), (.025, .43), (.029, .50), (.040, .53), (.040, .55), (.034, .56), (.034, .60)], walnut, 'table', 24, T(sx * (TW - .10), sy * (TD - .10), FLOOR), uv=1.5)
for sy in (-1, 1): box(f'str{sy}', (-TW + .10, sy * (TD - .10) - .018, FLOOR + .10), (TW - .10, sy * (TD - .10) + .018, FLOOR + .145), walnut, 'table', .006, 1.25)
box('strc', (-.02, -TD + .10, FLOOR + .10), (.02, TD - .10, FLOOR + .14), walnut, 'table', .006, 1.25)
box('rug', (-1.75, -1.55, FLOOR), (1.75, 1.75, FLOOR + .014), velvet, 'cloth', .005, .9)
box('rug_in', (-1.60, -1.40, FLOOR + .014), (1.60, 1.60, FLOOR + .0155), green, 'cloth', 0, .9)
box('rug_in2', (-1.52, -1.32, FLOOR + .0155), (1.52, 1.52, FLOOR + .017), velvet, 'cloth', 0, .9)
def chair(matrix):
    g = 'table'
    def B(n, lo, hi, m=walnut, gg=g, b=.006): box(f'ch_{n}{matrix[1][3]:.1f}', lo, hi, m, gg, b, 1.4).data.transform(matrix)
    for sx in (-1, 1):
        B(f'f{sx}', (sx * .25 - .024, -.24, 0), (sx * .25 + .024, -.192, .62)); B(f'b{sx}', (sx * .25 - .024, .20, 0), (sx * .25 + .024, .248, 1.22))
        B(f'a{sx}', (sx * .25 - .032, -.26, .62), (sx * .25 + .032, .22, .652), b=.012); B(f's{sx}', (sx * .25 - .014, -.20, .12), (sx * .25 + .014, .20, .155))
        lathe(f'fin{sx}{matrix[1][3]:.1f}', [(.022, 0), (.028, .012), (.014, .026), (.026, .050), (.020, .072), (0, .085)], walnut, g, 14, matrix @ T(sx * .25, .224, 1.22))
    B('seat', (-.27, -.25, .40), (.27, .25, .45)); B('rail', (-.25, .205, 1.10), (.25, .243, 1.20)); B('rail2', (-.25, .205, .55), (.25, .243, .61))
    B('cush', (-.245, -.235, .45), (.245, .20, .505), velvet, 'cloth', .022); B('pad', (-.215, .185, .62), (.215, .225, 1.09), velvet, 'cloth', .016)
chair(T(0, 1.02, FLOOR)); chair(T(0, -1.10, FLOOR) @ RZ(180))

# Objetos de mesa discretos, fora da área do tabuleiro
sconce(-.52, .33, .045); lathe('tablestick', [(.055, 0), (.055, .006), (.030, .016), (.010, .030), (.008, .042)], brass, 'metal', 18, T(-.52, .33, 0)); candle(-.52, .33, .045, .115, .016)
sconce(.52, .33, .045); lathe('tablestick2', [(.055, 0), (.055, .006), (.030, .016), (.010, .030), (.008, .042)], brass, 'metal', 18, T(.52, .33, 0)); candle(.52, .33, .045, .085, .016)

# Representante do tabuleiro, só para oclusão e luz indireta (não exportado)
proxy = []
BH = .032
def P(o): GROUPS['proxy'].append(o) if False else proxy.append(o); return o
bw = SQ * 4 + .032
P(box('proxy_frame', (-bw, -bw, 0), (bw, bw, BH - .001), walnut, 'proxy', .004, 1.5))
P(box('proxy_top', (-SQ * 4, -SQ * 4, BH - .001), (SQ * 4, SQ * 4, BH), material('proxy_marble', color=(.33, .31, .28), rough=.3), 'proxy'))

# ── Luzes ────────────────────────────────────────────────────────────────────
DAY, FIRE = [], []
def light(kind, loc, energy, color, bucket, target=None, **kw):
    l = bpy.data.lights.new(kind, kind); l.energy = energy; l.color = color
    for k, v in kw.items(): setattr(l, k, v)
    o = bpy.data.objects.new(kind, l); o.location = loc; sc.collection.objects.link(o)
    if target is not None: o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    bucket.append(o); return o
for c, z, w, h in WIN:
    light('AREA', (-W - .30, c, z + 1.35), 230, (.82, .90, 1.0), DAY, (0, c - .2, z + .1), shape='RECTANGLE', size=.95, size_y=2.5)
light('SUN', (-9, 1.6, 7), 2.4, (1.0, .90, .76), DAY, (0.0, .35, 0), angle=.03)
light('AREA', (0, D1 + .05, FLOOR + .42), 95, (1.0, .45, .15), FIRE, (0, 0, FLOOR + .55), shape='RECTANGLE', size=1.0, size_y=.55)
light('POINT', (0, D1 + .18, FLOOR + .45), 26, (1.0, .40, .11), FIRE, shadow_soft_size=.22)
for x, y, z in FLAMES: light('POINT', (x, y, z + .028), 2.4, (1.0, .58, .25), FIRE, shadow_soft_size=.014)
wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; wd.node_tree.nodes['Background'].inputs[0].default_value = (0, 0, 0, 1)

sc.render.engine = 'CYCLES'; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 7; sc.cycles.diffuse_bounces = 5
sc.cycles.caustics_reflective = sc.cycles.caustics_refractive = False; sc.cycles.sample_clamp_indirect = 4
sc.cycles.light_sampling_threshold = .02


def enable(day, fire):
    for o in DAY: o.hide_render = not day
    for o in FIRE: o.hide_render = not fire
    MATS['glass'].node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = 2.1 if day else 0
    MATS['ember'].node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = 9 if fire else 0


def camera(loc, tgt, lens=35, pano=False):
    c = bpy.data.cameras.new('c'); c.lens = lens; o = bpy.data.objects.new('c', c); o.location = loc; sc.collection.objects.link(o); sc.camera = o
    o.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    if pano: c.type = 'PANO'; c.panorama_type = 'EQUIRECTANGULAR'
    return o


STATIC = ['floor', 'walls', 'ceiling', 'trim', 'case', 'books', 'cloth', 'curtains', 'table', 'hearth']   # recebem lightmap
OTHER = ['metal', 'gilt', 'dark', 'wax', 'lead', 'glass', 'ember']                                         # luz por imagem em tempo real


def join(group):
    obs = GROUPS[group]
    with bpy.context.temp_override(active_object=obs[0], selected_editable_objects=obs, selected_objects=obs, object=obs[0]): bpy.ops.object.join()
    GROUPS[group] = [obs[0]]; obs[0].name = group; return obs[0]


# Atlas de lightmap: cada grupo recebe um retângulo proporcional à importância visual.
ATLAS = {'walls': (0, .5, .5, .5), 'table': (.5, .5, .25, .5), 'trim': (.75, .5, .25, .5), 'floor': (0, .25, .25, .25), 'cloth': (.25, .25, .25, .25),
         'curtains': (.5, .25, .25, .25), 'case': (.75, .25, .25, .25), 'books': (0, 0, .5, .25), 'ceiling': (.5, 0, .25, .25), 'hearth': (.75, 0, .25, .25)}


def unwrap():
    for g in STATIC:
        o = join(g); me = o.data
        uv = me.uv_layers.new(name='UVLight'); me.uv_layers.active = uv
        bpy.context.view_layer.objects.active = o
        for x in sc.objects: x.select_set(x is o)
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
        if g in ('books', 'case'): bpy.ops.uv.lightmap_pack(PREF_CONTEXT='ALL_FACES', PREF_PACK_IN_ONE=True, PREF_BOX_DIV=24, PREF_MARGIN_DIV=.08)
        else: bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=.004, area_weight=0, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode='OBJECT')
        x, y, w, h = ATLAS[g]; pad = .0025; n = len(me.loops); a = np.empty(n * 2, np.float32)
        me.uv_layers['UVLight'].data.foreach_get('uv', a); a = a.reshape(-1, 2)
        lo, hi = a.min(0), a.max(0); a = (a - lo) / np.maximum(hi - lo, 1e-6)
        a = a * [w - 2 * pad, h - 2 * pad] + [x + pad, y + pad]
        me.uv_layers['UVLight'].data.foreach_set('uv', a.astype(np.float32).ravel()); me.uv_layers.active_index = 0


def bake(kind, res, spp):
    unwrap(); enable(kind == 'day', kind == 'fire')
    im = bpy.data.images.new('lm', res, res, float_buffer=True, alpha=True); im.colorspace_settings.name = 'Linear Rec.709'
    for g in STATIC:
        for m in {s.material for s in GROUPS[g][0].material_slots}:
            n = m.node_tree; t = n.nodes.get('LM') or n.nodes.new('ShaderNodeTexImage'); t.name = 'LM'; t.image = im; n.nodes.active = t; t.select = True
    for o in sc.objects: o.select_set(False)
    for g in STATIC: GROUPS[g][0].select_set(True); GROUPS[g][0].data.uv_layers.active = GROUPS[g][0].data.uv_layers['UVLight']
    bpy.context.view_layer.objects.active = GROUPS[STATIC[0]][0]
    sc.cycles.samples = spp
    b = sc.render.bake; b.use_pass_direct = b.use_pass_indirect = True; b.use_pass_color = False; b.margin = 6; b.use_clear = True; b.margin_type = 'EXTEND'
    bpy.ops.object.bake(type='DIFFUSE')
    a = np.empty(res * res * 4, np.float32); im.pixels.foreach_get(a)
    np.save(f'{OUT}/lm_{kind}.npy', a.reshape(res, res, 4)[::-1])
    print('bake', kind, a.reshape(-1, 4)[:, :3].mean(0), flush=True)


def export():
    unwrap()
    for g in OTHER: join(g)
    for o in proxy: bpy.data.objects.remove(o)
    for x in sc.objects: x.select_set(x.type == 'MESH')
    # materiais viram nomes: a aplicação os reconstrói com texturas compartilhadas
    for m in MATS.values(): m.node_tree.nodes.clear(); o = m.node_tree.nodes.new('ShaderNodeOutputMaterial'); b = m.node_tree.nodes.new('ShaderNodeBsdfPrincipled'); m.node_tree.links.new(b.outputs[0], o.inputs[0])
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/room.glb', export_format='GLB', use_selection=True, export_yup=True, export_apply=True, export_materials='EXPORT', export_image_format='NONE', export_tangents=False)
    import json; json.dump({'flames': [[round(x, 4), round(z, 4), round(-y, 4)] for x, y, z in FLAMES], 'fire': [0, FLOOR + .07, -(D1 + .24)],
                            'windows': [[-W - .42, z, -c, w, h] for c, z, w, h in WIN], 'bounds': [W, H, FLOOR, -D1, -D0]}, open(f'{OUT}/room.json', 'w'))


if STAGE == 'preview':
    enable(True, True); view = sys.argv[5] if len(sys.argv) > 5 else 'play'
    sc.cycles.samples = int(24 * Q); sc.render.resolution_x, sc.render.resolution_y = 1120, 630; sc.view_settings.view_transform = 'AgX'; sc.view_settings.exposure = .4
    v = {'play': ((0, -.72, .56), (0, .10, .0), 30), 'wide': ((2.6, -2.9, 1.0), (-.7, 2.6, .55), 20), 'hearth': ((.3, 1.4, .5), (0, 5.6, .55), 24), 'south': ((.5, 1.6, .7), (0, -3.6, .55), 22)}[view]
    camera(*v); sc.render.filepath = f'{OUT}/room_{view}.png'; bpy.ops.render.render(write_still=True)
elif STAGE == 'hdri':
    kind = sys.argv[5]
    for o in proxy: o.hide_render = True
    enable(kind == 'day', kind == 'fire')
    camera((0, 0, .10), (0, 1, .10), pano=True); sc.cycles.samples = int(160 * Q); sc.render.resolution_x, sc.render.resolution_y = 1024, 512
    sc.render.image_settings.file_format = 'HDR'; sc.render.filepath = f'{OUT}/env_{kind}.hdr'; sc.view_settings.view_transform = 'Raw'
    bpy.ops.render.render(write_still=True)
elif STAGE.startswith('bake-'): bake(STAGE[5:], int(2048 * min(Q, 1)) if Q < 1 else 2048, int(160 * Q))
elif STAGE == 'export': export()
