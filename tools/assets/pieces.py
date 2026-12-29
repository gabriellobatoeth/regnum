"""Esculpe a coleção de peças do REGNUM e grava malhas .npz em três níveis de detalhe.

Uso: python pieces.py <saida> <peça> [--draft]
Atributos por vértice: AO, máscara de metal e curvatura (0,5 = plano).
"""
import sys, time
import numpy as np
from sdf import *

DX = 0.0095 if '--draft' in sys.argv else 0.0052
TAU = 2 * np.pi


def base_profile(R, top):
    """Pé comum a todas as peças: plinto, toro, escócia. `top` continua o perfil a partir de y≈0,2."""
    return [(R - .006, 0), (R, .006), (R, .040), (R - .018, .046), (R - .018, .060), (R - .004, .066),
            *[(R - .03 + .034 * np.cos(a), .100 + .038 * np.sin(a)) for a in np.linspace(-1.0, 1.45, 9)],
            (R - .062, .142), (R - .062, .154), *top]


def curve(*p, n=14): return [tuple(q) for q in bezier(p, n)]


def beads(F, D, y, R, r, n, phase=0.0, k=0.0):
    for i in range(n):
        a = TAU * (i + phase) / n
        ellipsoid(F, D, (R * np.cos(a), y, R * np.sin(a)), (r, r, r), k=k, margin=.03)


def foot_metal(F, M, R):
    torus(F, M, .053, R - .013, .0085)


def extrude_ring(F, D, shape2d, n, R, y0, y1, half_w, thick, lean=0.0, phase=0.0, k=0.0):
    """Repete n vezes, ao redor do eixo, uma figura plana (u, y) extrudada no raio R(y)."""
    s = F.block([-R - .14, y0 - .03, -R - .14], [R + .14, y1 + .03, R + .14])
    r, y, a = polar(F, s)
    sect = TAU / n
    da = (a - phase * sect + sect / 2) % sect - sect / 2
    u = da * R
    d2 = shape2d(u, y - y0)
    dr = np.abs(r - (R + lean * (y - y0))) - thick / 2
    d = np.minimum(np.maximum(d2, dr), 0) + np.sqrt(np.maximum(d2, 0) ** 2 + np.maximum(dr, 0) ** 2) - .004
    D[s] = smin(D[s], d.astype(np.float32), k)


def poly2d(pts, r=0.0):
    """Figura 2D simétrica em u, por distância exata a segmentos."""
    P = Polygon(pts)
    if r: P = P.buffer(-r).buffer(2 * r).buffer(-r)
    c = np.asarray(P.exterior.coords)
    def f(u, y):
        d2 = np.full(u.shape, 1e9, np.float32); inside = np.zeros(u.shape, bool)
        for (ax, ay), (bx, by) in zip(c[:-1], c[1:]):
            ex, ey = bx - ax, by - ay; l2 = ex * ex + ey * ey
            if l2 < 1e-14: continue
            t = np.clip(((u - ax) * ex + (y - ay) * ey) / l2, 0, 1)
            d2 = np.minimum(d2, (u - ax - t * ex) ** 2 + (y - ay - t * ey) ** 2)
            cond = (ay > y) != (by > y)
            inside ^= cond & (u < (bx - ax) * (y - ay) / (by - ay + 1e-12) + ax)
        d = np.sqrt(d2)
        return np.where(inside, -d, d)
    return f


def cross_pattee(h):
    """Cruz pátea de altura h, base em y=0."""
    c = h / 2; w0, w1 = h * .095, h * .27
    q = [(w0, -w0), (c, -w1), (c, w1), (w0, w0)]
    pts = []
    for i in range(4):
        cs, sn = [(1, 0), (0, 1), (-1, 0), (0, -1)][i]
        pts += [(cs * x - sn * y, sn * x + cs * y + c) for x, y in q]
    return pts


def fleur(h):
    """Flor-de-lis simplificada: pétala central em lança e duas laterais recurvadas."""
    c = [(0, h), (.17 * h, .74 * h), (.12 * h, .50 * h), (.24 * h, .60 * h), (.40 * h, .62 * h), (.44 * h, .44 * h), (.34 * h, .40 * h),
         (.29 * h, .44 * h), (.20 * h, .34 * h), (.13 * h, .24 * h), (.20 * h, 0)]
    return c + [(-x, y) for x, y in reversed(c[1:])]


