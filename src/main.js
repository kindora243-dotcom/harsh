import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isTouch = matchMedia('(pointer: coarse)').matches;
const { clamp, lerp, smoothstep } = THREE.MathUtils;

/* ================================================================
   Renderer, scene, lights
   ================================================================ */
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
scene.background = (() => {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 512;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, '#6f906f');
  gr.addColorStop(0.55, '#a4b08e');
  gr.addColorStop(1, '#dbd3b5');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

scene.add(new THREE.HemisphereLight(0xffffff, 0x404040, 0.9));
const key = new THREE.DirectionalLight(0xffd9c6, 2.3);
key.position.set(5, 8, 5);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -5, right: 5, top: 6, bottom: -4, near: 1, far: 25 });
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.03;
scene.add(key);
const fill = new THREE.DirectionalLight(0x9fc6ff, 1.9);
fill.position.set(-5, 4, -4);
scene.add(fill);
const rim = new THREE.DirectionalLight(0xfff1dc, 1.4);
rim.position.set(-1, 4, -7);
scene.add(rim);

/* ================================================================
   Materials
   ================================================================ */
const mat = {
  skin: new THREE.MeshPhysicalMaterial({ color: 0xf0b494, roughness: 0.55, sheen: 0.7, sheenColor: new THREE.Color(0xffc3a6), sheenRoughness: 0.5 }),
  nose: new THREE.MeshPhysicalMaterial({ color: 0xeb9c80, roughness: 0.5, sheen: 0.6, sheenColor: new THREE.Color(0xffb59a) }),
  eye: new THREE.MeshPhysicalMaterial({ color: 0xfbfaf6, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 }),
  iris: new THREE.MeshPhysicalMaterial({ color: 0x5a3a26, roughness: 0.2, clearcoat: 1 }),
  pupil: new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: 0.15 }),
  glint: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  hair: new THREE.MeshStandardMaterial({ color: 0x2a221e, roughness: 0.75 }),
  mouth: new THREE.MeshStandardMaterial({ color: 0x7a2c2c, roughness: 0.5 }),
  tee: new THREE.MeshStandardMaterial({ color: 0x2f3a4a, roughness: 0.92 }),
  teeTrim: new THREE.MeshStandardMaterial({ color: 0x3c495c, roughness: 0.9 }),
  pom: new THREE.MeshStandardMaterial({ color: 0xf4ead5, roughness: 1 }),
};
// knit rib bump texture for the beanie
const ribs = (() => {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 8;
  const g = c.getContext('2d');
  for (let x = 0; x < 256; x += 8) {
    const gr = g.createLinearGradient(x, 0, x + 8, 0);
    gr.addColorStop(0, '#000'); gr.addColorStop(0.5, '#fff'); gr.addColorStop(1, '#000');
    g.fillStyle = gr; g.fillRect(x, 0, 8, 8);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
})();
mat.beanie = new THREE.MeshStandardMaterial({ color: 0xe8603f, roughness: 0.95, bumpMap: ribs, bumpScale: 3 });
mat.band = mat.beanie.clone();
mat.band.bumpMap = ribs.clone();
mat.band.bumpMap.repeat.set(3, 1);
mat.band.bumpMap.needsUpdate = true;

const mesh = (geo, m, parent, cast = true) => {
  const o = new THREE.Mesh(geo, m);
  o.castShadow = cast;
  o.receiveShadow = true;
  if (parent) parent.add(o);
  return o;
};
const blushMat = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,120,104,0.55)');
  gr.addColorStop(1, 'rgba(255,120,104,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false });
})();

/* ================================================================
   Character (built from primitives)
   ================================================================ */
const hero = new THREE.Group();
scene.add(hero);

// --- body
const body = new THREE.Group();
hero.add(body);
const torso = mesh(new THREE.CapsuleGeometry(0.62, 0.7, 12, 40), mat.tee, body);
torso.position.y = -0.35;
torso.scale.set(1.55, 1, 0.85);
const collar = mesh(new THREE.TorusGeometry(0.34, 0.065, 14, 48), mat.teeTrim, body);
collar.rotation.x = Math.PI / 2;
collar.position.set(0, 0.56, 0.02);
const neck = mesh(new THREE.CylinderGeometry(0.29, 0.33, 0.8, 32), mat.skin, body);
neck.position.set(0, 0.72, -0.02);

