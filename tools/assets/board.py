"""Tabuleiro artesanal: 64 lajes de mármore biseladas, moldura de nogueira perfilada, filetes e cantoneiras de latão,
friso gótico entalhado e coordenadas incrustadas. Unidade: 1 = lado da casa; topo das lajes em y=0.

Uso: python board.py <cinzel.woff2> <saida.glb>
"""
import bpy, bmesh, sys, math, tempfile, os
import numpy as np
from mathutils import Vector, Matrix
from fontTools.ttLib import TTFont

FONT, OUT = sys.argv[1:3]
rnd = np.random.default_rng(3)
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
G = {}
THICK = 0.58
def mat(n): return bpy.data.materials.get(n) or bpy.data.materials.new(n)


def add(name, bm, group, uv=1.0, smooth=None):
    me = bpy.data.meshes.new(name); bm.normal_update(); bm.to_mesh(me); bm.free()
    if not me.uv_layers:
        l = me.uv_layers.new(name='UVMap')
        for p in me.polygons:
            ax = max(range(3), key=lambda i: abs(p.normal[i]))
            for li in p.loop_indices:
                c = me.vertices[me.loops[li].vertex_index].co; l.data[li].uv = Vector(((c.y, c.z), (c.x, c.z), (c.x, c.y))[ax]) * uv
    me.materials.append(mat(group)); o = bpy.data.objects.new(name, me); sc.collection.objects.link(o)
    if smooth: me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(smooth))
    G.setdefault(group, []).append(o); return o


# Lajes: cada casa recorta um trecho próprio do mármore, com rotação de 90° sorteada
gap, bev, depth = .006, .011, .10
for r in range(8):
    for f in range(8):
        dark = (r + f) % 2 == 0
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
        cx, cy = f - 3.5, r - 3.5; lift = rnd.uniform(-.0012, .0012)
        for v in bm.verts: v.co = Vector((cx + v.co.x * (1 - gap), cy + v.co.y * (1 - gap), -depth / 2 + v.co.z * depth + lift))
        bmesh.ops.bevel(bm, geom=[e for e in bm.edges if all(v.co.z > -.01 for v in e.verts)], offset=bev, segments=3, profile=.55, affect='EDGES')
        bmesh.ops.delete(bm, geom=[x for x in bm.faces if x.normal.z < -.5], context='FACES')
        l = bm.loops.layers.uv.new('UVMap'); ox, oy, k = rnd.random(), rnd.random(), rnd.integers(4); c, s = [(1, 0), (0, 1), (-1, 0), (0, -1)][k]
        for fa in bm.faces:
            for lo in fa.loops:
                x, y = lo.vert.co.x - cx, lo.vert.co.y - cy; lo[l].uv = ((c * x - s * y) * .36 + ox, (s * x + c * y) * .36 + oy)
        add(f't{r}{f}', bm, 'marble_nero' if dark else 'marble_ivory', smooth=40)
bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=4.0)
for v in bm.verts: v.co.z = -.03
add('grout', bm, 'grout')

IN, OUTR = 4.0, 5.02
def frame(section, group, uv=.42, smooth=38, name='frame'):
    """Varre o perfil (d: distância à borda interna, z) pelos quatro lados com meia-esquadria e veio ao longo de cada régua."""
    dist = [0.0]
    for a, b in zip(section[:-1], section[1:]): dist.append(dist[-1] + math.dist(a, b))
    for side in range(4):
        bm = bmesh.new(); l = bm.loops.layers.uv.new('UVMap'); off = rnd.random(2)
        R = Matrix.Rotation(math.pi / 2 * side, 3, 'Z')
        rows = [[bm.verts.new(R @ Vector((s * (IN + d), -(IN + d), z))) for d, z in section] for s in (-1, 1)]
        for i in range(len(section) - 1):
            fa = bm.faces.new((rows[0][i + 1], rows[1][i + 1], rows[1][i], rows[0][i]))
            for lo, (u, v) in zip(fa.loops, ((-(IN + section[i + 1][0]), dist[i + 1]), (IN + section[i + 1][0], dist[i + 1]), (IN + section[i][0], dist[i]), (-(IN + section[i][0]), dist[i]))): lo[l].uv = (u * uv + off[0], v * uv + off[1])
        add(f'{name}{side}', bm, group, smooth=smooth)