# ── Peças ────────────────────────────────────────────────────────────────────

def pawn():
    F = Field((-.36, -.03, -.36), (.36, 1.02, .36), DX)
    R = .295
    prof = base_profile(R, [*curve((R - .075, .162), (.165, .24), (.105, .33), (.088, .52)), (.092, .545),
                            (.150, .562), (.166, .578), (.166, .592), (.146, .606), (.098, .620), (.088, .634)])
    top = prof + [(.0, .634)]
    D = Profile(top).at(F)
    # Cabeça em bacinete: esfera levemente ogival com crista e fenda de visor.
    head = Profile([(.0, .60), *curve((.095, .628), (.162, .665), (.166, .765), (.118, .850), n=18), *curve((.118, .850), (.075, .902), (.02, .925), (.0, .930), n=8)], r=.004)
    D = smin(D, head.at(F), .018)
    M = F.empty()
    foot_metal(F, M, R)
    torus(F, M, .585, .164, .0075)
    torus(F, M, .772, .1475, .0115, sy=1.25)
    ellipsoid(F, M, (0, .945, 0), (.022, .026, .022))
    torus(F, M, .925, .012, .011)
    return F, D, M


def rook():
    F = Field((-.40, -.03, -.40), (.40, 1.14, .40), DX)
    R = .335
    prof = base_profile(R, [(R - .07, .162), (.250, .178), (.246, .20), *curve((.242, .205), (.212, .32), (.198, .50), (.200, .690), n=10),
                            (.214, .700), (.214, .722), (.205, .730), *curve((.206, .735), (.214, .775), (.252, .790), (.268, .815), n=8), (.268, 1.055), (.188, 1.055), (.188, .872), (0, .872)])
    D = Profile(prof, r=.005).at(F)
    # Cantaria: juntas horizontais e verticais alternadas no fuste e no parapeito.
    r, y, a = polar(F, (slice(None),) * 3)
    courses = np.linspace(.225, .690, 7)
    g = np.full(D.shape, 1.0, np.float32)
    for i, (y0, y1) in enumerate(zip(courses[:-1], courses[1:])):
        if i: g = np.minimum(g, np.abs(y - y0))
        n = 8; sect = TAU / n
        da = np.abs((a + (i % 2) * sect / 2 + sect / 2) % sect - sect / 2) * r
        g = np.minimum(g, np.where((y > y0) & (y < y1), da, 1.0))
    shell = np.abs(D)  # só na superfície
    fade = np.where((y > .22) & (y < .69), 1.0, 0.0)
    D = np.where(fade > 0, smax(D, -(np.hypot(g, shell) - .0085), .006), D).astype(np.float32)
    # Seteiras em cruz
    slit = poly2d([(.011, 0), (.011, .075), (.032, .075), (.032, .097), (.011, .097), (.011, .165), (-.011, .165), (-.011, .097), (-.032, .097), (-.032, .075), (-.011, .075), (-.011, 0)])
    C = F.empty(); extrude_ring(F, C, slit, 4, .205, .385, .56, .04, .085, phase=.5)
    D = smax(D, -C, .006)
    # Ameias: 6 merlões, com chanfro no topo
    n = 6; sect = TAU / n
    da = np.abs((a + sect / 2) % sect - sect / 2) * .228
    gap = np.maximum(da - .052, .945 - y)
    D = smax(D, -gap.astype(np.float32), .012)
    # Mísulas (machicolação) sob o parapeito
    corb = poly2d([(-.016, 0), (.016, 0), (.020, .085), (-.020, .085)])
    extrude_ring(F, D, corb, 18, .222, .742, .83, .02, .055, lean=.35, k=.008)
    M = F.empty()
    foot_metal(F, M, R)
    torus(F, M, .711, .2135, .0095)
    torus(F, M, .868, .2685, .0065)
    return F, D, M


