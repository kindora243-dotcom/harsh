import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isTouch = matchMedia('(pointer: coarse)').matches;
const { clamp, lerp, smoothstep } = THREE.MathUtils;

/* ================================================================
   Renderer, scene, lights
   ================================================================ */
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.05;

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
scene.environmentIntensity = 0.8;
scene.add(new THREE.HemisphereLight(0xffffff, 0x505040, 0.6));
const key = new THREE.DirectionalLight(0xffe6d6, 1.5);
key.position.set(3, 5, 5);
scene.add(key);
const fill = new THREE.DirectionalLight(0x9fc6ff, 0.9);
fill.position.set(-4, 3, 2);
scene.add(fill);
const rim = new THREE.DirectionalLight(0xfff1dc, 1.6);
rim.position.set(-1, 3, -5);
scene.add(rim);

/* ================================================================
   The person (loaded from the embedded .glb)
   Head turns toward the pointer: vertices above the neck are rotated
   around a neck pivot in the vertex shader, fading out below the chin
   and away from the head so shoulders stay put.
   ================================================================ */
const NECK = new THREE.Vector3(0.013, 1.43, 0.015);
const HEAD = new THREE.Vector3(0.015, 1.6, 0.06);
const headUniforms = { uYaw: { value: 0 }, uPitch: { value: 0 }, uNeck: { value: NECK } };
const person = new THREE.Group();
scene.add(person);

// soft contact shadow under the feet
{
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(20,30,20,0.45)');
  gr.addColorStop(1, 'rgba(20,30,20,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.002;
  person.add(shadow);
}

function prepareModel(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (o.name === 'base' || o.parent?.name === 'base' || /base/i.test(o.name)) { o.visible = false; return; }
    const geo = o.geometry;
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const m = o.material;
    m.flatShading = false;
    m.roughness = 0.8;
    m.metalness = 0;
    m.envMapIntensity = 0.9;
    m.needsUpdate = true;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, headUniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          uniform float uYaw; uniform float uPitch; uniform vec3 uNeck;
          float headW(vec3 p){
            float up = smoothstep(uNeck.y - 0.03, uNeck.y + 0.08, p.y);
            float r = length(p.xz - uNeck.xz);
            return up * (1.0 - smoothstep(0.14, 0.2, r));
          }
          mat3 headRot(float w){
            float cy = cos(uYaw*w), sy = sin(uYaw*w), cp = cos(uPitch*w), sp = sin(uPitch*w);
            mat3 ry = mat3(cy,0.,-sy, 0.,1.,0., sy,0.,cy);
            mat3 rx = mat3(1.,0.,0., 0.,cp,sp, 0.,-sp,cp);
            return ry * rx;
          }`)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          objectNormal = headRot(headW(position)) * objectNormal;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          transformed = uNeck + headRot(headW(position)) * (transformed - uNeck);`);
    };
    m.customProgramCacheKey = () => 'head-turn';
  });
  person.add(root);
}

const modelReady = fetch(`data:model/gltf-binary;base64,${window.MODEL_B64}`)
  .then((r) => r.arrayBuffer())
  .then((buf) => new Promise((res, rej) => new GLTFLoader().parse(buf, '', res, rej)))
  .then((gltf) => prepareModel(gltf.scene))
  .catch((e) => console.error('model failed to load', e));

/* ================================================================
   Floating props (focus anchors) + drifting dust
   ================================================================ */
const props = new THREE.Group();
scene.add(props);
const prop = (geo, color, pos, extra = {}) => {
  const m = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, clearcoat: 0.6, ...extra }));
  props.add(m);
  m.position.copy(pos);
  m.userData.base = pos.clone();
  m.userData.phase = Math.random() * 6;
  return m;
};
const torus = prop(new THREE.TorusGeometry(0.12, 0.048, 32, 80), 0xff7a59, new THREE.Vector3(0.55, 1.58, -0.2));
const cube = prop(new RoundedBoxGeometry(0.2, 0.2, 0.2, 6, 0.045), 0xffd166, new THREE.Vector3(-0.5, 0.9, 0.3));
const planet = prop(new THREE.SphereGeometry(0.1, 48, 48), 0x7cc6fe, new THREE.Vector3(-0.6, 1.95, -0.45));
const ring = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.01, 12, 96), new THREE.MeshStandardMaterial({ color: 0xf4ead5, roughness: 0.4 }));
ring.rotation.x = Math.PI / 2.4;
planet.add(ring);
const gem = prop(new THREE.IcosahedronGeometry(0.11, 0), 0xb39ddb, new THREE.Vector3(0.55, 0.62, 0.35), { flatShading: true });
const pill = prop(new THREE.CapsuleGeometry(0.035, 0.11, 8, 24), 0xf4ead5, new THREE.Vector3(-0.32, 2.0, 0.25));
const floaters = [torus, cube, planet, gem, pill];

