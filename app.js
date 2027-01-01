import { ALL, SETS, AutoShutter, allVisible, hintFor, matchPose, poseFromPoints } from './pose.js';
import { PlaceTracker, placeScores } from './place.js';
import { drawCard, drawFigure, standing } from './figure.js';

const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const PLACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/image_embedder/mobilenet_v3_small/float32/1/mobilenet_v3_small.tflite';
const LOOK_EVERY_MS = 1000;
const IDEAS = 5; // cards shown at a time
const $ = (id) => document.getElementById(id);
const video = $('video');
const overlay = $('overlay');
const ctx = overlay.getContext('2d');
const shutter = new AutoShutter();
const tracker = new PlaceTracker();

let vision, photoReader, landmarker, embedder, stream;
let facing = 'user';
let index = 0;
let poses = SETS.Style.Photo; // the poses for the current place or style
let place = null; // the detected place, in automatic mode
let lastLook = 0;
const mine = []; // poses copied from the user's own photos
let free = false; // "No pose" is chosen: no outline, and the user presses the shutter
let picked = false; // the user chose this pose, so a change of place must wait
let mirrored = false;
let running = false;
let pauseUntil = 0; // short break after each photo so the user can relax
let lastFrame = -1;
let count = 0;

async function loadModel() {
  const { FilesetResolver, PoseLandmarker } = await import(`${CDN}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${CDN}/wasm`);
  vision = { files, PoseLandmarker };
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

function setPose(i) {
  index = i % poses.length;
  free = false;
  picked = false;
  pauseUntil = 0;
  mirrored = false;
  shutter.reset();
  $('name').textContent = poses[index].name;
  $('tip').textContent = poses[index].tip ?? '';
  showIdeas();
}

function show(text, green, progress = 0) {
  document.documentElement.classList.toggle('green', green);
  document.documentElement.classList.toggle('free', free);
  if ($('status').textContent !== text) $('status').textContent = text;
  $('fill').style.width = `${progress * 100}%`;
}

function takePhoto() {
  const shot = document.createElement('canvas');
  shot.width = video.videoWidth;
  shot.height = video.videoHeight;
  shot.getContext('2d').drawImage(video, 0, 0); // the clean frame, without the outline
  const n = ++count;
  const name = free ? 'photo' : poses[index].name;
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
  $('flash').classList.remove('on');
  void $('flash').offsetWidth; // restart the animation
  $('flash').classList.add('on');
}

// Draws the pose over the user's own shoulders and hips, or mid-screen when nobody is in view.
function drawOutline(pose, pts, green) {
  const w = overlay.width, h = overlay.height;
  ctx.clearRect(0, 0, w, h);
  drawFigure(ctx, pose, pts ?? standing(w / 2, h * 0.58, h * 0.2), mirrored, green ? '#22d35e' : '#ff3b30');
}

// Fills the Pose ideas panel with the group of cards that holds the current pose.
function showIdeas() {
  const first = Math.floor(index / IDEAS) * IDEAS;
  const scene = $('set').value === 'auto' ? place : $('set').value.replace('Place/', '');
  const key = `${scene}|${poses.length}|${first}`;
  if ($('cards').dataset.key !== key) {
    $('cards').dataset.key = key;
    const cards = poses.slice(first, first + IDEAS).map((pose, i) => {
      const card = document.createElement('button');
      const picture = document.createElement('canvas');
      picture.width = 180;
      picture.height = 240;
      drawCard(picture, pose, scene);
      card.append(picture, pose.name);
      card.onclick = () => { setPose(first + i); picked = true; };
      return card;
    });
    $('cards').replaceChildren($('none'), ...cards);
    $('cards').scrollTo(0, 0);
    $('refresh').disabled = poses.length <= IDEAS;
  }
  [...$('cards').children].forEach((card, i) => {
    const on = free ? i === 0 : i === index - first + 1;
    if (on && card.ariaPressed !== 'true') card.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    card.ariaPressed = on;
  });
}

function notice(text) {
  $('notice').textContent = text;
  clearTimeout(notice.timer);
  notice.timer = setTimeout(() => { $('notice').textContent = ''; }, 5000);
}

// Turns a saved photo into a pose to copy. The photo never leaves the device.
async function addPhoto(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return 'That file could not be opened as a photo.';
  }
  const image = document.createElement('canvas');
  const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
  image.width = Math.round(bitmap.width * scale);
  image.height = Math.round(bitmap.height * scale);
  image.getContext('2d').drawImage(bitmap, 0, 0, image.width, image.height);
  photoReader ??= await vision.PoseLandmarker.createFromOptions(vision.files, {
    baseOptions: { modelAssetPath: MODEL, delegate: 'CPU' }, runningMode: 'IMAGE', numPoses: 1,
  });
  const points = photoReader.detect(image).landmarks[0]
    ?.map((p) => ({ x: p.x * image.width, y: p.y * image.height, visibility: p.visibility }));
  const pose = points && poseFromPoints(points, image.width, image.height);
  if (!pose) return 'No clear pose found. Use a photo of one person with an arm showing.';
  mine.push({ ...pose, name: `My photo ${mine.length + 1}`, photo: { image, points } });
  return '';
}

