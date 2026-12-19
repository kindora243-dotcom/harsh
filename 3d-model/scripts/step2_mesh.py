"""Build a closed, textured 3D figure (GLB) from photo + alpha + depth."""
import sys, numpy as np, cv2, trimesh
from scipy import ndimage
from PIL import Image

SRC, W_DIR, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
STEP = int(sys.argv[4]) if len(sys.argv) > 4 else 3
img = cv2.cvtColor(cv2.imread(SRC), cv2.COLOR_BGR2RGB)
H, W = img.shape[:2]
alpha = np.load(f'{W_DIR}/alpha.npy')
depth = np.load(f'{W_DIR}/depth.npy')

# ---- clean mask: main blob, holes filled, slight erosion to kill halo ----
m = alpha > 0.5
lab, n = ndimage.label(m)
m = lab == (1 + np.argmax(ndimage.sum(m, lab, range(1, n + 1))))
m = ndimage.binary_fill_holes(m)
m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
m = cv2.erode(m, np.ones((3, 3), np.uint8)) > 0
ys, xs = np.where(m)
top, bot, left, right = ys.min(), ys.max(), xs.min(), xs.max()
HEIGHT_M = 1.75                       # figure height in metres
px = HEIGHT_M / (bot - top)           # metres per pixel

# ---- texture bleed: extend colours outward so rim texels are never background ----
def bleed(rgb, mask):
    """Every pixel outside the mask takes the colour of its nearest pixel inside (whole texture),
    so mipmapped sampling at the silhouette never picks up the photo background."""
    _, (iy, ix) = ndimage.distance_transform_edt(~mask, return_indices=True)
    out = rgb[iy, ix]
    soft = cv2.GaussianBlur(out, (0, 0), 4)
    return np.where(mask[..., None], rgb, soft).astype(np.uint8)

