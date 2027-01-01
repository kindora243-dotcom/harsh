import test from 'node:test';
import assert from 'node:assert/strict';
import { POSES, SETS, SIDES, AutoShutter, allVisible, hintFor, limbVector, matchPose, targetFor } from './pose.js';

// Builds body points that hold a pose exactly.
function body(pose, { mirrored = false, size = 100 } = {}) {
  const pts = [];
  const start = { 11: [33, 0], 12: [-33, 0], 23: [20, 100], 24: [-20, 100] };
  for (const [side, s] of Object.entries(SIDES)) {
    for (const kind of ['arm', 'leg']) {
      const target = kind === 'leg' && !pose.legs ? [0, 0] : targetFor(pose, kind, side, mirrored);
      const [x, y] = start[s[kind][0]];
      let p = { x: 500 + (x * size) / 100, y: 400 + (y * size) / 100 };
      pts[s[kind][0]] = p;
      target.forEach((deg, part) => {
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

test('no pose turns green for another in the same menu choice', () => {
  const sets = Object.values(SETS).flatMap((s) => Object.values(s));
  for (const set of sets) for (const a of set) for (const b of set) {
    if (a !== b) assert.ok(matchPose(a, body(b)).score < 65, `${b.name} passed as ${a.name}`);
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
