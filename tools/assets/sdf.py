"""Modelagem por campos de distância com sinal (SDF) em grade, para esculpir as peças do REGNUM."""
import numpy as np
from scipy import ndimage as ndi
from shapely.geometry import Polygon
from shapely import contains_xy


class Field:
    """Grade regular; y para cima. Primitivas são avaliadas só na vizinhança em que influem."""

    def __init__(self, lo, hi, dx):
        self.lo, self.dx = np.array(lo, float), dx
        self.shape = tuple(int(np.ceil((b - a) / dx)) + 1 for a, b in zip(lo, hi))
        self.ax = [self.lo[i] + np.arange(self.shape[i]) * dx for i in range(3)]

    def empty(self): return np.full(self.shape, 1.0, np.float32)

    def block(self, lo, hi):
        s = []
        for i in range(3):
            a = int(np.clip(np.floor((lo[i] - self.lo[i]) / self.dx), 0, self.shape[i] - 1))
            b = int(np.clip(np.ceil((hi[i] - self.lo[i]) / self.dx) + 1, a + 1, self.shape[i]))
            s.append(slice(a, b))
        return tuple(s)

    def pts(self, s=(slice(None),) * 3):
        return (self.ax[0][s[0]][:, None, None].astype(np.float32), self.ax[1][s[1]][None, :, None].astype(np.float32), self.ax[2][s[2]][None, None, :].astype(np.float32))


def smin(a, b, k):
    if k <= 0: return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * h * k / 6
def smax(a, b, k): return -smin(-a, -b, k)


def capsule_chain(F, D, pts, radii, k=0.0, op='add', zscale=1.0, margin=0.06):
    """Varredura de esferas de raio variável ao longo de uma poligonal (cones arredondados)."""
    pts = np.asarray(pts, float); radii = np.asarray(radii, float)
    for a, b, ra, rb in zip(pts[:-1], pts[1:], radii[:-1], radii[1:]):
        m = max(ra, rb) + margin + k
        mz = np.array([m, m, m / min(zscale, 1.0)])
        s = F.block(np.minimum(a, b) - mz, np.maximum(a, b) + mz)
        X, Y, Z = F.pts(s)
        A, B = a * [1, 1, zscale], b * [1, 1, zscale]
        ab = B - A; L2 = max(ab @ ab, 1e-12)
        px, py, pz = X - A[0], Y - A[1], Z * zscale - A[2]
        t = np.clip((px * ab[0] + py * ab[1] + pz * ab[2]) / L2, 0, 1)
        d = np.sqrt((px - t * ab[0]) ** 2 + (py - t * ab[1]) ** 2 + (pz - t * ab[2]) ** 2) - (ra + (rb - ra) * t)
        D[s] = smin(D[s], d, k) if op == 'add' else smax(D[s], -d, k)


def bezier(p, n=10):
    p = np.asarray(p, float); t = np.linspace(0, 1, n)[:, None]
    if len(p) == 3: return (1 - t) ** 2 * p[0] + 2 * t * (1 - t) * p[1] + t ** 2 * p[2]
    return (1 - t) ** 3 * p[0] + 3 * t * (1 - t) ** 2 * p[1] + 3 * t ** 2 * (1 - t) * p[2] + t ** 3 * p[3]


def rot(ax, deg):
    c, s = np.cos(np.radians(deg)), np.sin(np.radians(deg))
    return {'x': np.array([[1, 0, 0], [0, c, -s], [0, s, c]]), 'y': np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]), 'z': np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])}[ax]


def ellipsoid(F, D, c, r, k=0.0, op='add', R=None, margin=0.06):
    c, r = np.asarray(c, float), np.asarray(r, float)
    m = r.max() + margin + k
    s = F.block(c - m, c + m)
    X, Y, Z = F.pts(s)
    q = [X - c[0], Y - c[1], Z - c[2]]
    if R is not None: q = [R[0, i] * q[0] + R[1, i] * q[1] + R[2, i] * q[2] for i in range(3)]
    k0 = np.sqrt((q[0] / r[0]) ** 2 + (q[1] / r[1]) ** 2 + (q[2] / r[2]) ** 2)
    k1 = np.sqrt((q[0] / r[0] ** 2) ** 2 + (q[1] / r[1] ** 2) ** 2 + (q[2] / r[2] ** 2) ** 2) + 1e-9
    d = k0 * (k0 - 1) / k1
    D[s] = smin(D[s], d, k) if op == 'add' else smax(D[s], -d, k)


