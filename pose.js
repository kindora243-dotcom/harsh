// Pose library and matching logic. No browser APIs here, so it runs under Node for tests.
//
// A limb is stored as the direction it points, in degrees:
//   0 = straight down, 90 = straight out to the side, 180 = straight up,
//   negative = across the body. Directions work for any height or camera distance.
// arms/legs are [side A, side B], each [upper, lower]. Either mirror image is accepted.
// A null arm is ignored: it is holding the phone. `prop` poses need something to hold or lean on.
// `reach` and `hold` only affect the drawing: arm lengths when a limb points at the camera, and a
// cup or peace sign in the hand.
export const POSES = [
  { style: 'Photo', name: 'Hands on hips', arms: [[45, -46], [45, -46]] },
  { style: 'Photo', name: 'One hand on hip', arms: [[45, -46], [8, 5]] },
  { style: 'Photo', name: 'Hand on chin', arms: [[10, -150], [8, 5]], reach: [0.4, 0.5] },
  { style: 'Photo', name: 'Hand on head', arms: [[135, -105], [8, 5]] },
  { style: 'Photo', name: 'Hands behind head', arms: [[135, -105], [135, -105]] },
  { style: 'Photo', name: 'Big wave', arms: [[95, 165], [8, 5]] },
  { style: 'Photo', name: 'Victory V', arms: [[155, 155], [155, 155]] },
  { style: 'Photo', name: 'One arm up', arms: [[165, 172], [45, -46]] },
  { style: 'Photo', name: 'Point at the view', arms: [[95, 95], [8, 5]] },
  { style: 'Photo', name: 'Hand on wall', arms: [[60, 130], [8, 5]], prop: true },
  { style: 'Photo', name: 'Hand on railing', arms: [[40, 40], [8, 5]], prop: true },
  { style: 'Photo', name: 'Hands on cheeks', arms: [[10, -155], [10, -155]], reach: [0.35, 0.45] },
  { style: 'Photo', name: 'Arms crossed', arms: [[15, -92], [15, -92]] },
  { style: 'Photo', name: 'Peace sign', arms: [[25, 165], [8, 5]], hold: 'peace' },
  { style: 'Photo', name: 'Holding a coffee', arms: [[10, -90], [8, 5]], prop: true, reach: [0.5, 0.2], hold: 'cup' },
  { style: 'Selfie', name: 'Selfie peace sign', arms: [[25, 165], null], hold: 'peace' },
  { style: 'Selfie', name: 'Selfie hand on cheek', arms: [[10, -155], null], reach: [0.35, 0.45] },
  { style: 'Selfie', name: 'Selfie with a coffee', arms: [[10, -90], null], reach: [0.5, 0.2], hold: 'cup' },
  { style: 'Selfie', name: 'Selfie hand on head', arms: [[135, -105], null] },
  { style: 'Gym', name: 'Double biceps', arms: [[90, 180], [90, 180]] },
  { style: 'Gym', name: 'One-arm flex', arms: [[90, 180], [45, -46]] },
  { style: 'Gym', name: 'Overhead press', arms: [[172, 180], [172, 180]] },
  { style: 'Gym', name: 'Wide squat', arms: [[45, -46], [45, -46]], legs: [[60, 0], [60, 0]] },
  { style: 'Dance', name: 'Arms wide', arms: [[90, 90], [90, 90]] },
  { style: 'Dance', name: 'Disco', arms: [[135, 135], [45, 45]] },
  { style: 'Dance', name: 'Robot', arms: [[90, 180], [90, 0]] },
  { style: 'Dance', name: 'Star', arms: [[123, 123], [123, 123]], legs: [[22, 22], [22, 22]] },
  { style: 'Yoga', name: 'Warrior', arms: [[90, 90], [90, 90]], legs: [[75, 5], [50, 50]] },
  { style: 'Yoga', name: 'Tree', arms: [[160, -150], [160, -150]], legs: [[50, -60], [0, 0]] },
  { style: 'Yoga', name: 'Goddess', arms: [[90, 180], [90, 180]], legs: [[60, 0], [60, 0]] },
];