arc = lambda cx, cz, r, a0, a1, n=7: [(cx + r * math.cos(math.radians(a)), cz + r * math.sin(math.radians(a))) for a in np.linspace(a0, a1, n)]
prof = [(0, -.05), (0, .020), (.008, .028), (.105, .028), (.105, .016), (.140, .016), (.140, .028), (.155, .034),
        (.700, .034), (.712, .028), (.712, .012), (.742, .012), (.742, .028), (.755, .036), *arc(.80, -.020, .056, 90, 10, 6), (.862, -.030), (.862, -.055),
        *[(.862 + .100 * (1 - math.cos(t)), -.055 - .115 * math.sin(t)) for t in np.linspace(0, math.pi / 2, 7)][1:], (.975, -.170), (.975, -.215),
        (.930, -.225), (.930, -.440), (.975, -.450), (.985, -.462), *arc(.985, -.500, .038, 90, -90, 7), (.985, -THICK), (.90, -THICK)]
frame(prof, 'walnut')
frame([(.106, .012), (.106, .0215), (.112, .0245), (.133, .0245), (.139, .0215), (.139, .012)], 'brass', name='fillet_in')
frame([(.713, .008), (.713, .0195), (.718, .0225), (.736, .0225), (.741, .0195), (.741, .008)], 'brass', name='fillet_out')
frame([(-.004, -.02), (-.004, .012), (0, .016), (.006, .016)], 'brass', name='lip')


def ogive(w, h, n=6):
    p = [(-w, 0)]; R = 2 * w
    a1 = math.acos((R - w) / R)
    p += [(-w + R - R * math.cos(a1 * k / n), h + R * math.sin(a1 * k / n)) for k in range(n + 1)]
    return p + [(-x, z) for x, z in reversed(p[:-1])]