def bishop():
    F = Field((-.40, -.03, -.40), (.40, 1.46, .40), DX)
    R = .325
    prof = base_profile(R, [(R - .07, .162), *curve((.242, .172), (.205, .26), (.120, .36), (.094, .70), n=18), (.100, .735),
                            (.158, .752), (.176, .770), (.176, .784), (.150, .800), (.118, .812), (.112, .832),
                            (.142, .846), (.146, .858), (.128, .872), (.100, .884),
                            *curve((.108, .890), (.198, .965), (.186, 1.085), (.098, 1.225), n=20), *curve((.098, 1.225), (.055, 1.285), (.030, 1.300), (.0, 1.302), n=6)])
    D = Profile(prof, r=.005).at(F)
    # Corte da mitra
    X, Y, Z = F.pts()
    ang = np.radians(38)
    px, py = X - .055, Y - 1.135
    across = px * np.sin(ang) * -1 + py * np.cos(ang)
    along = px * np.cos(ang) + py * np.sin(ang)
    slot = np.maximum(np.abs(across) - .0125, -along - .045)
    D = smax(D, -np.broadcast_to(slot, D.shape).astype(np.float32), .010)
    # Arcaria gótica: lancetas ogivais em baixo-relevo na saia do bispo
    w, h = .052, .20
    arc = [(w * (1 - t) ** .5 * (1 - .0 * t), .105 + (h - .105) * t) for t in np.linspace(0, 1, 8)]
    lancet = poly2d([(w, 0), *arc, *[(-x, y) for x, y in reversed(arc[:-1])], (-w, 0)])
    s = (slice(None),) * 3
    r, y, a = polar(F, s)
    n = 8; sect = TAU / n
    rad = np.interp(np.clip(y, .17, .75), [p[1] for p in prof[17:36]], [p[0] for p in prof[17:36]])
    u = ((a + sect / 2) % sect - sect / 2) * rad / np.maximum(rad, .001) * np.maximum(rad, .001)
    scale = np.clip(rad / .20, .55, 1.1)
    d2 = lancet(u / scale, (y - .215)) * scale
    carve = np.maximum(d2, np.abs(D) - .013)
    D = smax(D, -carve.astype(np.float32), .008)
    mull = np.maximum(np.maximum(np.abs(u) - .0055, np.abs(D) - .004), np.maximum(.215 - y, y - .40))
    D = smin(D, mull.astype(np.float32), .004)
    M = F.empty()
    foot_metal(F, M, R)
    torus(F, M, .777, .1755, .0085)
    torus(F, M, .906, .1265, .0105, sy=1.1)
    ellipsoid(F, M, (0, 1.332, 0), (.032, .034, .032)); torus(F, M, 1.302, .017, .010)
    return F, D, M


def crown_body(R, h1, waist, collar_y, cup_r, cup_y):
    return base_profile(R, [(R - .07, .162), *curve((R - .078, .172), (R - .125, .30), (waist + .02, .42), (waist, h1), n=20), (waist + .006, h1 + .03),
                            (waist + .075, collar_y - .034), (waist + .098, collar_y - .012), (waist + .098, collar_y + .006), (waist + .070, collar_y + .024),
                            (waist + .026, collar_y + .038), (waist + .022, collar_y + .056), (waist + .046, collar_y + .070), (waist + .050, collar_y + .084), (waist + .024, collar_y + .100),
                            *curve((waist + .010, collar_y + .112), (waist + .018, collar_y + .20), (cup_r - .045, cup_y - .11), (cup_r, cup_y), n=14)])