// --- head
const head = new THREE.Group();
const ELL = new THREE.Vector3(0.95, 1.05, 0.97); // skull ellipsoid scale
const skull = mesh(new THREE.SphereGeometry(1, 72, 72), mat.skin, head);
skull.scale.copy(ELL);
const jaw = mesh(new THREE.SphereGeometry(0.78, 64, 64), mat.skin, head);
jaw.position.set(0, -0.32, 0.18);
jaw.scale.set(1.08, 0.95, 0.95);
for (const s of [-1, 1]) {
  const ear = mesh(new THREE.SphereGeometry(0.26, 32, 32), mat.skin, head);
  ear.position.set(s * 0.93, -0.02, -0.02);
  ear.scale.set(0.55, 1, 0.62);
  ear.rotation.z = s * -0.2;
  const burn = mesh(new THREE.CapsuleGeometry(0.07, 0.22, 6, 12), mat.hair, head);
  burn.position.set(s * 0.86, 0.3, 0.2);
  burn.rotation.z = s * 0.15;
}
const nose = mesh(new THREE.SphereGeometry(0.18, 40, 40), mat.nose, head);
nose.position.set(0, -0.1, 1.0);
nose.scale.set(0.95, 1.05, 1.2);

// blush placed on the skull surface, facing outward
for (const s of [-1, 1]) {
  const b = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), blushMat);
  const p = new THREE.Vector3(s * 0.52, -0.28, 0);
  p.z = 0.97 * Math.sqrt(Math.max(0, 1 - (p.x / 0.95) ** 2 - (p.y / 1.05) ** 2)) + 0.03;
  b.position.copy(p);
  b.lookAt(p.clone().add(new THREE.Vector3(p.x / 0.9, p.y / 1.1, p.z / 0.94).normalize()));
  head.add(b);
}

// eyes: eyeball + iris + pupil rotate inside a socket; lids and glint stay put
const eyes = [];
for (const s of [-1, 1]) {
  const socket = new THREE.Group();
  socket.position.set(s * 0.34, 0.15, 0.78);
  head.add(socket);
  const look = new THREE.Group();
  socket.add(look);
  mesh(new THREE.SphereGeometry(0.24, 48, 48), mat.eye, look, false);
  const iris = mesh(new THREE.SphereGeometry(0.243, 48, 16, 0, Math.PI * 2, 0, 0.46), mat.iris, look, false);
  iris.rotation.x = Math.PI / 2;
  const pupil = mesh(new THREE.SphereGeometry(0.246, 48, 12, 0, Math.PI * 2, 0, 0.22), mat.pupil, look, false);
  pupil.rotation.x = Math.PI / 2;
  const glint = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 12), mat.glint);
  glint.position.set(0.07, 0.09, 0.22);
  socket.add(glint);
  const lid = new THREE.Group();
  socket.add(lid);
  mesh(new THREE.SphereGeometry(0.258, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), mat.skin, lid, false).material.side = THREE.DoubleSide;
  const low = mesh(new THREE.SphereGeometry(0.255, 48, 24, 0, Math.PI * 2, Math.PI * 0.64, Math.PI * 0.36), mat.skin, socket, false);
  low.rotation.x = 0.15;
  const brow = mesh(new THREE.CapsuleGeometry(0.05, 0.26, 6, 16), mat.hair, head);
  brow.rotation.z = Math.PI / 2 + s * 0.12;
  brow.position.set(s * 0.36, 0.5, 0.82);
  brow.rotation.y = s * 0.35;
  eyes.push({ look, lid, brow, s });
}
const LID_OPEN = -0.62, LID_CLOSED = 0.42;

// mouth: a smile arc plus an "o" that takes over when scrolling fast
const smile = mesh(new THREE.TorusGeometry(0.19, 0.045, 16, 48, Math.PI), mat.mouth, head, false);
smile.rotation.set(-0.25, 0, Math.PI);
smile.position.set(0, -0.44, 0.9);
smile.scale.set(1, 0.6, 1);
const ooh = mesh(new THREE.SphereGeometry(0.1, 32, 32), mat.mouth, head, false);
ooh.position.set(0, -0.52, 0.86);
ooh.scale.setScalar(0.001);