# Friso gótico entalhado na face lateral
def strip(path, r, M, group, uv=1.0, closed=False):
    bm = bmesh.new(); P = [Vector((x, 0, z)) for x, z in path]; rows = []
    for i, p in enumerate(P):
        t = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized(); n = Vector((-t.z, 0, t.x))
        rows.append([bm.verts.new(M @ (p + n * a + Vector((0, -b, 0)))) for a, b in ((-r, 0), (-r * .5, r * .8), (r * .5, r * .8), (r, 0))])
    for a, b in zip(rows[:-1], rows[1:]):
        for j in range(3): bm.faces.new((a[j], b[j], b[j + 1], a[j + 1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); add('st', bm, group, uv, 50)
N = 26; W = 2 * (IN + .930) / N
for side in range(4):
    R = Matrix.Rotation(math.pi / 2 * side, 4, 'Z')
    for i in range(N):
        M = R @ Matrix.Translation((-(IN + .930) + W * (i + .5), -(IN + .930), -.425))
        strip(ogive(W * .40, .050), .012, M, 'walnut')
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=5, radius=.017)
        for v in bm.verts: v.co = M @ Vector((v.co.x, v.co.y * .6, v.co.z + .082))
        add('bead', bm, 'walnut', smooth=60)

# Cantoneiras de latão com flor-de-lis em relevo
fleur = [(0, .34), (.055, .245), (.040, .170), (.085, .205), (.140, .205), (.150, .140), (.115, .125), (.100, .142), (.065, .115), (.040, .078), (.060, 0)]
fleur = fleur + [(-x, y) for x, y in reversed(fleur[1:])]
for k in range(4):
    R = Matrix.Rotation(math.pi / 2 * k, 4, 'Z'); c = IN + .425
    pts = [(-.268, -.268), (.268, -.268), (.268, .268)]
    a = [(x, y) for x, y in [(.262, .262), (.262, -.262), (-.262, -.262)]]; b = [(-.262 + .16 * math.sin(t) + .36 * (1 - math.cos(t)) , -.262 + .16 * (1 - math.cos(t)) + .36 * math.sin(t)) for t in np.linspace(.18, math.pi / 2 - .18, 9)]
    outline = a + b
    bm = bmesh.new(); f = bm.faces.new([bm.verts.new(R @ Vector((c + x, -c + y, .044))) for x, y in outline])
    if f.normal.z < 0: f.normal_flip()
    e = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in [g for g in e['geom'] if isinstance(g, bmesh.types.BMVert)]: v.co.z = .032
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bmesh.ops.bevel(bm, geom=[x for x in bm.edges if all(v.co.z > .04 for v in x.verts)], offset=.006, segments=2, affect='EDGES'); add('corner', bm, 'brass', .6)
    M = R @ Matrix.Translation((c + .185, -c - .185, 0)) @ Matrix.Rotation(math.radians(45), 4, 'Z') @ Matrix.Scale(1.02, 4)
    bm = bmesh.new(); f = bm.faces.new([bm.verts.new(M @ Vector((x, y, .054))) for x, y in fleur])
    bm.normal_update()
    if f.normal.z < 0: f.normal_flip()
    e = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in [g for g in e['geom'] if isinstance(g, bmesh.types.BMVert)]: v.co.z = .042
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bmesh.ops.bevel(bm, geom=[x for x in bm.edges if all(v.co.z > .05 for v in x.verts)], offset=.0045, segments=2, affect='EDGES'); add('fleur', bm, 'brass', .6)
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=8, radius=.030)
    for v in bm.verts: v.co = R @ Vector((c + .205 + v.co.x, -c + .02 - .225 + .225 * 0 + v.co.y + .0, .044 + v.co.z * .5)) if False else R @ Vector((c + .222 + v.co.x * .6, -c + .222 + v.co.y * .6, .044 + v.co.z * .35))
    add('stud', bm, 'brass', smooth=60)

# Coordenadas incrustadas
tmp = os.path.join(tempfile.mkdtemp(), 'f.ttf'); ft = TTFont(FONT); ft.flavor = None; ft.save(tmp); font = bpy.data.fonts.load(tmp)
def glyph(ch, x, y, deg):
    cu = bpy.data.curves.new('t', 'FONT'); cu.body = ch; cu.font = font; cu.size = .27; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'; cu.extrude = .0035; cu.resolution_u = 4
    o = bpy.data.objects.new('t', cu); sc.collection.objects.link(o); bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o)
    xs = [v.co.x for v in me.vertices]; ys = [v.co.y for v in me.vertices]; me.transform(Matrix.Translation((x, y, .0345)) @ Matrix.Rotation(math.radians(deg), 4, 'Z') @ Matrix.Translation((-(min(xs) + max(xs)) / 2, -(min(ys) + max(ys)) / 2, 0)))
    bm = bmesh.new(); bm.from_mesh(me); add('g', bm, 'brass', .6)
c = IN + .425
for i in range(8):
    glyph('ABCDEFGH'[i], i - 3.5, -c, 0); glyph('ABCDEFGH'[i], i - 3.5, c, 180)
    glyph(str(i + 1), -c, i - 3.5, 0); glyph(str(i + 1), c, i - 3.5, 180)

for g, obs in G.items():
    with bpy.context.temp_override(active_object=obs[0], selected_editable_objects=obs, selected_objects=obs, object=obs[0]): bpy.ops.object.join()
    obs[0].name = g; obs[0].select_set(True)
print({g: len(o[0].data.polygons) for g, o in G.items()})
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_materials='EXPORT', export_image_format='NONE')