def queen():
    F = Field((-.42, -.03, -.42), (.42, 1.78, .42), DX)
    R = .360
    cy = 1.02
    prof = crown_body(R, .93, .108, cy, .222, 1.405) + [(.226, 1.425), (.232, 1.492), (.190, 1.492), (.176, 1.44), (0, 1.44)]
    D = Profile(prof, r=.005).at(F)
    # Coroa recortada: entre as pontas, o bordo é escavado por cilindros radiais.
    n = 10; sect = TAU / n
    r, y, a = polar(F, (slice(None),) * 3)
    u = ((a) % sect - sect / 2) * .22
    scoop = np.maximum(np.hypot(u, (y - 1.505) / 1.15) - .050, .10 - r)
    D = smax(D, -scoop.astype(np.float32), .010)
    # Canelura aristocrática no cálice
    flute = np.hypot(((a) % sect - sect / 2) * np.maximum(r, .05), np.abs(D)) - .010
    flute = np.maximum(flute, np.maximum(cy + .145 - y, y - 1.375))
    D = smax(D, -flute.astype(np.float32), .008)
    dome = Profile([(.168, 1.41), *curve((.168, 1.44), (.150, 1.555), (.055, 1.575), (.034, 1.612), n=14), (0, 1.612)], r=.004)
    D = smin(D, dome.at(F), .006)
    M = F.empty()
    foot_metal(F, M, R)
    torus(F, M, cy - .003, .2055, .0085)
    torus(F, M, 1.412, .2245, .0095)
    for i in range(n):
        a0 = TAU * i / n
        ellipsoid(F, M, (.2145 * np.cos(a0), 1.508, .2145 * np.sin(a0)), (.0205, .0215, .0205), margin=.03)
    ellipsoid(F, M, (0, 1.646, 0), (.042, .043, .042)); torus(F, M, 1.606, .026, .0105)
    ellipsoid(F, M, (0, 1.695, 0), (.012, .016, .012), k=.01)
    return F, D, M


def king():
    F = Field((-.43, -.03, -.43), (.43, 2.02, .43), DX)
    R = .378
    cy = 1.12
    prof = crown_body(R, 1.03, .118, cy, .218, 1.485) + [(.222, 1.500), (.226, 1.560), (.180, 1.560), (.180, 1.53), (0, 1.53)]
    D = Profile(prof, r=.005).at(F)
    # Barrete em gomos sob os arcos da coroa
    n = 8; sect = TAU / n
    dome = Profile([(.186, 1.50), *curve((.188, 1.54), (.186, 1.655), (.095, 1.690), (.0, 1.694), n=18)], r=.003).at(F)
    r, y, a = polar(F, (slice(None),) * 3)
    lobes = np.abs((a) % sect - sect / 2) * np.minimum(r, .19)
    dome = smax(dome, -(np.hypot(lobes, dome) - .012).astype(np.float32), .012)
    D = smin(D, dome, .004)
    # Escudetes heráldicos em relevo no fuste
    esc = [(0, 0), (.030, .030), (.036, .060), (.036, .092), (-.036, .092), (-.036, .060), (-.030, .030)]
    extrude_ring(F, D, poly2d(esc, .003), 4, .176, .335, .44, .04, .030, lean=-.30, phase=.0, k=.004)
    M = F.empty()
    foot_metal(F, M, R)
    torus(F, M, cy - .003, .2155, .0085)
    # Aro da coroa
    s = F.block([-.3, 1.46, -.3], [.3, 1.60, .3])
    rr, yy, aa = polar(F, s)
    band = np.maximum(np.abs(rr - (.2235 + .06 * (yy - 1.50))) - .0095, np.abs(yy - 1.530) - .026) - .003
    M[s] = np.minimum(M[s], band.astype(np.float32))
    torus(F, M, 1.501, .2275, .0085); torus(F, M, 1.560, .2315, .0070)
    beads(F, M, 1.530, .2335, .0125, 8, phase=.25)
    beads(F, M, 1.530, .2335, .0085, 8, phase=.75)
    extrude_ring(F, M, poly2d(fleur(.115), .002), 4, .2270, 1.560, 1.69, .06, .017, lean=.14)
    extrude_ring(F, M, poly2d(cross_pattee(.082), .0015), 4, .2270, 1.558, 1.66, .05, .015, lean=.14, phase=.5)
    # Arcos que se fecham sob o orbe
    for i in range(4):
        a0 = TAU * (i + .5) / 4 + TAU / 8 * 0
        p = bezier([(.212, 1.57), (.212, 1.70), (.10, 1.735), (0, 1.712)], 14)
        capsule_chain(F, M, [(q[0] * np.cos(a0), q[1], q[0] * np.sin(a0)) for q in p], np.full(14, .0105), k=0, margin=.03)
    ellipsoid(F, M, (0, 1.745, 0), (.040, .038, .040)); torus(F, M, 1.745, .0385, .0065)
    # Cruz pátea terminal, legível de frente e de perfil
    s = F.block([-.13, 1.74, -.13], [.13, 1.98, .13]); X, Y, Z = F.pts(s); shp = M[s].shape
    for u, v, h, t, lim in ((X, Z, .158, .0145, 9), (Z, X, .150, .0105, .034)):
        ub = np.broadcast_to(u, shp)
        d = np.maximum(poly2d(cross_pattee(h), .0015)(ub, np.broadcast_to(Y - 1.772, shp)), np.abs(v) - t) - .003
        M[s] = np.minimum(M[s], np.maximum(d, np.abs(ub) - lim).astype(np.float32))
    return F, D, M