// Poses made for one kind of place. Extra fields:
//   tip     what makes the photo work, shown under the name
//   lean    degrees the body leans towards side A (checked)
//   stance  legs that are drawn but not checked, so the user may stand closer
//   head    degrees the head tilts towards side A (drawn only)
//   seat    draws something to sit on
// A limb can carry two more numbers, its drawn lengths, for when it points at the camera.
export const PLACES = {
  Beach: [
    { name: 'Open to the waves', arms: [[95, 98], [95, 98]], stance: [[10, 4], [10, 4]], tip: 'Turn your back to the camera and face the water' },
    { name: 'Hold your sun hat', arms: [[140, -112], [12, 8]], stance: [[-4, -4], [14, 2]], head: 8, hold: 'hat', tip: 'Look out to sea, not at the camera' },
    { name: 'Face the wind', arms: [[135, -105], [45, -46]], stance: [[12, 2], [-6, -4]], lean: 7, head: 10, tip: 'Hand on your head, eyes closed' },
    { name: 'Shade your eyes', arms: [[75, -118, 0.42, 0.5], [45, -46]], stance: [[4, 2], [16, -4]], tip: 'Search the horizon with a small smile' },
    { name: 'Barefoot stroll', arms: [[28, 15], [22, 40]], stance: [[14, 6], [-10, -28]], head: -8, tip: 'Walk slowly along the water and look down' },
  ],
  Mountain: [
    { name: 'Summit fist', arms: [[168, 174], [45, -46]], stance: [[16, 6], [12, 4]], tip: 'Chin up, as if you just reached the top' },
    { name: 'Hold your backpack', arms: [[15, -149, 0.42, 0.25], [15, -149, 0.42, 0.25]], stance: [[8, 4], [8, 4]], tip: 'Grip both straps and look past the camera' },
    { name: 'Foot on the rock', arms: [[28, 8], [45, -46]], legs: [[48, -4, 0.6, 0.7], [4, 2]], lean: 6, tip: 'Put one foot up and rest your hand on that knee' },
    { name: 'Show the peak', arms: [[118, 118], [45, -46]], stance: [[10, 4], [2, 2]], head: 8, tip: 'Look where you point, not at the camera' },
    { name: 'Breathe it in', arms: [[62, 70], [62, 70]], stance: [[5, 2], [5, 2]], tip: 'Turn to the view, palms open' },
  ],
  'City street': [
    { name: 'Hands in pockets', arms: [[28, -22], [28, -22]], stance: [[-3, -2], [16, -12]], head: 6, tip: 'Thumbs out, shoulders loose, look down the street' },
    { name: 'Jacket over shoulder', arms: [[15, -172, 0.42, 0.34], [28, -22]], stance: [[3, 2], [14, 2]], lean: -5, tip: 'Hook the jacket on one finger' },
    { name: 'Fix your collar', arms: [[22, -132, 0.45, 0.35], [22, -132, 0.45, 0.35]], stance: [[12, 4], [-4, -3]], head: -8, tip: 'Look away as if nobody is taking a photo' },
    { name: 'Coffee on the go', arms: [[12, -100, 0.5, 0.25], [28, -22]], stance: [[14, 6], [-8, -26]], hold: 'cup', tip: 'Mid-step, eyes to the side' },
    { name: 'Street squat', arms: [[40, -62], [40, -62]], legs: [[58, -6, 0.6, 0.7], [58, -6, 0.6, 0.7]], tip: 'Elbows on your knees, hands together, chin up' },
  ],
  Landmark: [
    { name: 'Pinch the top', arms: [[112, 128], [14, 8]], stance: [[3, 2], [12, 2]], head: 8, tip: 'Line your fingers up with the very top' },
    { name: 'Ta-da!', arms: [[62, 80], [45, -46]], stance: [[3, 2], [15, -8]], lean: -6, tip: 'Open palm towards it, like you are showing it off' },
    { name: 'Namaste', arms: [[18, -122, 0.48, 0.34], [18, -122, 0.48, 0.34]], stance: [[3, 1], [3, 1]], tip: 'Stand in the centre of the doorway, eyes soft' },
    { name: 'Heart overhead', arms: [[140, -138], [140, -138]], stance: [[6, 2], [6, 2]], tip: 'Frame the building inside your arms' },
    { name: 'Push the tower', arms: [[82, 100], [-72, -84]], stance: [[20, 8], [18, 2]], lean: 9, tip: 'Both palms on the edge, pretend it is heavy' },
  ],
  Wall: [
    { name: 'One foot on the wall', arms: [[28, -22], [28, -22]], legs: [[26, -38, 0.7, 0.55], [0, 0]], head: 8, tip: 'Back against the wall, look to the side' },
    { name: 'Shoulder lean', arms: [[15, -92], [15, -92]], stance: [[-2, 0], [-18, -10]], lean: 11, tip: 'Rest one shoulder on the wall and cross your ankles' },
    { name: 'Arm up the wall', arms: [[145, -172], [45, -46]], stance: [[3, 2], [16, -6]], lean: 7, tip: 'Forearm on the wall, hip out the other way' },
    { name: 'Hand on neck', arms: [[120, -88], [28, -22]], stance: [[3, 2], [12, -6]], head: -10, tip: 'Look down and breathe out' },
    { name: 'The thinker', arms: [[12, -152, 0.42, 0.46], [15, -92]], stance: [[3, 2], [-12, -8]], head: 6, tip: 'One arm holds the other elbow, knuckles under your chin' },
  ],
  Stairs: [
    { name: 'Sit and lean in', arms: [[34, -62, 0.5, 0.45], [26, 10]], legs: [[50, 2, 0.45, 0.75], [30, -12, 0.45, 0.75]], seat: true, head: 6, tip: 'Sit on the edge of a step, one leg longer than the other' },
    { name: 'Look back going up', arms: [[44, 44], [12, 6]], legs: [[36, -8, 0.6, 0.65], [3, 0]], head: 10, tip: 'Hand on the rail, turn your face back to the camera' },
    { name: 'Chin in your hands', arms: [[16, -156, 0.38, 0.46], [16, -156, 0.38, 0.46]], legs: [[44, -6, 0.45, 0.75], [44, -6, 0.45, 0.75]], seat: true, tip: 'Sit with elbows on your knees' },
    { name: 'Lean on the rail', arms: [[62, 96], [28, -22]], stance: [[3, 2], [-14, -8]], lean: 9, tip: 'Weight on your elbow, ankles crossed' },
    { name: 'Two-step stance', arms: [[24, 14], [45, -46]], legs: [[42, -2, 0.6, 0.65], [2, 0]], tip: 'One foot two steps up, shoot from below' },
  ],
  'Café or indoors': [
    { name: 'Warm your hands', arms: [[12, -102, 0.5, 0.3], [12, -102, 0.5, 0.3]], head: 8, hold: 'cup', tip: 'Both hands around the cup, look out of the window' },
    { name: 'Sip and look away', arms: [[20, -152, 0.4, 0.42], [14, -86]], head: -6, hold: 'cup', tip: 'Cup near your lips, eyes to the side' },
    { name: 'Chin on both hands', arms: [[26, -146, 0.42, 0.42], [26, -146, 0.42, 0.42]], head: 8, tip: 'Elbows on the table, lean towards the camera' },
    { name: 'Read the menu', arms: [[14, -56, 0.5, 0.35], [14, -56, 0.5, 0.35]], head: -6, hold: 'book', tip: 'Look down at the page and smile a little' },
    { name: 'Hand by your ear', arms: [[58, -150, 0.34, 0.5], [12, 6]], head: 10, tip: 'Fingertips by your ear, look at the table' },
  ],
  Park: [
    { name: 'Twirl', arms: [[112, 148], [60, 40]], stance: [[4, 0], [22, -30]], lean: 6, tip: 'Spin slowly and laugh' },
    { name: 'Smell the flower', arms: [[16, -152, 0.4, 0.4], [14, -84]], stance: [[3, 2], [12, -8]], head: 8, hold: 'flower', tip: 'Eyes closed, flower just under your nose' },
    { name: 'Lean on a tree', arms: [[72, 132], [45, -46]], stance: [[4, 2], [-14, -8]], lean: 10, tip: 'Palm on the trunk, cross your ankles' },
    { name: 'Throw the leaves', arms: [[128, 150], [128, 150]], stance: [[12, 4], [12, 4]], tip: 'Look up as they fall' },
    { name: 'Picnic sit', arms: [[32, 12], [32, 12]], legs: [[76, -72, 0.55, 0.55], [76, -72, 0.55, 0.55]], tip: 'Sit cross-legged, hands on your knees, back straight' },
  ],
};

