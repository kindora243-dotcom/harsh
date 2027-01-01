import test from 'node:test';
import assert from 'node:assert/strict';
import { ALL as POSES, SETS, SIDES, AutoShutter, allVisible, hintFor, limbVector, matchPose, poseFromPoints, targetFor } from './pose.js';
import { PlaceTracker, placeScores } from './place.js';
import { PLACE_NAMES } from './place-model.js';

// Builds body points that hold a pose exactly.
function body(pose, { mirrored = false, size = 100 } = {}) {
  const pts = [];
  const tilt = ((pose.lean ?? 0) * Math.PI * (mirrored ? -1 : 1)) / 180;
  const x = Math.sin(tilt) * 100, y = 100 - Math.cos(tilt) * 100;
  const start = { 11: [x + 33, y], 12: [x - 33, y], 23: [20, 100], 24: [-20, 100] };
  for (const [side, s] of Object.entries(SIDES)) {
    for (const kind of ['arm', 'leg']) {
      const target = kind === 'leg' && !pose.legs ? [0, 0] : targetFor(pose, kind, side, mirrored) ?? [0, 0];
      const [x, y] = start[s[kind][0]];
      let p = { x: 500 + (x * size) / 100, y: 400 + (y * size) / 100 };
      pts[s[kind][0]] = p;
      target.slice(0, 2).forEach((deg, part) => {
        const v = limbVector(deg, s.out);
        p = { x: p.x + v.x * size * 0.6, y: p.y + v.y * size * 0.6 };
        pts[s[kind][part + 1]] = p;
      });
    }
  }
  return pts;
}
const named = (n) => POSES.find((p) => p.name === n);

test('each pose matches itself, mirrored and at any size', () => {
  for (const pose of POSES) {
    for (const mirrored of [false, true]) {
      for (const size of [40, 150]) assert.equal(matchPose(pose, body(pose, { mirrored, size })).score, 100, pose.name);
    }
  }
});

test('no pose turns green for another card shown with it', () => {
  const sets = Object.values(SETS).flatMap((s) => Object.values(s));
  for (const set of sets) for (const a of set) for (const b of set) {
    const together = Math.floor(set.indexOf(a) / 5) === Math.floor(set.indexOf(b) / 5);
    if (a !== b && together) assert.ok(matchPose(a, body(b)).score < 65, `${b.name} passed as ${a.name}`);
  }
});

test('hints name the body part and direction', () => {
  const m = matchPose({ arms: [[90, 90], [90, 90]] }, body({ arms: [[0, 0], [90, 90]] }));
  assert.equal(hintFor(m.worst), 'Raise your left elbow');
});

test('points outside the picture do not count', () => {
  const pose = named('Arms wide');
  assert.equal(allVisible(pose, body(pose), 1000, 1000), true);
  assert.equal(allVisible(pose, body(pose), 600, 1000), false);
});

test('clicks once after a steady hold', () => {
  const s = new AutoShutter();
  let clicks = 0;
  for (let t = 0; t <= 3000; t += 50) if (s.update(90, t).click) { clicks++; assert.equal(t, 800); }
  assert.equal(clicks, 1);
});

test('breaking the pose restarts the hold', () => {
  const s = new AutoShutter();
  s.update(90, 0);
  assert.equal(s.update(20, 700).green, false);
  s.update(90, 750);
  assert.equal(s.update(90, 1000).click, false);
  assert.equal(s.update(90, 1550).click, true);
});

test('losing the body never clicks', () => {
  const s = new AutoShutter();
  s.update(90, 0);
  assert.equal(s.update(null, 900).click, false);
  assert.equal(s.update(90, 950).click, false);
});

test('gets easier when stuck, but not for a wrong pose', () => {
  const near = new AutoShutter();
  const wrong = new AutoShutter();
  let nearClicked = false;
  for (let t = 0; t < 30000; t += 50) {
    if (near.update(70, t).click) { nearClicked = true; assert.ok(t > 8000); }
    assert.equal(wrong.update(50, t).green, false);
  }
  assert.ok(nearClicked);
});

test('every detectable place has poses', () => {
  for (const name of PLACE_NAMES) assert.ok(SETS.Place[name]?.length, name);
});

test('place scores are probabilities', () => {
  const scores = placeScores(Array.from({ length: 1024 }, (_, i) => Math.sin(i)));
  assert.equal(scores.length, PLACE_NAMES.length);
  assert.ok(Math.abs(scores.reduce((a, b) => a + b) - 1) < 1e-9);
});

test('place needs several confident looks and ignores one odd frame', () => {
  const only = (i) => PLACE_NAMES.map((_, j) => (i === j ? 1 : 0));
  const t = new PlaceTracker();
  assert.equal(t.add(only(0)), null);
  assert.equal(t.add(only(0)), null);
  assert.equal(t.add(only(0)), PLACE_NAMES[0]);
  assert.equal(t.add(only(1)), PLACE_NAMES[0]);
  for (let i = 0; i < 5; i++) t.add(only(1));
  assert.equal(t.add(only(1)), PLACE_NAMES[1]);
  const unsure = new PlaceTracker();
  for (let i = 0; i < 9; i++) assert.equal(unsure.add(PLACE_NAMES.map(() => 1 / PLACE_NAMES.length)), null);
});

test('a selfie needs only the free arm in view, on either side', () => {
  const pose = named('Selfie peace sign');
  for (const mirrored of [false, true]) {
    const pts = body(pose, { mirrored });
    pts[mirrored ? 15 : 16] = { x: -50, y: 0 }; // the hand holding the phone
    const m = matchPose(pose, pts, false, (v) => allVisible(pose, pts, 1000, 1000, v));
    assert.equal(m.score, 100);
    assert.equal(m.mirrored, mirrored);
  }
  assert.equal(matchPose(pose, body(pose), false, () => false), null);
});

test('a pose also matches with your back to the camera', () => {
  const pose = named('Ta-da!');
  const pts = body(pose).map((p) => ({ x: 1000 - p.x, y: p.y })); // seen from behind, left is on the left
  assert.equal(matchPose(pose, pts).score, 100);
});

test('standing straight does not pass for a leaning pose, and the hint says which way', () => {
  const pose = named('Shoulder lean');
  const m = matchPose(pose, body({ ...pose, lean: 0 }));
  assert.ok(m.score < 85);
  assert.equal(hintFor(m.worst), 'Lean to your left');
});

test('every place has its own poses, each with a tip', () => {
  const own = POSES.filter((p) => p.tip);
  assert.equal(own.length, 40);
  assert.equal(new Set(POSES.map((p) => p.name)).size, POSES.length);
});

test('a pose read from a photo matches that photo, and its mirror image', () => {
  for (const pose of POSES) {
    const pts = body(pose);
    const copy = poseFromPoints(pts, 1000, 1000);
    assert.ok(matchPose(copy, pts).score >= 99, pose.name);
    assert.ok(matchPose(copy, body(pose, { mirrored: true })).score >= 97, `${pose.name} mirrored`);
  }
});

test('a photo with no visible arm gives no pose', () => {
  const pts = body(named('Arms wide')).map((p) => ({ ...p, visibility: 0.1 }));
  assert.equal(poseFromPoints(pts, 1000, 1000), null);
});
