import sys, numpy as np, cv2, onnxruntime as ort
from scipy import ndimage

SRC = sys.argv[1]
OUT = sys.argv[2]
img = cv2.cvtColor(cv2.imread(SRC), cv2.COLOR_BGR2RGB)
H, W = img.shape[:2]
P = ['CPUExecutionProvider']

def norm(x, mean, std):
    x = x.astype(np.float32) / 255.0
    return ((x - mean) / std).transpose(2, 0, 1)[None].astype(np.float32)

# --- person segmentation (two models, combined) ---
def run_seg(model, size, mean, std, name):
    s = ort.InferenceSession(f'models/{model}.onnx', providers=P)
    x = norm(cv2.resize(img, (size, size), interpolation=cv2.INTER_AREA), mean, std)
    o = s.run(None, {s.get_inputs()[0].name: x})[0][0, 0]
    o = (o - o.min()) / (o.max() - o.min() + 1e-8)
    return cv2.resize(o, (W, H), interpolation=cv2.INTER_LINEAR)

hs = run_seg('u2net_human_seg', 320, np.array([0.485, 0.456, 0.406]), np.array([0.229, 0.224, 0.225]), 'h')
isn = run_seg('isnet-general-use', 1024, np.array([0.5, 0.5, 0.5]), np.array([1.0, 1.0, 1.0]), 'i')
np.save(f'{OUT}/seg_h.npy', hs); np.save(f'{OUT}/seg_i.npy', isn)

# all people mask (for inpainting background people) & main subject
allp = (hs > 0.5)
lab, n = ndimage.label(allp)
sizes = ndimage.sum(allp, lab, range(1, n + 1))
main_id = 1 + int(np.argmax(sizes))
main_bin = lab == main_id
# soft alpha for main subject: isnet detail restricted near the main blob
near = cv2.dilate(main_bin.astype(np.uint8), np.ones((25, 25), np.uint8)) > 0
alpha = np.where(near, np.maximum(isn, hs), 0)
alpha = np.where(near, alpha, 0).astype(np.float32)
# keep only the main connected component of the final alpha
ab = alpha > 0.5
lab2, n2 = ndimage.label(ab)
s2 = ndimage.sum(ab, lab2, range(1, n2 + 1))
keep = lab2 == (1 + int(np.argmax(s2)))
keep = ndimage.binary_fill_holes(keep)
alpha = np.where(cv2.dilate(keep.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0, alpha, 0)
alpha[keep] = np.maximum(alpha[keep], 0.0)
np.save(f'{OUT}/alpha.npy', alpha)
others = allp & ~near
np.save(f'{OUT}/others.npy', others)
print('people components:', n, 'sizes', sorted(sizes.astype(int))[-8:])

# --- depth (Depth Anything V2, relative inverse depth) on square-padded image ---
s = ort.InferenceSession('models/depth_anything_v2_vitb.onnx', providers=P)
def depth_of(rgb):
    h, w = rgb.shape[:2]
    x = norm(cv2.resize(rgb, (518, 518), interpolation=cv2.INTER_CUBIC),
             np.array([0.485, 0.456, 0.406]), np.array([0.229, 0.224, 0.225]))
    d = s.run(None, {s.get_inputs()[0].name: x})[0][0]
    return cv2.resize(d, (w, h), interpolation=cv2.INTER_CUBIC)

# crop around subject, pad to square so proportions are kept
ys, xs = np.where(keep)
y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
m = 40
y0, y1 = max(0, y0 - m), min(H, y1 + m); x0, x1 = max(0, x0 - m), min(W, x1 + m)
crop = img[y0:y1, x0:x1]
ch, cw = crop.shape[:2]
side = max(ch, cw)
pad = np.full((side, side, 3), 0, np.uint8)
px0 = (side - cw) // 2
# fill padding with the real surrounding image where available (better context than black)
sx0 = max(0, x0 - px0); sx1 = min(W, sx0 + side)
ctx = img[y0:y1, sx0:sx1]
pad[:ch, :ctx.shape[1]] = ctx
# shift so the crop lands at px0
off = x0 - sx0
d_sq = depth_of(pad)
d = np.zeros((H, W), np.float32)
d[y0:y1, x0:x1] = d_sq[:ch, off:off + cw]
np.save(f'{OUT}/depth.npy', d)
np.save(f'{OUT}/bbox.npy', np.array([y0, y1, x0, x1]))

# previews
dv = d.copy(); dv[~keep] = np.nan
lo, hi = np.nanpercentile(dv, 1), np.nanpercentile(dv, 99)
vis = np.nan_to_num((dv - lo) / (hi - lo)).clip(0, 1)
cv2.imwrite(f'{OUT}/prev_depth.png', cv2.applyColorMap((vis * 255).astype(np.uint8), cv2.COLORMAP_INFERNO))
cut = np.dstack([img, (alpha * 255).astype(np.uint8)])
cv2.imwrite(f'{OUT}/prev_cutout.png', cv2.cvtColor(cut, cv2.COLOR_RGBA2BGRA))
ov = img.copy(); ov[others] = [255, 0, 0]
cv2.imwrite(f'{OUT}/prev_others.jpg', cv2.cvtColor(ov, cv2.COLOR_RGB2BGR))
print('done', d.min(), d.max())