const DUST = 70;
const dust = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 10), new THREE.MeshBasicMaterial({ color: 0xfff6e2 }), DUST);
const dustData = Array.from({ length: DUST }, () => ({
  p: new THREE.Vector3((Math.random() - 0.5) * 4, Math.random() * 2.4, (Math.random() - 0.5) * 3 - 0.4),
  r: 0.003 + Math.random() * 0.008,
  sp: 0.1 + Math.random() * 0.25,
  ph: Math.random() * 6.28,
}));
scene.add(dust);
const dm = new THREE.Matrix4(), dq = new THREE.Quaternion(), ds = new THREE.Vector3(), dp = new THREE.Vector3();

/* ================================================================
   Camera path: one stop per section (all from the front half)
   ================================================================ */
const camera = new THREE.PerspectiveCamera(24, innerWidth / innerHeight, 0.05, 100);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const FACE = V(0.015, 1.6, 0.13);
const STOPS = [
  { pos: V(0, 1.45, 3.4), tgt: V(0, 1.36, 0), focus: FACE, ap: 0.012 },                // hero: waist up
  { pos: V(-0.45, 1.66, 1.75), tgt: V(0.16, 1.56, 0.05), focus: FACE, ap: 0.035 },     // face close-up
  { pos: V(1.15, 1.72, 2.1), tgt: V(0.3, 1.5, -0.05), focus: torus.position, ap: 0.03 }, // torus
  { pos: V(0.45, 0.55, 2.3), tgt: V(0, 1.38, 0), focus: FACE, ap: 0.03 },              // looking up
  { pos: V(-1.3, 1.3, 2.4), tgt: V(-0.22, 1.08, 0.1), focus: cube.position, ap: 0.026 }, // cube
  { pos: V(1.2, 1.15, 6.0), tgt: V(0.45, 0.95, 0), focus: V(0, 1.2, 0.1), ap: 0.012 },  // works: full body
];
const posCurve = new THREE.CatmullRomCurve3(STOPS.map((s) => s.pos), false, 'centripetal');
const tgtCurve = new THREE.CatmullRomCurve3(STOPS.map((s) => s.tgt), false, 'centripetal');

/* ================================================================
   Post: depth of field → tone map → grain/vignette
   ================================================================ */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bokeh = new BokehPass(scene, camera, { focus: 3, aperture: 0.012, maxblur: 0.009 });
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
      c.rgb += n * .075;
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
let s = 0, lastS = 0, vel = 0, yaw = 0, pitch = 0;
const tmp = new THREE.Vector3(), off = new THREE.Vector3();
const para = new THREE.Euler(0, 0, 0, 'YXZ'), paraQ = new THREE.Quaternion();
const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3(), focusPt = new THREE.Vector3(), camDir = new THREE.Vector3();
const headScreen = new THREE.Vector3();

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  const vh = innerHeight;
  const idle = reduce ? 0 : 1;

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

  camera.getWorldDirection(camDir);
  bokeh.uniforms.focus.value = tmp.copy(focusPt).sub(camera.position).dot(camDir);
  bokeh.uniforms.aperture.value = lerp(STOPS[i0].ap, STOPS[i1].ap, f) * (innerWidth < 760 ? 0.6 : 1);

  // --- head looks toward the pointer (relative to where the head is on screen)
  headScreen.copy(HEAD).project(camera);
  const lx = isTouch ? Math.sin(t * 0.5) * 0.6 : mouse.x - headScreen.x;
  const ly = isTouch ? Math.sin(t * 0.37) * 0.3 : mouse.y - headScreen.y;
  const yawT = clamp(lx * 0.4, -0.3, 0.3) + Math.sin(t * 0.7) * 0.03 * idle;
  const pitchT = clamp(-ly * 0.25, -0.15, 0.18);
  yaw += (yawT - yaw) * Math.min(1, dt * 5);
  pitch += (pitchT - pitch) * Math.min(1, dt * 5);
  headUniforms.uYaw.value = yaw;
  headUniforms.uPitch.value = pitch;

  // --- body: gentle breathing/sway, leans with scroll speed
  person.scale.y = 1 + Math.sin(t * 1.6) * 0.004 * idle;
  person.rotation.y += (smouse.x * 0.12 - person.rotation.y) * Math.min(1, dt * 3);
  person.rotation.z = Math.sin(t * 0.55) * 0.008 * idle;
  person.rotation.x += (clamp(vel * 0.05, -0.06, 0.06) - person.rotation.x) * Math.min(1, dt * 6);

  // --- props float and spin
  for (const m of floaters) {
    const ph = m.userData.phase;
    m.position.y = m.userData.base.y + Math.sin(t * 0.9 + ph) * 0.035 * idle;
    m.rotation.x += dt * 0.25 * idle;
    m.rotation.y += dt * 0.4 * idle;
  }
  for (let i = 0; i < DUST; i++) {
    const d = dustData[i];
    dp.set(d.p.x + Math.sin(t * d.sp + d.ph) * 0.08, ((d.p.y + t * d.sp * 0.05 * idle) % 2.6), d.p.z);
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

addEventListener('resize', resize);
resize();
requestAnimationFrame(frame);
addEventListener('load', measure);
Promise.all([modelReady, new Promise((r) => setTimeout(r, 900))]).then(() => {
  renderer.compile(scene, camera);
  measure();
  document.body.classList.remove('loading');
});