// beanie (tilted back) with folded band and a springy pompom
const beanie = new THREE.Group();
beanie.scale.copy(ELL);
beanie.rotation.x = -0.25;
head.add(beanie);
const cap = mesh(new THREE.SphereGeometry(1.07, 72, 40, 0, Math.PI * 2, 0, Math.PI * 0.37), mat.beanie, beanie);
cap.material.bumpMap.repeat.set(6, 1);
const band = mesh(new THREE.CylinderGeometry(1.0, 1.06, 0.34, 72, 1, true), mat.band, beanie);
band.position.y = Math.cos(Math.PI * 0.37) * 1.07 - 0.02;
band.material.side = THREE.DoubleSide;
const bandLip = mesh(new THREE.TorusGeometry(1.06, 0.06, 12, 96), mat.band, beanie);
bandLip.rotation.x = Math.PI / 2;
bandLip.position.y = band.position.y - 0.17;
const pomPivot = new THREE.Group();
pomPivot.position.y = 1.07;
beanie.add(pomPivot);
const pomGeo = mergeVertices(new THREE.IcosahedronGeometry(0.3, 5));
{
  const p = pomGeo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.multiplyScalar(1 + Math.sin(v.x * 90) * Math.cos(v.y * 83) * Math.sin(v.z * 97) * 0.07 + (Math.random() - 0.5) * 0.05);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  pomGeo.computeVertexNormals();
}
const pom = mesh(pomGeo, mat.pom, pomPivot);
pom.position.y = 0.26;
pom.scale.set(1 / ELL.x, 1 / ELL.y, 1 / ELL.z);

head.position.y = 1.62;
hero.add(head);

/* ================================================================
   Floating props (focus anchors) + drifting dust
   ================================================================ */
const props = new THREE.Group();
scene.add(props);
const prop = (geo, color, pos, extra = {}) => {
  const m = mesh(geo, new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, clearcoat: 0.6, ...extra }), props);
  m.position.copy(pos);
  m.userData.base = pos.clone();
  m.userData.phase = Math.random() * 6;
  return m;
};
const torus = prop(new THREE.TorusGeometry(0.42, 0.17, 32, 80), 0xff7a59, new THREE.Vector3(2.4, 2.5, -0.6));
const cube = prop(new RoundedBoxGeometry(0.75, 0.75, 0.75, 6, 0.16), 0xffd166, new THREE.Vector3(-2.3, 0.35, 0.9));
const planet = prop(new THREE.SphereGeometry(0.38, 48, 48), 0x7cc6fe, new THREE.Vector3(-1.9, 3.1, -1.6));
const ring = mesh(new THREE.TorusGeometry(0.62, 0.035, 12, 96), new THREE.MeshStandardMaterial({ color: 0xf4ead5, roughness: 0.4 }), planet);
ring.rotation.x = Math.PI / 2.4;
const gem = prop(new THREE.IcosahedronGeometry(0.42, 0), 0xb39ddb, new THREE.Vector3(2.1, 0.05, 1.3), { flatShading: true });
const pill = prop(new THREE.CapsuleGeometry(0.14, 0.42, 8, 24), 0xf4ead5, new THREE.Vector3(-0.9, 3.5, 1.1));
const floaters = [torus, cube, planet, gem, pill];

const DUST = 70;
const dust = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 10), new THREE.MeshBasicMaterial({ color: 0xfff6e2 }), DUST);
const dustData = Array.from({ length: DUST }, () => ({
  p: new THREE.Vector3((Math.random() - 0.5) * 12, Math.random() * 6 - 1.5, (Math.random() - 0.5) * 9 - 1),
  r: 0.012 + Math.random() * 0.03,
  sp: 0.15 + Math.random() * 0.35,
  ph: Math.random() * 6.28,
}));
scene.add(dust);
const dm = new THREE.Matrix4(), dq = new THREE.Quaternion(), ds = new THREE.Vector3(), dp = new THREE.Vector3();

/* ================================================================
   Camera path: one stop per section
   ================================================================ */
const camera = new THREE.PerspectiveCamera(24, innerWidth / innerHeight, 0.1, 200);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const HEAD = V(0, 1.65, 0.4);
const STOPS = [
  { pos: V(0, 1.35, 10.5), tgt: V(0, 1.15, 0), focus: HEAD, ap: 0.0035 },               // hero
  { pos: V(-3.1, 2.0, 6.0), tgt: V(-0.2, 1.7, 0.4), focus: V(0, 1.78, 0.9), ap: 0.009 },  // face close-up
  { pos: V(4.9, 2.7, 5.2), tgt: V(1.5, 2.15, 0), focus: torus.position, ap: 0.008 },      // torus
  { pos: V(1.5, -0.7, 6.6), tgt: V(0, 2.3, 0), focus: V(0, 3.05, -0.1), ap: 0.008 },      // looking up at pompom
  { pos: V(-5.4, 3.5, 5.0), tgt: V(-1.3, 0.9, 0.4), focus: cube.position, ap: 0.008 },    // cube
  { pos: V(3.8, 1.9, 13.5), tgt: V(1.6, 1.4, 0), focus: HEAD, ap: 0.0035 },               // works (wide)
];
const posCurve = new THREE.CatmullRomCurve3(STOPS.map((s) => s.pos), false, 'centripetal');
const tgtCurve = new THREE.CatmullRomCurve3(STOPS.map((s) => s.tgt), false, 'centripetal');