m_in = cv2.erode(m.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0   # rim texels come from inside, not the light floor halo
front_tex = bleed(img, m_in)

# ---- back texture: no detail, region colours; head -> hair colour ----
rows = m.sum(1).astype(float)
upper = np.arange(H) < top + 0.28 * (bot - top)
cand = np.where(upper & (np.arange(H) > top + 0.08 * (bot - top)), rows, np.inf)
neck_y = int(np.argmin(cand))                        # narrowest row under head = neck
hair_px = img[(np.arange(H)[:, None] < top + 0.06 * (bot - top)) & m]
hair = np.median(hair_px, 0)
hh = bot - top
Y = np.arange(H)[:, None] * np.ones((1, W), int)
lab_img = cv2.cvtColor(img, cv2.COLOR_RGB2LAB).astype(np.float32)
# jacket colour: outer parts of the rows just below the shoulders (sleeves)
jm = np.zeros_like(m)
for y in range(int(top + 0.25 * hh), int(top + 0.40 * hh)):
    xs_ = np.where(m[y])[0]
    if len(xs_) > 10:
        w_ = xs_.max() - xs_.min()
        jm[y, xs_.min() + 5: xs_.min() + int(0.18 * w_)] = True
        jm[y, xs_.max() - int(0.18 * w_): xs_.max() - 5] = True
jacket = np.median(img[jm & m], 0)
pants_rows = (Y > top + 0.72 * hh) & (Y < top + 0.85 * hh) & m
pants = np.median(img[pants_rows], 0)
jl = np.median(lab_img[jm & m], 0); pl = np.median(lab_img[pants_rows], 0)
closer_p = (np.linalg.norm(lab_img - pl, axis=2) < np.linalg.norm(lab_img - jl, axis=2)) & m
frac = closer_p.sum(1) / np.maximum(m.sum(1), 1)
hem = next(y for y in range(int(top + 0.42 * hh), bot) if frac[y:y + 25].min() > 0.6)
shoe_y = int(bot - 0.035 * hh)

# folds/shading from the front, very soft, applied to flat region colours
lum = cv2.GaussianBlur(cv2.cvtColor(img, cv2.COLOR_RGB2GRAY).astype(np.float32), (0, 0), 18)
lum_ref = np.median(lum[m]); shade = np.clip(1 + 0.25 * (lum / lum_ref - 1), 0.85, 1.15)
rng = np.random.default_rng(0)
grain = cv2.GaussianBlur(rng.normal(0, 1, (H, W)).astype(np.float32), (0, 0), 1.0) * 6
back = np.zeros_like(img, np.float32)
back[:] = jacket
back[Y > hem] = pants
back[Y <= neck_y] = hair
back = back * shade[..., None] + grain[..., None]
shoes = cv2.GaussianBlur(img, (0, 0), 3).astype(np.float32)
back[Y > shoe_y] = shoes[Y > shoe_y]
back = cv2.GaussianBlur(np.clip(back, 0, 255), (0, 0), 1.5)
back = np.clip(back * 0.9, 0, 255).astype(np.uint8)          # slightly darker: faces away from the light
print('hem', hem, 'shoe_y', shoe_y, 'jacket', jacket, 'pants', pants)
back_tex = bleed(back, m_in)
atlas = np.hstack([front_tex, back_tex])           # [front | back]
cv2.imwrite(f'{W_DIR}/atlas_prev.jpg', cv2.cvtColor(cv2.resize(atlas, (W // 2, H // 4)), cv2.COLOR_RGB2BGR))

# ---- geometry ----
dist = ndimage.distance_transform_edt(m) * px                 # metres to silhouette
R = 0.15
infl = np.sqrt(np.clip(2 * R * np.minimum(dist, R) - np.minimum(dist, R) ** 2, 0, None))

# depth detail: remove camera-tilt plane, keep relief (face, hands, jacket)
d = depth.astype(np.float64)
yy, xx = np.mgrid[0:H, 0:W]
A = np.c_[yy[m], xx[m], np.ones(m.sum())]
coef, *_ = np.linalg.lstsq(A, d[m], rcond=None)
res = d - (coef[0] * yy + coef[1] * xx + coef[2])
res = np.where(m, res, 0)
# low-frequency removed too (that's what inflation provides), keep mid/high frequency
lowf = cv2.GaussianBlur(res.astype(np.float32), (0, 0), 60)
wsum = cv2.GaussianBlur(m.astype(np.float32), (0, 0), 60) + 1e-6
res = res - (lowf / wsum) * 0.6
lo, hi = np.percentile(res[m], [2, 98])
res_n = np.clip((res - lo) / (hi - lo), 0, 1) - 0.5           # -0.5..0.5
DETAIL = 0.10
fade = np.clip(dist / 0.03, 0, 1)                             # detail fades to zero at rim
z_front = infl + DETAIL * res_n * fade
z_front = cv2.GaussianBlur(z_front.astype(np.float32), (0, 0), 1.2)
z_back = -cv2.GaussianBlur((infl * 0.95).astype(np.float32), (0, 0), 3)

# ---- grid sampling ----
gy = np.arange(top - STEP, bot + 2 * STEP, STEP); gx = np.arange(left - STEP, right + 2 * STEP, STEP)
gy = gy[(gy >= 0) & (gy < H)]; gx = gx[(gx >= 0) & (gx < W)]
GY, GX = np.meshgrid(gy, gx, indexing='ij')
gm = m[GY, GX]
gm = ndimage.binary_opening(gm, iterations=1)
lab, n = ndimage.label(gm)
gm = lab == (1 + np.argmax(ndimage.sum(gm, lab, range(1, n + 1))))
# boundary vertices: in mask with a 4-neighbour outside
pad = np.pad(gm, 1)
interior = pad[1:-1, 1:-1] & pad[:-2, 1:-1] & pad[2:, 1:-1] & pad[1:-1, :-2] & pad[1:-1, 2:]
border = gm & ~interior

nf = gm.sum()
idx_f = -np.ones(gm.shape, int); idx_f[gm] = np.arange(nf)
idx_b = idx_f.copy()
nb_only = (gm & ~border).sum()
idx_b[gm & ~border] = nf + np.arange(nb_only)                 # back shares border verts with front

X = (GX - (left + right) / 2) * px
Y = (bot - GY) * px                                           # feet at y=0
zf = np.where(border, 0, z_front[GY, GX]); zb = z_back[GY, GX]
Vf = np.c_[X[gm], Y[gm], zf[gm]]
Vb = np.c_[X[gm & ~border], Y[gm & ~border], zb[gm & ~border]]
V = np.vstack([Vf, Vb])
u = GX / W; v = 1 - GY / H
UVf = np.c_[u[gm] * 0.5, v[gm]]
UVb = np.c_[0.5 + u[gm & ~border] * 0.5, v[gm & ~border]]
UV = np.vstack([UVf, UVb])

def quads(ix, flip):
    a, b, c, d = ix[:-1, :-1], ix[:-1, 1:], ix[1:, :-1], ix[1:, 1:]
    F = []
    for t in ([a, c, b], [b, c, d]):
        ok = (t[0] >= 0) & (t[1] >= 0) & (t[2] >= 0)
        tri = np.stack([x[ok] for x in t], 1)
        F.append(tri[:, ::-1] if flip else tri)
    # quads with 3 of 4 corners: add the triangle the standard split misses
    for t, miss in (([a, c, d], b), ([a, d, b], c)):
        ok = (t[0] >= 0) & (t[1] >= 0) & (t[2] >= 0) & (miss < 0)
        tri = np.stack([x[ok] for x in t], 1)
        F.append(tri[:, ::-1] if flip else tri)
    return np.vstack(F)

Ff = quads(idx_f, flip=False)
Fb = quads(idx_b, flip=True)
F = np.vstack([Ff, Fb])

# Front faces see +z: y grows upward while row index grows downward, check winding
mesh_tmp = trimesh.Trimesh(V, Ff, process=False)
if np.mean(mesh_tmp.face_normals[:, 2]) < 0:
    F = F[:, ::-1]

Image.fromarray(atlas).save(f'{W_DIR}/atlas.jpg', quality=90)
tex = Image.open(f'{W_DIR}/atlas.jpg')
mat = trimesh.visual.material.PBRMaterial(baseColorTexture=tex, metallicFactor=0.0, roughnessFactor=0.85, doubleSided=False)
body = trimesh.Trimesh(V, F, visual=trimesh.visual.TextureVisuals(uv=UV, material=mat), process=False)
trimesh.smoothing.filter_taubin(body, iterations=4)          # soften grid stair-steps


# pedestal (round base) under the feet
base = trimesh.creation.cylinder(radius=0.4, height=0.04, sections=96)
base.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, [1, 0, 0]))
base.apply_translation([0, -0.02, 0.0])
base.visual = trimesh.visual.ColorVisuals(base, face_colors=[58, 58, 64, 255])

scene = trimesh.Scene()
scene.add_geometry(body, node_name='person')
scene.add_geometry(base, node_name='base')
scene.export(OUT)
print('verts', len(V), 'faces', len(F), 'watertight', body.is_watertight, 'neck_y', neck_y)
