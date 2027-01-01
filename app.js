import { POSES, SETS, SIDES, AutoShutter, allVisible, hintFor, limbVector, matchPose, targetFor } from './pose.js';
import { PlaceTracker, placeScores } from './place.js';

const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const PLACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/image_embedder/mobilenet_v3_small/float32/1/mobilenet_v3_small.tflite';
const LOOK_EVERY_MS = 1000;
const $ = (id) => document.getElementById(id);
const video = $('video');
const overlay = $('overlay');
const ctx = overlay.getContext('2d');
const shutter = new AutoShutter();
const tracker = new PlaceTracker();

let landmarker, embedder, audio, stream;
let facing = 'user';
let index = 0;
let poses = SETS.Style.Photo; // the poses for the current place or style
let place = null; // the detected place, in automatic mode
let lastLook = 0;
let mirrored = false;
let voice = true;
let running = false;
let pauseUntil = 0; // short break after each photo so the user can relax
let lastFrame = -1;
let hint = '', hintSince = 0, lastSpoken = 0;
let count = 0;

async function loadModel() {
  const { FilesetResolver, PoseLandmarker } = await import(`${CDN}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${CDN}/wasm`);
  loadPlaceModel(files); // not awaited: poses work without it
  const create = (delegate) => PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numPoses: 1,
  });
  return create('GPU').catch(() => create('CPU'));
}

async function loadPlaceModel(files) {
  try {
    const { ImageEmbedder } = await import(`${CDN}/vision_bundle.mjs`);
    embedder = await ImageEmbedder.createFromOptions(files, {
      baseOptions: { modelAssetPath: PLACE_MODEL, delegate: 'CPU' }, runningMode: 'VIDEO',
    });
  } catch (err) {
    console.warn('Place detection is off:', err);
    $('auto').textContent = 'Auto place: unavailable';
  }
}

async function openCamera() {
  if (!navigator.mediaDevices) throw new Error('The camera needs an https:// address (or localhost).');
  stream?.getTracks().forEach((t) => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({
    audio: false, video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 } },
  });
  video.srcObject = stream;
  await video.play();
  $('stage').classList.toggle('mirror', facing === 'user');
  tracker.reset(); // the other camera sees something else
}

function explain(err) {
  if (err.name === 'NotAllowedError') return 'Camera access is blocked. Allow it in your browser settings, then try again.';
  if (err.name === 'NotFoundError') return 'No camera was found on this device.';
  return `Could not start: ${err.message}`;
}

function say(text) {
  if (!voice || !window.speechSynthesis) return;
  speechSynthesis.cancel();
  speechSynthesis.speak(new SpeechSynthesisUtterance(text));
  lastSpoken = performance.now();
}

function beep() {
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.frequency.value = 1200;
  gain.gain.setValueAtTime(0.25, audio.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.15);
  osc.connect(gain).connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + 0.15);
}

function setPose(i, intro = '') {
  index = i % poses.length;
  mirrored = false;
  hint = '';
  shutter.reset();
  $('name').textContent = `${index + 1}/${poses.length}  ${poses[index].name}`;
  say(intro + poses[index].name);
}

function show(text, green, progress = 0) {
  document.documentElement.classList.toggle('green', green);
  if ($('status').textContent !== text) $('status').textContent = text;
  $('fill').style.width = `${progress * 100}%`;
}

function takePhoto() {
  const shot = document.createElement('canvas');
  shot.width = video.videoWidth;
  shot.height = video.videoHeight;
  shot.getContext('2d').drawImage(video, 0, 0); // the clean frame, without the outline
  const n = ++count;
  const name = poses[index].name;
  shot.toBlob((blob) => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `pose-${n}.jpg`;
    const img = document.createElement('img');
    img.src = link.href;
    img.alt = name;
    link.append(img, `Save ${name}`);
    $('photos').prepend(link);
  }, 'image/jpeg', 0.92);
  $('empty').hidden = true;
  $('finish').textContent = `Photos (${n})`;
  beep();
  $('flash').classList.remove('on');
  void $('flash').offsetWidth; // restart the animation
  $('flash').classList.add('on');
}