// Poses above that work anywhere. They open the Photo style, which is used until a place is found.
const ANYWHERE = ['Hands in pockets', 'Fix your collar', 'The thinker', 'Hand on neck', 'Hand by your ear'];

// Every menu choice: { 'Place': { Beach: [poses] }, 'Style': { Photo: [poses] } }
export const SETS = { Place: {}, Style: {} };
for (const pose of POSES) (SETS.Style[pose.style] ??= []).push(pose);
// Refresh moves on from a place's own poses to simpler ones that need no props.
const simple = SETS.Style.Photo.filter((p) => !p.prop);
for (const [place, own] of Object.entries(PLACES)) SETS.Place[place] = [...own, ...simple];
const special = Object.values(PLACES).flat();
SETS.Style.Photo = [...ANYWHERE.map((name) => special.find((p) => p.name === name)), ...SETS.Style.Photo];
// No deep bends, balancing or arms held high, for people who want that at any age.
const GENTLE = ['Hands in pockets', 'Breathe it in', 'Coffee on the go', 'Namaste', 'Peace sign',
  'Hands on hips', 'Arms crossed', 'Hold your backpack', 'Hand on chin', 'Hand on railing'];
SETS.Style['Gentle poses'] = GENTLE.map((name) => [...special, ...POSES].find((p) => p.name === name));
export const ALL = [...special, ...POSES];

