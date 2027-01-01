// Pose library and matching logic. No browser APIs here, so it runs under Node for tests.
//
// A limb is stored as the direction it points, in degrees:
//   0 = straight down, 90 = straight out to the side, 180 = straight up,
//   negative = across the body. Directions work for any height or camera distance.
// arms/legs are [side A, side B], each [upper, lower]. Either mirror image is accepted.
export const POSES = [
  { style: 'Photo', name: 'Hands on hips', arms: [[45, -40], [45, -40]] },
  { style: 'Photo', name: 'One hand on hip', arms: [[45, -40], [8, 5]] },
  { style: 'Photo', name: 'Hand on chin', arms: [[10, -150], [8, 5]] },
  { style: 'Photo', name: 'Hand in hair', arms: [[125, -140], [8, 5]] },
  { style: 'Photo', name: 'Hands behind head', arms: [[125, -140], [125, -140]] },
  { style: 'Photo', name: 'Big wave', arms: [[95, 165], [8, 5]] },
  { style: 'Photo', name: 'Victory V', arms: [[155, 155], [155, 155]] },
  { style: 'Photo', name: 'One arm up', arms: [[165, 172], [45, -40]] },
  { style: 'Photo', name: 'Point at the view', arms: [[95, 95], [8, 5]] },
  { style: 'Photo', name: 'Hand on wall', arms: [[60, 130], [8, 5]] },
  { style: 'Photo', name: 'Hand on railing', arms: [[40, 40], [8, 5]] },
  { style: 'Gym', name: 'Double biceps', arms: [[90, 180], [90, 180]] },
  { style: 'Gym', name: 'One-arm flex', arms: [[90, 180], [45, -40]] },
  { style: 'Gym', name: 'Overhead press', arms: [[172, 180], [172, 180]] },
  { style: 'Gym', name: 'Wide squat', arms: [[45, -40], [45, -40]], legs: [[60, 0], [60, 0]] },
  { style: 'Dance', name: 'Arms wide', arms: [[90, 90], [90, 90]] },
  { style: 'Dance', name: 'Disco', arms: [[135, 135], [45, 45]] },
  { style: 'Dance', name: 'Robot', arms: [[90, 180], [90, 0]] },
  { style: 'Dance', name: 'Star', arms: [[123, 123], [123, 123]], legs: [[22, 22], [22, 22]] },
  { style: 'Yoga', name: 'Warrior', arms: [[90, 90], [90, 90]], legs: [[75, 5], [50, 50]] },
  { style: 'Yoga', name: 'Tree', arms: [[165, -165], [165, -165]], legs: [[50, -60], [0, 0]] },
  { style: 'Yoga', name: 'Goddess', arms: [[90, 180], [90, 180]], legs: [[60, 0], [60, 0]] },
];

// Poses that suit each place, by name, in the order they are suggested.
export const PLACES = {
  Beach: ['Arms wide', 'Hand in hair', 'Victory V', 'Star', 'Big wave'],
  Mountain: ['Point at the view', 'Victory V', 'Arms wide', 'Hands on hips', 'One arm up'],
  'City street': ['One hand on hip', 'Hand in hair', 'Hand on chin', 'Big wave'],
  Landmark: ['Point at the view', 'Arms wide', 'Hands on hips', 'One arm up', 'Big wave'],
  Wall: ['Hand on wall', 'One hand on hip', 'Hands behind head', 'Hand in hair'],
  Stairs: ['Hand on railing', 'One hand on hip', 'Hands on hips', 'Hand on chin'],
  'Café or indoors': ['Hand on chin', 'Hand in hair', 'One hand on hip', 'Hands behind head'],
  Park: ['Big wave', 'Hands behind head', 'Tree', 'Star', 'Arms wide'],
};

// Every menu choice: { 'Place': { Beach: [poses] }, 'Style': { Photo: [poses] } }
export const SETS = { Place: {}, Style: {} };
for (const [place, names] of Object.entries(PLACES)) {
  SETS.Place[place] = names.map((n) => POSES.find((p) => p.name === n));
}
for (const pose of POSES) (SETS.Style[pose.style] ??= []).push(pose);

// MediaPipe landmark numbers. `out` is the image direction pointing away from the body
// for someone facing the camera.
export const SIDES = {
  left: { out: 1, arm: [11, 13, 15], leg: [23, 25, 27] },
  right: { out: -1, arm: [12, 14, 16], leg: [24, 26, 28] },
};

const PERFECT = 12; // degrees of error that still count as a full match
const ZERO = 60; // degrees of error that score nothing
const rad = (d) => (d * Math.PI) / 180;
const diff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

export function limbAngle(from, to, out) {
  return (Math.atan2((to.x - from.x) * out, to.y - from.y) * 180) / Math.PI;
}

export const limbVector = (deg, out) => ({ x: Math.sin(rad(deg)) * out, y: Math.cos(rad(deg)) });

export function neededPoints(pose) {
  const kinds = pose.legs ? ['arm', 'leg'] : ['arm'];
  return Object.values(SIDES).flatMap((s) => kinds.flatMap((k) => s[k]));
}

// Points must be in pixels: normalised 0-1 values would distort the angles.
export function allVisible(pose, pts, width, height) {
  return neededPoints(pose).every((i) => {
    const p = pts[i];
    return p && (p.visibility ?? 1) > 0.5 && p.x >= 0 && p.y >= 0 && p.x <= width && p.y <= height;
  });
}

// Which [upper, lower] target applies to this side of the body.
export function targetFor(pose, kind, side, mirrored) {
  const first = (side === 'left') !== mirrored;
  return pose[kind === 'arm' ? 'arms' : 'legs'][first ? 0 : 1];
}

function scoreVariant(pose, pts, mirrored) {
  const limbs = [];
  for (const [side, s] of Object.entries(SIDES)) {
    for (const kind of pose.legs ? ['arm', 'leg'] : ['arm']) {
      const target = targetFor(pose, kind, side, mirrored);
      for (const part of [0, 1]) {
        const actual = limbAngle(pts[s[kind][part]], pts[s[kind][part + 1]], s.out);
        const error = diff(actual, target[part]);
        const score = 100 * Math.min(1, Math.max(0, (ZERO - error) / (ZERO - PERFECT)));
        limbs.push({ side, kind, part, actual, target: target[part], score });
      }
    }
  }
  const mean = limbs.reduce((sum, l) => sum + l.score, 0) / limbs.length;
  const worst = limbs.reduce((a, b) => (b.score < a.score ? b : a));
  // Weight the worst limb heavily so one wrong arm cannot hide behind a good average.
  return { score: Math.round(mean * 0.5 + worst.score * 0.5), worst, mirrored };
}

export function matchPose(pose, pts, preferMirrored = false) {
  const keep = scoreVariant(pose, pts, preferMirrored);
  const other = scoreVariant(pose, pts, !preferMirrored);
  return other.score > keep.score + 8 ? other : keep; // margin stops the outline flickering
}

export function hintFor({ side, kind, part, actual, target }) {
  const name = { arm: ['elbow', 'hand'], leg: ['knee', 'foot'] }[kind][part];
  const a = limbVector(actual, 1);
  const t = limbVector(target, 1);
  if (Math.abs(t.y - a.y) + 0.01 >= Math.abs(t.x - a.x)) { // on a tie, "raise" is clearer than "out"
    return `${t.y < a.y ? 'Raise' : 'Lower'} your ${side} ${name}`;
  }
  return `Move your ${side} ${name} ${t.x > a.x ? 'out' : 'in'}`;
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