/* ================================================================
   Post: depth of field → tone map → grain/vignette
   ================================================================ */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bokeh = new BokehPass(scene, camera, { focus: 10, aperture: 0.004, maxblur: 0.009 });
composer.addPass(bokeh);
composer.addPass(new OutputPass());
const grain = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } },
  vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes; varying vec2 vUv;
    float h(vec2 p){ p = fract(p*vec2(.1031,.1030)); p += dot(p, p.yx+33.33); return fract((p.x+p.y)*p.x); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float n = h(floor(vUv*uRes) + floor(uTime*24.)*vec2(17.,31.)) - .5;
      c.rgb += n * .085;
      float d = distance(vUv, vec2(.5));
      c.rgb *= mix(1., .72, smoothstep(.35, .95, d));
      gl_FragColor = c;
    }`,
});
composer.addPass(grain);

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  grain.uniforms.uRes.value.set(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
  measure();
}

/* ================================================================
   Page / scroll wiring
   ================================================================ */
const $ = (s) => document.querySelector(s);
const entries = [...document.querySelectorAll('.entry')];
const works = $('.works'), track = $('.track'), wprog = $('.wprog span');
const dots = [...document.querySelectorAll('.rail i')], railFill = $('.rail b'), rail = $('.rail');
const scrim = $('.scrim'), fog = $('.fog'), chrome = $('.chrome'), sig = $('.sig'), cue = $('.cue');
const footer = $('footer'), cursor = $('.cursor');
let anchors = [], worksTop = 0, worksLen = 1, trackShift = 0;

function measure() {
  const vh = innerHeight;
  trackShift = Math.max(0, track.scrollWidth - innerWidth);
  works.style.height = `${vh + trackShift + vh * 0.35}px`;
  const top = (el) => el.getBoundingClientRect().top + scrollY;
  anchors = [0, ...entries.map((e) => top(e) - vh * 0.3), top(works)];
  worksTop = top(works);
  worksLen = Math.max(1, works.offsetHeight - vh);
}

const DWELL = 0.3;
const dwell = (t) => (t < DWELL ? 0 : t > 1 - DWELL ? 1 : smoothstep((t - DWELL) / (1 - 2 * DWELL), 0, 1));
function scrollStop() {
  const y = scrollY;
  for (let i = 0; i < anchors.length - 1; i++) {
    if (y <= anchors[i + 1]) return i + dwell(clamp((y - anchors[i]) / Math.max(1, anchors[i + 1] - anchors[i]), 0, 1));
  }
  return anchors.length - 1;
}

// pointer
const mouse = new THREE.Vector2(0, 0), smouse = new THREE.Vector2(0, 0);
let cx = innerWidth / 2, cy = innerHeight / 2, crx = cx, cry = cy;
addEventListener('pointermove', (e) => {
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  cx = e.clientX; cy = e.clientY;
  cursor.classList.add('live');
}, { passive: true });
document.querySelectorAll('a,button').forEach((el) => {
  el.addEventListener('pointerenter', () => cursor.classList.add('big'));
  el.addEventListener('pointerleave', () => cursor.classList.remove('big'));
});
document.querySelectorAll('a[href="#"]').forEach((a) => a.addEventListener('click', (e) => e.preventDefault()));
$('.top').addEventListener('click', () => scrollTo({ top: 0, behavior: 'smooth' }));
$('.hud .logo').addEventListener('click', () => scrollTo({ top: 0, behavior: 'smooth' }));

new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && footer.classList.add('on')), { threshold: 0.3 }).observe(footer);

/* ================================================================
   Animation loop
   ================================================================ */
const clock = new THREE.Clock();
let s = 0, lastS = 0, vel = 0;
let nextBlink = 1.5, blinkT = -1;
const pomSpring = { x: 0, vx: 0, z: 0, vz: 0 };
const ray = new THREE.Raycaster();
const lookPt = new THREE.Vector3(), tmp = new THREE.Vector3(), off = new THREE.Vector3();
const qPrev = new THREE.Quaternion(), qT = new THREE.Quaternion(), qI = new THREE.Quaternion(), qTmp = new THREE.Quaternion();
const para = new THREE.Euler(0, 0, 0, 'YXZ'), paraQ = new THREE.Quaternion();
const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3(), focusPt = new THREE.Vector3(), camDir = new THREE.Vector3();
const EYE_MAX = 0.55;

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  const vh = innerHeight;

  // --- scroll → stop index (smoothed)
  const target = scrollStop();
  s += (target - s) * (reduce ? 1 : 1 - Math.pow(0.04, dt));
  const sv = (s - lastS) / Math.max(dt, 1e-4);
  lastS = s;
  vel += (sv - vel) * Math.min(1, dt * 6);
  const u = s / (STOPS.length - 1);

  // --- camera along the path, orbiting slightly around the target with the pointer
  posCurve.getPoint(u, camPos);
  tgtCurve.getPoint(u, camTgt);
  const i0 = Math.floor(clamp(s, 0, STOPS.length - 1)), i1 = Math.min(i0 + 1, STOPS.length - 1), f = s - i0;
  focusPt.lerpVectors(STOPS[i0].focus, STOPS[i1].focus, f);
  if (innerWidth < 760) {
    // narrow screens: aim closer to the focus subject and pull back so it stays in frame
    tmp.copy(camTgt);
    camTgt.lerp(focusPt, 0.65);
    camPos.add(tmp.sub(camTgt).multiplyScalar(-1));
    camPos.sub(camTgt).multiplyScalar(1.35).add(camTgt);
  }
  const me = 1 - Math.pow(0.08, dt);
  smouse.x += (mouse.x - smouse.x) * me;
  smouse.y += (mouse.y - smouse.y) * me;
  const pAmt = THREE.MathUtils.degToRad(isTouch ? 0 : 4);
  para.set(-smouse.y * pAmt, -smouse.x * pAmt, 0);
  paraQ.setFromEuler(para);
  off.copy(camPos).sub(camTgt).applyQuaternion(paraQ);
  camera.position.copy(camTgt).add(off);
  camera.lookAt(camTgt);

  // --- focus point & aperture interpolated between stops
  camera.getWorldDirection(camDir);
  bokeh.uniforms.focus.value = tmp.copy(focusPt).sub(camera.position).dot(camDir);
  bokeh.uniforms.aperture.value = lerp(STOPS[i0].ap, STOPS[i1].ap, f) * (innerWidth < 760 ? 0.6 : 1);

  // --- character idle: breathing, head follows pointer a little
  const idle = reduce ? 0 : 1;
  body.scale.y = 1 + Math.sin(t * 1.7) * 0.012 * idle;
  head.position.y = 1.62 + Math.sin(t * 1.7 - 0.6) * 0.015 * idle;
  const hx = isTouch ? Math.sin(t * 0.5) * 0.4 : smouse.x, hy = isTouch ? Math.sin(t * 0.37) * 0.25 : smouse.y;
  head.rotation.y += (hx * 0.28 - head.rotation.y) * Math.min(1, dt * 4);
  head.rotation.x += (-hy * 0.14 + Math.sin(t * 0.8) * 0.02 * idle - head.rotation.x) * Math.min(1, dt * 4);
  head.rotation.z = Math.sin(t * 0.6) * 0.03 * idle;
  body.rotation.y = head.rotation.y * 0.25;

  // --- eyes follow the pointer (or wander on touch)
  if (isTouch) tmp.set(Math.sin(t * 0.7) * 0.5, Math.sin(t * 0.43) * 0.3, 0);
  else tmp.set(mouse.x, mouse.y, 0);
  ray.setFromCamera(tmp, camera);
  hero.updateMatrixWorld();
  const dHead = camera.position.distanceTo(HEAD);
  lookPt.copy(ray.ray.origin).addScaledVector(ray.ray.direction, dHead * 0.8);
  for (const e of eyes) {
    qPrev.copy(e.look.quaternion);
    e.look.lookAt(lookPt);
    qT.copy(e.look.quaternion);
    const ang = qT.angleTo(qI);
    if (ang > EYE_MAX) { qTmp.copy(qT); qT.slerpQuaternions(qI, qTmp, EYE_MAX / ang); }
    e.look.quaternion.copy(qPrev).slerp(qT, Math.min(1, dt * 14));
  }

  // --- blink
  if (t > nextBlink && blinkT < 0) blinkT = 0;
  let lid = LID_OPEN;
  if (blinkT >= 0) {
    blinkT += dt;
    const k = Math.sin(Math.PI * clamp(blinkT / 0.2, 0, 1));
    lid = lerp(LID_OPEN, LID_CLOSED, k);
    if (blinkT > 0.2) { blinkT = -1; nextBlink = t + 2 + Math.random() * 3.5; if (Math.random() < 0.2) nextBlink = t + 0.25; }
  }
  // surprise reaction to fast scrolling
  const shock = smoothstep(Math.abs(vel), 0.4, 1.6);
  for (const e of eyes) {
    e.lid.rotation.x = lerp(lid, LID_OPEN - 0.25, shock * (blinkT < 0 ? 1 : 0));
    e.brow.position.y = 0.5 + shock * 0.1;
  }
  smile.scale.set(1 - shock * 0.8, 0.6 * (1 - shock * 0.9) + 0.001, 1);
  ooh.scale.set(0.001 + shock, 0.001 + shock * 1.25, 0.001 + shock * 0.45);

  // --- pompom spring (kicked by scroll velocity and head motion)
  const kick = vel * 0.9;
  pomSpring.vx += (-pomSpring.x * 60 - pomSpring.vx * 5 + kick * 6) * dt;
  pomSpring.x += pomSpring.vx * dt;
  pomSpring.vz += (-pomSpring.z * 60 - pomSpring.vz * 5 - head.rotation.y * 4 + Math.sin(t * 2.1) * 0.6 * idle) * dt;
  pomSpring.z += pomSpring.vz * dt;
  pomPivot.rotation.set(clamp(pomSpring.x, -0.7, 0.7), 0, clamp(pomSpring.z, -0.7, 0.7));

  // --- props float and spin
  for (const m of floaters) {
    const ph = m.userData.phase;
    m.position.y = m.userData.base.y + Math.sin(t * 0.9 + ph) * 0.12 * idle;
    m.rotation.x += dt * 0.25 * idle;
    m.rotation.y += dt * 0.4 * idle;
  }
  for (let i = 0; i < DUST; i++) {
    const d = dustData[i];
    dp.set(d.p.x + Math.sin(t * d.sp + d.ph) * 0.3, d.p.y + ((t * d.sp * 0.15 * idle + d.ph) % 6) - 3 + 1.5, d.p.z);
    ds.setScalar(d.r);
    dm.compose(dp, dq, ds);
    dust.setMatrixAt(i, dm);
  }
  dust.instanceMatrix.needsUpdate = true;

  grain.uniforms.uTime.value = t;
  composer.render(dt);

  // --- DOM overlays
  const y = scrollY;
  const active = Math.round(s);
  entries.forEach((e, i) => e.classList.toggle('on', Math.abs(s - (i + 1)) < 0.45));
  dots.forEach((d, i) => d.classList.toggle('on', i === active));
  railFill.style.transform = `scaleY(${clamp(y / Math.max(1, document.documentElement.scrollHeight - vh), 0, 1)})`;
  rail.classList.toggle('show', y > vh * 0.5);
  chrome.style.opacity = 1 - clamp(y / 280, 0, 1);
  scrim.style.opacity = clamp(y / 520, 0, 1) * 0.55;
  const hp = clamp(y / (vh * 0.5), 0, 1);
  sig.style.transform = `translateY(${-hp * 90}px) scale(${1 + hp * 0.25})`;
  sig.style.filter = `blur(${hp * 16}px)`;
  sig.style.opacity = 1 - hp;
  cue.style.opacity = 1 - clamp(y / 160, 0, 1);
  fog.style.opacity = clamp((y - (worksTop - vh)) / (vh * 0.5), 0, 1) * 0.42;
  const wp = clamp((y - worksTop) / worksLen, 0, 1);
  track.style.transform = `translateX(${-wp * trackShift}px)`;
  wprog.style.transform = `scaleX(${wp})`;

  crx += (cx - crx) * Math.min(1, dt * 14);
  cry += (cy - cry) * Math.min(1, dt * 14);
  cursor.style.transform = `translate(${crx}px, ${cry}px)`;

  requestAnimationFrame(frame);
}

addEventListener("resize", resize);
resize();
renderer.compile(scene, camera);
requestAnimationFrame(frame);
addEventListener('load', measure);
setTimeout(() => { measure(); document.body.classList.remove('loading'); }, 1100);
