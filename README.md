# harsh

Text-free animated 3D landing page.

- `index.html` – the built page (self-contained, open it directly in a browser)
- `demo-v1.html` – first 2D demo
- `src/` – sources: `main.js` (three.js scene, scroll camera, effects), `style.css`, `page.html`
- `assets/person.glb` – the 3D model (embedded into `index.html` at build time)

Rebuild after editing `src/`:

```bash
npm install
npm run build
```