// Draws the target pose on the user's own shoulders and hips, at their size.
function drawOutline(pose, pts, green) {
  const w = overlay.width, h = overlay.height;
  ctx.clearRect(0, 0, w, h);
  let at;
  if (pts) {
    at = (i) => pts[i];
  } else { // nobody in view: show the pose in the middle of the screen
    const u = h * 0.2;
    const base = {
      11: [0.33, -1], 12: [-0.33, -1], 23: [0.2, 0], 24: [-0.2, 0],
    };
    at = (i) => ({ x: w / 2 + base[i][0] * u, y: h * 0.52 + base[i][1] * u });
  }
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const neck = mid(at(11), at(12));
  const hips = mid(at(23), at(24));
  const torso = Math.hypot(neck.x - hips.x, neck.y - hips.y);
  ctx.strokeStyle = ctx.fillStyle = green ? '#22d35e' : '#ff3b30';
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = torso * 0.16;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  for (const [a, b] of [[11, 12], [12, 24], [24, 23], [23, 11]]) {
    ctx.moveTo(at(a).x, at(a).y);
    ctx.lineTo(at(b).x, at(b).y);
  }
  for (const [side, s] of Object.entries(SIDES)) {
    for (const kind of pose.legs ? ['arm', 'leg'] : ['arm']) {
      const lengths = kind === 'arm' ? [0.58, 0.52] : [0.8, 0.8];
      let p = at(s[kind][0]);
      ctx.moveTo(p.x, p.y);
      targetFor(pose, kind, side, mirrored).forEach((deg, part) => {
        const v = limbVector(deg, s.out);
        p = { x: p.x + v.x * torso * lengths[part], y: p.y + v.y * torso * lengths[part] };
        ctx.lineTo(p.x, p.y);
      });
    }
  }
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(neck.x, neck.y - torso * 0.42, torso * 0.2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function coach(text, now) {
  if (text !== hint) { hint = text; hintSince = now; }
  // Speak only advice that has lasted a moment, and not too often.
  if (now - hintSince > 700 && now - lastSpoken > 4000) say(text);
}

// Looks at the background about once a second and switches to poses that suit it.
function detectPlace(now) {
  if (!embedder || $('set').value !== 'auto' || now - lastLook < LOOK_EVERY_MS) return;
  lastLook = now;
  const scores = placeScores(embedder.embedForVideo(video, now).embeddings[0].floatEmbedding);
  const seen = tracker.add(scores);
  if (!seen || seen === place || shutter.green) return; // never switch during a hold
  place = seen;
  poses = SETS.Place[place];
  $('auto').textContent = `Auto: ${place}`;
  setPose(0, `${place}. `);
}

function processFrame(now) {
  const w = video.videoWidth, h = video.videoHeight;
  if (overlay.width !== w || overlay.height !== h) { overlay.width = w; overlay.height = h; }
  const found = landmarker.detectForVideo(video, now).landmarks[0];
  if (now < pauseUntil) return;
  if (shutter.done) setPose(index + 1);
  detectPlace(now);

  const pose = poses[index];
  const pts = found?.map((p) => ({ x: p.x * w, y: p.y * h, visibility: p.visibility }));
  const visible = pts && allVisible(pose, pts, w, h);
  const match = visible ? matchPose(pose, pts, mirrored) : null;
  if (match) mirrored = match.mirrored;
  const state = shutter.update(match ? match.score : null, now);
  drawOutline(pose, pts, state.green);

  if (state.click) {
    takePhoto();
    show('✓ Got it!', true, 1);
    pauseUntil = now + 1800;
  } else if (state.green) {
    show('✓ Hold still', true, state.progress);
  } else {
    const text = match ? hintFor(match.worst)
      : pose.legs ? 'Step back: show your whole body' : 'Step back: show both arms';
    show(text, false);
    coach(text, now);
  }
}

function loop(now) {
  if (!running) return;
  if (video.readyState >= 2 && video.currentTime !== lastFrame) {
    lastFrame = video.currentTime;
    processFrame(now);
  }
  requestAnimationFrame(loop);
}

function resume() {
  running = true;
  requestAnimationFrame(loop);
}

$('go').onclick = async () => {
  $('go').disabled = true;
  $('error').textContent = '';
  $('go').textContent = 'Loading…';
  try {
    audio ??= new AudioContext(); // phones only allow sound that starts from a tap
    audio.resume();
    await openCamera();
    landmarker ??= await loadModel();
    $('start').hidden = true;
    setPose(0);
    resume();
  } catch (err) {
    stream?.getTracks().forEach((t) => t.stop());
    $('error').textContent = explain(err);
  }
  $('go').disabled = false;
  $('go').textContent = 'Start camera';
};
for (const [kind, sets] of Object.entries(SETS)) {
  const group = document.createElement('optgroup');
  group.label = kind;
  for (const name of Object.keys(sets)) group.append(new Option(name, `${kind}/${name}`));
  $('set').append(group);
}
$('set').onchange = () => {
  const [kind, name] = $('set').value.split('/');
  if (kind === 'auto') {
    place = null;
    tracker.reset();
    poses = SETS.Style.Photo;
    if (embedder) $('auto').textContent = 'Auto: finding your place';
  } else {
    poses = name ? SETS[kind][name] : POSES;
  }
  pauseUntil = 0;
  setPose(0);
};
$('flip').onclick = async () => {
  const before = facing;
  facing = facing === 'user' ? 'environment' : 'user';
  $('flip').disabled = true;
  try {
    await openCamera();
  } catch {
    facing = before;
    await openCamera().catch((err) => show(explain(err), false));
  }
  shutter.reset();
  $('flip').disabled = false;
};
$('voice').onclick = () => {
  voice = !voice;
  if (!voice) window.speechSynthesis?.cancel();
  $('voice').textContent = voice ? 'Voice on' : 'Voice off';
  $('voice').setAttribute('aria-pressed', voice);
};
$('shoot').onclick = takePhoto;
$('skip').onclick = () => { pauseUntil = 0; setPose(index + 1); };
$('finish').onclick = () => { running = false; window.speechSynthesis?.cancel(); $('gallery').hidden = false; };
$('back').onclick = () => { $('gallery').hidden = true; if (!shutter.done) shutter.reset(); resume(); };