// MediaPipe landmark numbers. `out` is the image direction pointing away from the body
// for someone facing the camera. It flips when they turn their back: see facing().
export const SIDES = {
  left: { out: 1, arm: [11, 13, 15], leg: [23, 25, 27] },
  right: { out: -1, arm: [12, 14, 16], leg: [24, 26, 28] },
};

export const facing = (pts) => (pts[11].x >= pts[12].x ? 1 : -1);

const PERFECT = 12; // degrees of error that still count as a full match
const ZERO = 60; // degrees of error that score nothing
const rad = (d) => (d * Math.PI) / 180;
const diffSigned = (a, b) => ((a - b + 540) % 360) - 180;
const diff = (a, b) => Math.abs(diffSigned(a, b));

export function limbAngle(from, to, out) {
  return (Math.atan2((to.x - from.x) * out, to.y - from.y) * 180) / Math.PI;
}

export const limbVector = (deg, out) => ({ x: Math.sin(rad(deg)) * out, y: Math.cos(rad(deg)) });

// Are all the body parts this pose needs in the picture?
// Points must be in pixels: normalised 0-1 values would distort the angles.
export function allVisible(pose, pts, width, height, mirrored = false) {
  return Object.entries(SIDES).every(([side, s]) => (pose.legs ? ['arm', 'leg'] : ['arm']).every((kind) => (
    !targetFor(pose, kind, side, mirrored) || s[kind].every((i) => {
      const p = pts[i];
      return p && (p.visibility ?? 1) > 0.5 && p.x >= 0 && p.y >= 0 && p.x <= width && p.y <= height;
    })
  )));
}

// Which [upper, lower] target applies to this side of the body.
export function targetFor(pose, kind, side, mirrored) {
  const first = (side === 'left') !== mirrored;
  return pose[kind === 'arm' ? 'arms' : 'legs'][first ? 0 : 1];
}

function scoreVariant(pose, pts, mirrored) {
  const limbs = [];
  const turn = facing(pts);
  const add = (limb, error) => {
    limbs.push({ ...limb, score: 100 * Math.min(1, Math.max(0, (ZERO - error) / (ZERO - PERFECT))) });
  };
  for (const [side, s] of Object.entries(SIDES)) {
    for (const kind of pose.legs ? ['arm', 'leg'] : ['arm']) {
      const target = targetFor(pose, kind, side, mirrored);
      if (!target) continue;
      for (const part of [0, 1]) {
        const actual = limbAngle(pts[s[kind][part]], pts[s[kind][part + 1]], s.out * turn);
        add({ side, kind, part, actual, target: target[part] }, diff(actual, target[part]));
      }
    }
  }
  if (pose.lean) {
    const side = mirrored ? 'right' : 'left'; // side A
    const mid = (a, b) => ({ x: (pts[a].x + pts[b].x) / 2, y: (pts[a].y + pts[b].y) / 2 });
    const actual = 180 - limbAngle(mid(23, 24), mid(11, 12), SIDES[side].out * turn);
    // A lean is small, so each degree counts for more than on a limb.
    add({ side, kind: 'lean', actual, target: pose.lean }, diff(actual, pose.lean) * 3.5);
  }
  const mean = limbs.reduce((sum, l) => sum + l.score, 0) / limbs.length;
  const worst = limbs.reduce((a, b) => (b.score < a.score ? b : a));
  // Weight the worst limb heavily so one wrong arm cannot hide behind a good average.
  return { score: Math.round(mean * 0.5 + worst.score * 0.5), worst, mirrored };
}

