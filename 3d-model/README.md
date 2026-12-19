# 3D model from photo

- `person.glb` – textured 3D figure (1.75 m tall, standing on a round base). Background and other people removed.
  Open it in Windows 3D Viewer, Blender (File → Import → glTF), https://gltf-viewer.donmccurdy.com, or any glTF viewer.
- `cutout.png` – the person cut out of the photo on a transparent background.
- `scripts/` – how it was made:
  1. `step1_seg_depth.py` – person segmentation (U²-Net human + IS-Net) and depth estimation (Depth Anything V2).
  2. `step2_mesh.py` – builds a closed mesh: front surface from the depth map, rounded back, photo texture on the front,
     clothing colours on the back.

Built from a single photo, so the back and sides are estimated, not scanned.