def knight():
    F = Field((-.36, -.03, -.36), (.45, 1.33, .36), DX * .86)
    R = .335
    prof = base_profile(R, [(R - .07, .162), (.262, .176), (.262, .192), (.236, .204), (.225, .222), (.0, .222)])
    D = Profile(prof, r=.005).at(F)
    H = F.empty()
    # ── Pescoço e peito (z achatado): massa arqueada de cavalo de guerra
    crest = np.array([(-.135, .27), (-.185, .44), (-.180, .62), (-.135, .80), (-.065, .96), (.005, 1.075)])
    throat = np.array([(.130, .27), (.150, .42), (.090, .58), (.045, .72), (.040, .85), (.075, .97)])
    mid = (crest + throat) / 2; half = np.linalg.norm(crest - throat, axis=1) / 2
    zs = 1.30
    t0 = np.linspace(0, 1, 6); t1 = np.linspace(0, 1, 22)
    from scipy.interpolate import CubicSpline
    m = CubicSpline(t0, mid)(t1); rh = CubicSpline(t0, half)(t1)
    capsule_chain(F, H, np.c_[m, np.zeros(22)], rh * .97, k=.03, zscale=zs)
    ellipsoid(F, H, (.080, .355, .050), (.108, .125, .095), k=.09)      # peitorais
    ellipsoid(F, H, (.080, .355, -.050), (.108, .125, .095), k=.09)
    ellipsoid(F, H, (-.10, .34, 0), (.135, .16, .165), k=.06)
    for z in (1, -1):  # músculo braquiocefálico e sulco jugular
        capsule_chain(F, H, bezier([(.040, .875, .070 * z), (.02, .70, .118 * z), (.07, .52, .135 * z), (.125, .40, .110 * z)], 10), np.linspace(.030, .048, 10), k=.045)
        capsule_chain(F, H, bezier([(.090, .84, .062 * z), (.085, .72, .082 * z), (.120, .60, .088 * z), (.165, .48, .060 * z)], 10), np.full(10, .012), k=.030, op='sub')
        capsule_chain(F, H, bezier([(-.03, .86, .082 * z), (-.075, .70, .128 * z), (-.06, .52, .160 * z), (-.02, .38, .172 * z)], 10), np.full(10, .012), k=.035, op='sub')
    # ── Cabeça: eixo da nuca ao focinho
    poll, nose = np.array([.035, 1.060]), np.array([.362, .765])
    ax = (nose - poll) / np.linalg.norm(nose - poll); up = np.array([-ax[1], ax[0]])
    P = lambda t, h, z=0.0: np.array([*(poll + (nose - poll) * t + up * h), z])
    ang = np.degrees(np.arctan2(ax[1], ax[0])); RZ = rot('z', ang)

    def on_skin(t, h, z, depth=0.0):
        """Ponto da superfície já esculpida em (t, h), afundado em `depth`."""
        x, y, _ = P(t, h)
        i, j = int(round((x - F.lo[0]) / F.dx)), int(round((y - F.lo[1]) / F.dx))
        col = H[i, j]; zz = F.ax[2]
        inside = np.nonzero(col < 0)[0]
        half = (zz[inside[-1]] if z > 0 else -zz[inside[0]]) if len(inside) else .05
        return np.array([x, y, z * (half - depth)])

    capsule_chain(F, H, [P(.02, .004), P(.22, .014), P(.45, .014), P(.70, .004), P(.93, -.006)], [.086, .092, .073, .054, .049], k=.045, zscale=1.10)
    for z in (1, -1):
        ellipsoid(F, H, P(.22, -.066, .042 * z), (.108, .094, .042), k=.030, R=RZ)   # ganacha
        ellipsoid(F, H, P(.29, .050, .058 * z), (.056, .024, .030), k=.020, R=RZ)    # arcada orbital
    ellipsoid(F, H, P(.945, .004), (.060, .053, .053), k=.026, R=RZ)                   # focinho
    ellipsoid(F, H, P(.86, -.056), (.058, .023, .034), k=.020, R=RZ)                   # lábio inferior e queixo
    ellipsoid(F, H, P(.76, -.066), (.034, .020, .026), k=.018, R=RZ)
    for z in (1, -1):
        capsule_chain(F, H, [on_skin(.47, -.004, z, .006), on_skin(.60, -.004, z, .004), on_skin(.73, -.008, z, .004)], [.012, .010, .006], k=.018)  # crista facial
        capsule_chain(F, H, bezier([P(.47, .02, .066 * z), P(.47, -.085, .066 * z), P(.27, -.158, .048 * z)], 10), np.full(10, .0095), k=.020, op='sub')  # contorno da ganacha
    for z in (1, -1):
        capsule_chain(F, H, [P(1.10, -.036, .026 * z), on_skin(.98, -.038, z, .003), on_skin(.88, -.040, z, .003), on_skin(.76, -.034, z, .002)], [.0085, .0085, .0080, .0045], k=.005, op='sub')  # boca
        q = on_skin(.975, .020, z, .006); ellipsoid(F, H, q, (.031, .024, .017), k=.010, R=RZ)
        q = on_skin(.985, .018, z, .003); ellipsoid(F, H, q, (.0175, .0105, .018), k=.005, op='sub', R=rot('z', ang + 32))  # narinas
        # Olho: globo convexo, sulco amendoado que segue a pele e pálpebra superior marcada
        et, eh = .318, .026
        th = np.linspace(0, TAU, 19)
        groove = [on_skin(et + .072 * np.cos(q), eh + .0225 * np.sin(q) * (1.0 if np.sin(q) > 0 else .8), z, .001) for q in th]
        thu = np.radians(np.linspace(205, -20, 13))
        lid = [on_skin(et + .092 * np.cos(q), eh + .0345 * np.sin(q), z, .0035) for q in thu]
        ball = on_skin(et, eh, z, .0145)
        capsule_chain(F, H, groove, np.full(19, .0068), k=.004, op='sub')
        ellipsoid(F, H, ball, (.0285, .0205, .0235), k=.001, R=RZ)
        capsule_chain(F, H, lid, np.interp(np.linspace(0, 1, 13), [0, .4, .7, 1], [.004, .0098, .0098, .004]), k=.006)
        # Orelhas: folhas côncavas, alertas, voltadas à frente
        q = bezier([P(-.02, .066, .040 * z), P(-.085, .128, .062 * z), P(-.075, .186, .046 * z)], 9)
        capsule_chain(F, H, q, [.030, .035, .037, .036, .033, .028, .021, .013, .005], k=.012, zscale=1.15)
        q2 = q + np.array([.030, .012, .012 * z]); capsule_chain(F, H, q2[1:8], [.013, .020, .023, .022, .019, .013, .006], k=.006, op='sub')
    # ── Crina: mechas sobrepostas que nascem na crista e caem para os dois lados
    cs = CubicSpline(t0, crest)
    rg = np.random.default_rng(5)
    for i, t in enumerate(np.linspace(.985, .08, 12)):
        for z in (1, -1):
            c = cs(t); tan = cs(t, 1); tan /= np.linalg.norm(tan); out = np.array([-tan[1], tan[0]])
            if out[0] > 0: out = -out
            L = (.20 + .11 * np.sin(np.pi * (1 - t) * .9)) * (1 + .10 * rg.normal()) * (1.12 if i % 2 else .92)
            j = rg.normal(size=3) * .010
            lift = .010 if i % 2 else 0
            p0 = np.array([*(c + out * .004), .006 * z])
            p1 = np.array([*(c + out * .066 - tan * L * .16), .060 * z + j[2]])
            p2 = np.array([*(c + out * .004 - tan * L * .62 + np.array([.03, 0])), (.128 + lift) * z * (1.05 - .30 * t) + j[2]])
            p3 = np.array([*(c - out * (.058 + j[0]) - tan * L * .98 + np.array([.03, 0])), (.146 + lift) * z * (1.10 - .38 * t)])
            q = bezier([p0, p1, p2, p3], 13)
            w = np.array([.022, .030, .035, .037, .037, .036, .034, .031, .027, .022, .016, .010, .003])
            L0 = F.empty(); capsule_chain(F, L0, q, w, k=0, margin=.03)
            perp = np.cross(np.gradient(q, axis=0), [0, 0, 1.0]); perp /= np.linalg.norm(perp, axis=1, keepdims=True) + 1e-9
            for side in (-.60, -.08, .44):  # fios incisos em cada mecha
                qs = q + perp * w[:, None] * side + np.c_[np.zeros((13, 2)), np.full(13, z)] * (w * np.sqrt(1 - side * side))[:, None]
                capsule_chain(F, L0, qs[4:-1], np.linspace(.0066, .0030, 8), k=.005, op='sub', margin=.02)
            sub = F.block(q.min(0) - .08, q.max(0) + .08)
            # sulco de separação e assentamento da mecha sobre as anteriores
            H[sub] = smin(smax(H[sub], -(L0[sub] - .0055), .004), L0[sub], .0015)
    ridge = np.array([[*(cs(t) + np.array([.000, .002])), 0] for t in np.linspace(.05, 1, 16)])
    capsule_chain(F, H, ridge, np.full(16, .024), k=.010)
    # Topete entre as orelhas
    for z, bend in ((.024, .022), (-.024, -.022), (0, 0)):
        q = bezier([P(-.10, .070, z * .5), P(.04, .128, z), P(.18, .110, z + bend), P(.31, .082, z * 1.5 + bend)], 9)
        L0 = F.empty(); capsule_chain(F, L0, q, [.018, .023, .025, .024, .022, .018, .013, .008, .003], k=0, margin=.03)
        H = smin(smax(H, -(L0 - .004), .004), L0, .0015)
    X, Y, Z = F.pts()
    head_only = H.copy()
    H = smax(H, -(np.broadcast_to(Y, H.shape) - .205), .004)
    lim = np.sqrt(X * X + Z * Z) - .242   # mantém a escultura dentro do pé, na base
    H = np.where(np.broadcast_to(Y, H.shape) < .42, smax(H, np.broadcast_to(lim - np.maximum(Y - .22, 0) * .55, H.shape).astype(np.float32), .03), H)
    D = smin(D, H.astype(np.float32), .012)
    # ── Armadura: testeira (chanfron) moldada sobre a face, peitoral e rosetas
    M = F.empty(); foot_metal(F, M, R)
    s = F.block([.05, .72, -.14], [.46, 1.16, .14])
    X, Y, Z = F.pts(s)
    lx = (X - poll[0]) * ax[0] + (Y - poll[1]) * ax[1]; lh = (X - poll[0]) * up[0] + (Y - poll[1]) * up[1]
    Lh = np.linalg.norm(nose - poll); tt = lx / Lh
    wide = np.interp(np.broadcast_to(tt, lx.shape), [.30, .42, .60, .80, .90], [.054, .046, .037, .031, .008])
    region = np.maximum(np.maximum(np.abs(Z) - wide, .012 - lh), np.maximum(.335 - tt, tt - .90) * Lh)
    shell = np.maximum(head_only[s] - .0125, -(head_only[s] + .010))
    M[s] = np.minimum(M[s], smax(shell, region.astype(np.float32), .006))
    keel = [P(t, h) for t, h in ((.37, .098), (.55, .080), (.74, .062), (.87, .054))]
    capsule_chain(F, M, keel, [.0085, .0095, .0085, .004], k=.008, margin=.03)
    ellipsoid(F, M, P(.44, .093), (.022, .013, .022), k=.004, R=RZ, margin=.03)
    # Peitoral: cinta que envolve a base do pescoço, com rosetas
    s = F.block([-.32, .28, -.32], [.32, .56, .32]); X, Y, Z = F.pts(s)
    tilt = Y - (.385 + X * .22)
    Hs = ndi.gaussian_filter(np.clip(H, -.14, .14), 11)[s] - .006
    strap = np.maximum(np.abs(Hs - .004) - .0085, np.abs(np.broadcast_to(tilt, Hs.shape)) - .017)
    rim = np.hypot(Hs - .013, np.abs(np.broadcast_to(tilt, Hs.shape)) - .017) - .0052
    M[s] = np.minimum(M[s], np.minimum(strap, rim).astype(np.float32))
    return F, D, M