// Returns the better mirror image, or null when neither is fully in view.
export function matchPose(pose, pts, preferMirrored = false, inView = () => true) {
  const [keep, other] = [preferMirrored, !preferMirrored]
    .map((mirrored) => (inView(mirrored) ? scoreVariant(pose, pts, mirrored) : null));
  if (!keep || !other) return keep ?? other;
  return other.score > keep.score + 8 ? other : keep; // margin stops the outline flickering
}

export function hintFor({ side, kind, part, actual, target }) {
  if (kind === 'lean') {
    const other = side === 'left' ? 'right' : 'left';
    return `Lean to your ${diffSigned(target, actual) > 0 ? side : other}`;
  }
  const name = { arm: ['elbow', 'hand'], leg: ['knee', 'foot'] }[kind][part];
  const a = limbVector(actual, 1);
  const t = limbVector(target, 1);
  if (Math.abs(t.y - a.y) + 0.01 >= Math.abs(t.x - a.x)) { // on a tie, "raise" is clearer than "out"
    return `${t.y < a.y ? 'Raise' : 'Lower'} your ${side} ${name}`;
  }
  return `Move your ${side} ${name} ${t.x > a.x ? 'out' : 'in'}`;
}

// Reads the pose out of a photo's body points (in pixels), or returns null if no arm is clear.
export function poseFromPoints(pts, width, height) {
  const seen = (ids) => ids.every((i) => (pts[i].visibility ?? 1) > 0.5
    && pts[i].x >= 0 && pts[i].y >= 0 && pts[i].x <= width && pts[i].y <= height);
  const mid = (a, b) => ({ x: (pts[a].x + pts[b].x) / 2, y: (pts[a].y + pts[b].y) / 2 });
  const neck = mid(11, 12), hips = mid(23, 24);
  const torso = Math.hypot(neck.x - hips.x, neck.y - hips.y);
  const turn = facing(pts);
  const limb = (side, kind) => {
    const ids = SIDES[side][kind];
    if (!torso || !seen(ids)) return null;
    const angle = (i) => Math.round(limbAngle(pts[ids[i]], pts[ids[i + 1]], SIDES[side].out * turn));
    const length = (i) => Math.hypot(pts[ids[i]].x - pts[ids[i + 1]].x, pts[ids[i]].y - pts[ids[i + 1]].y) / torso;
    return [angle(0), angle(1), length(0), length(1)];
  };
  const arms = [limb('left', 'arm'), limb('right', 'arm')];
  if (!arms[0] && !arms[1]) return null;
  const pose = { arms };
  const legs = [limb('left', 'leg'), limb('right', 'leg')];
  if (legs[0] && legs[1]) pose.legs = legs;
  if (seen([23, 24])) {
    const lean = Math.round(diffSigned(180, limbAngle(hips, neck, turn)));
    if (Math.abs(lean) >= 6) pose.lean = lean;
  }
  return pose;
}

export const GREEN_AT = 80;
const RED_BELOW = 72; // lower than GREEN_AT so the colour does not flicker at the edge
const HOLD_MS = 800;
const EASE_AFTER_MS = 8000;
const EASE_MAX = 15;

// Decides red or green, and when to click. Call once per camera frame.
export class AutoShutter {
  constructor() { this.reset(); }
  reset() { this.green = false; this.greenSince = 0; this.tryingMs = 0; this.last = null; this.done = false; }
  update(score, now) { // score is null when the needed body parts are not in view
    const dt = this.last === null ? 0 : Math.min(now - this.last, 250);
    this.last = now;
    if (this.done || score === null) {
      this.green = false;
      return { green: false, progress: 0, click: false };
    }
    if (!this.green) this.tryingMs += dt;
    // Someone who is stuck gets a gradually easier target.
    const ease = Math.min(EASE_MAX, Math.max(0, (this.tryingMs - EASE_AFTER_MS) / 400));
    const green = score >= (this.green ? RED_BELOW : GREEN_AT) - ease;
    if (green && !this.green) this.greenSince = now;
    this.green = green;
    const progress = green ? Math.min(1, (now - this.greenSince) / HOLD_MS) : 0;
    const click = progress === 1;
    if (click) this.done = true; // one photo per pose, until reset()
    return { green, progress, click };
  }
}