function usePoses(list) {
  poses = list;
  if (free) { index = 0; showIdeas(); } else setPose(0);
}

// Looks at the background about once a second and switches to poses that suit it.
function detectPlace(now) {
  if (!embedder || $('set').value !== 'auto' || now - lastLook < LOOK_EVERY_MS) return;
  lastLook = now;
  const scores = placeScores(embedder.embedForVideo(video, now).embeddings[0].floatEmbedding);
  const seen = tracker.add(scores);
  if (!seen || seen === place || picked || shutter.green) return; // never switch during a hold
  place = seen;
  $('auto').textContent = `Auto: ${place}`;
  usePoses(SETS.Place[place]);
}

function processFrame(now) {
  const w = video.videoWidth, h = video.videoHeight;
  if (overlay.width !== w || overlay.height !== h) { overlay.width = w; overlay.height = h; }
  const found = landmarker.detectForVideo(video, now).landmarks[0];
  if (now < pauseUntil) return;
  if (shutter.done && poses.length > 1) setPose(index + 1);
  detectPlace(now);

  if (free) {
    ctx.clearRect(0, 0, w, h);
    show('Tap the button to take a photo', false);
    return;
  }
  const pose = poses[index];
  const pts = found?.map((p) => ({ x: p.x * w, y: p.y * h, visibility: p.visibility }));
  const match = pts ? matchPose(pose, pts, mirrored, (m) => allVisible(pose, pts, w, h, m)) : null;
  if (match) mirrored = match.mirrored;
  if (shutter.done) { // the only pose in the list: wait for a move, or it would never stop clicking
    if (!match || match.score < 60) shutter.reset();
    else show('Photo taken. Move to take another', false);
    drawOutline(pose, pts, false);
    return;
  }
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
      : pose.legs ? 'Step back: show your whole body' : pose.style === 'Selfie' ? 'Show your free arm' : 'Step back: show both arms';
    show(text, false);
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
  let list = ALL;
  if (kind === 'mine') {
    list = mine;
  } else if (kind === 'auto') {
    place = null;
    tracker.reset();
    list = SETS.Style.Photo;
    if (embedder) $('auto').textContent = 'Auto: finding your place';
  } else if (name) {
    list = SETS[kind][name];
  }
  usePoses(list);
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
$('shoot').onclick = takePhoto;
$('none').onclick = () => {
  free = true;
  picked = false;
  pauseUntil = 0;
  shutter.reset();
  $('name').textContent = 'No pose';
  $('tip').textContent = '';
  showIdeas();
};
$('refresh').onclick = () => {
  const next = (Math.floor(index / IDEAS) + 1) * IDEAS;
  setPose(next < poses.length ? next : 0);
};
$('copy').onclick = () => $('file').click();
$('file').onchange = async () => {
  const files = [...$('file').files];
  $('file').value = ''; // so the same photo can be chosen again
  const before = mine.length;
  $('copy').disabled = true;
  notice('Reading the pose…');
  let problem = '';
  try {
    for (const file of files) problem = await addPhoto(file) || problem;
  } catch (err) {
    problem = `Could not read the photo: ${err.message}`;
  }
  $('copy').disabled = false;
  notice(problem);
  if (mine.length > before) {
    $('mine').hidden = false;
    $('set').value = 'mine';
    poses = mine;
    setPose(before);
    picked = true;
  }
  video.play().catch(() => {}); // some phones pause the camera while choosing a photo
};
$('ideas').onclick = () => {
  $('panel').hidden = !$('panel').hidden;
  $('ideas').ariaExpanded = !$('panel').hidden;
};
$('finish').onclick = () => { running = false; $('gallery').hidden = false; };
$('back').onclick = () => { $('gallery').hidden = true; if (!shutter.done) shutter.reset(); resume(); };