PIECES = dict(pawn=pawn, rook=rook, knight=knight, bishop=bishop, queen=queen, king=king)
# Triângulos por nível: alto, médio, baixo
BUDGET = dict(pawn=(7000, 2600, 900), rook=(14000, 5000, 1600), knight=(26000, 9000, 2600), bishop=(12000, 4200, 1400), queen=(14000, 5000, 1700), king=(18000, 6500, 2100))


def reduce(v, f, target):
    import fast_simplification as fs
    v, f = v.astype(np.float32), f.astype(np.int32)
    for agg in (3, 5, 7, 8, 9):
        if len(f) <= target * 1.08: break
        v, f = fs.simplify(v, f, target_count=target, agg=agg)
    return v, f


def build(name, out):
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    t = time.time()
    F, D, M = PIECES[name]()
    D = np.maximum(D, -(M - .0004) if name != 'knight' else D)  # abre alojamento exato para os metais
    shells = []
    for field, metal in ((D, 0), (M, 1)):
        v, f, G = mesh(F, field, .55 if not metal else .45)
        shells.append((v, f, G, metal))
    share = [len(s[1]) for s in shells]
    lods = {}
    occl = None
    for li, budget in enumerate(BUDGET[name]):
        V, N, C, I = [], [], [], []; off = 0
        metal_part = min(.40, share[1] / sum(share) * 1.25)
        for (v, f, G, metal) in shells:
            target = int(budget * (metal_part if metal else 1 - metal_part))
            vv, ff = reduce(v, f, target)
            nrm, lap = sample(F, G, vv)
            V.append(vv * F.dx + F.lo); N.append(nrm); I.append(ff + off); off += len(vv)
            C.append(np.stack([np.ones(len(vv)), np.full(len(vv), float(metal)), np.clip(.5 + lap * 3.2, 0, 1)], 1))
        V, N, C, I = map(np.concatenate, (V, N, C, I))
        V[:, 1] = np.maximum(V[:, 1], 0)
        if occl is None:
            occl = BVHTree.FromPolygons(V.tolist(), I.tolist())
        # Oclusão ambiente por raios cosseno-ponderados, incluindo o plano do tabuleiro
        k = 72; i = np.arange(k) + .5
        z = np.sqrt(1 - i / k); ph = i * TAU * .61803398875; rr = np.sqrt(i / k)
        dirs = np.stack([rr * np.cos(ph), rr * np.sin(ph), z], 1)
        reach = .55
        for vi in range(len(V)):
            n = N[vi]; o = V[vi] + n * .006; o[1] = max(o[1], .003)
            h = np.array([1., 0, 0]) if abs(n[0]) < .8 else np.array([0, 1., 0])
            tx = np.cross(n, h); tx /= np.linalg.norm(tx); ty = np.cross(n, tx)
            w = dirs @ np.stack([tx, ty, n]); occ = 0.0; O = Vector(o)
            for d in w:
                hit = occl.ray_cast(O, Vector(d), reach)[3]
                if d[1] < -1e-3:
                    g = -o[1] / d[1]
                    if g < reach and (hit is None or g < hit): hit = g
                if hit is not None: occ += (1 - hit / reach) ** .8
            C[vi, 0] = 1 - occ / k
        lods[li] = (V, N, C, I)
    np.savez_compressed(f'{out}/{name}.npz', **{f'{a}{li}': arr for li, L in lods.items() for a, arr in zip('VNCI', L)})
    print(name, [len(L[3]) for L in lods.values()], f'{time.time() - t:.0f}s', flush=True)


if __name__ == '__main__':
    import bpy  # noqa: F401  (disponibiliza mathutils)
    build(sys.argv[2], sys.argv[1])