class Profile:
    """Perfil torneado: polígono (r, y) com cantos arredondados, convertido em SDF de revolução."""

    def __init__(self, pts, r=0.006, res=0.0035):
        poly = Polygon([(-0.4, pts[0][1])] + [tuple(p) for p in pts] + [(-0.4, pts[-1][1])]).buffer(0)
        if r: poly = poly.buffer(-r).buffer(2 * r).buffer(-r)
        x0, y0, x1, y1 = poly.bounds
        self.res = res; self.y0 = y0 - 0.12; self.r1 = x1 + 0.3
        rr = np.arange(-3 * res, self.r1, res); yy = np.arange(self.y0, y1 + 0.12, res)
        self.r0 = rr[0]
        R, Y = np.meshgrid(rr, yy, indexing='ij')
        c = np.asarray(poly.exterior.segmentize(0.03).coords)
        d2 = np.full(R.shape, 1e9)
        for (ax, ay), (bx, by) in zip(c[:-1], c[1:]):
            ex, ey = bx - ax, by - ay; l2 = ex * ex + ey * ey
            if l2 < 1e-14: continue
            t = np.clip(((R - ax) * ex + (Y - ay) * ey) / l2, 0, 1)
            d2 = np.minimum(d2, (R - ax - t * ex) ** 2 + (Y - ay - t * ey) ** 2)
        d = np.sqrt(d2); d[contains_xy(poly, R, Y)] *= -1
        self.d = d.astype(np.float32); self.coef = ndi.spline_filter(self.d, order=3)

    def at(self, F, s=(slice(None),) * 3):
        X, Y, Z = F.pts(s)
        R = np.sqrt(X * X + Z * Z)
        R = np.broadcast_to(R, (R.shape[0], Y.shape[1], R.shape[2]))
        Yb = np.broadcast_to(Y, R.shape)
        return ndi.map_coordinates(self.coef, [(R - self.r0) / self.res, (Yb - self.y0) / self.res], order=3, mode='nearest', prefilter=False).astype(np.float32)


def torus(F, D, y, R, r, k=0.0, sy=1.0):
    s = F.block([-R - r - .08, y - r - .08, -R - r - .08], [R + r + .08, y + r + .08, R + r + .08])
    X, Y, Z = F.pts(s)
    D[s] = smin(D[s], np.sqrt((np.sqrt(X * X + Z * Z) - R) ** 2 + ((Y - y) / sy) ** 2) - r, k)


def polar(F, s):
    X, Y, Z = F.pts(s)
    R = np.sqrt(X * X + Z * Z); A = np.arctan2(Z, X)
    shp = (X.shape[0], Y.shape[1], Z.shape[2])
    return np.broadcast_to(R, shp), np.broadcast_to(Y, shp), np.broadcast_to(A, shp)


def mesh(F, D, sigma=0.55):
    """Marching cubes com normais pelo gradiente do campo. Devolve vértices, faces, normais e curvatura."""
    from skimage.measure import marching_cubes
    D = np.clip(D, -0.08, 0.08)
    G = ndi.gaussian_filter(D, sigma)
    v, f, _, _ = marching_cubes(G, 0.0)
    return v, f, G


def sample(F, G, vox):
    g = np.stack([ndi.map_coordinates(np.gradient(G, axis=i), vox.T, order=1, mode='nearest') for i in range(3)], 1)
    g /= np.linalg.norm(g, axis=1, keepdims=True) + 1e-9
    lap = ndi.map_coordinates(ndi.gaussian_laplace(G, 1.6), vox.T, order=1, mode='nearest') / F.dx
    return g, lap
