// Draws poses as line-art people, for the camera outline and the Pose ideas cards.
import { SIDES, limbVector, targetFor } from './pose.js';

const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

// Shoulder and hip points for a standing person. `torso` is the shoulder-to-hip length.
export function standing(x, hipY, torso) {
  const at = (dx, dy) => ({ x: x + dx * torso, y: hipY + dy * torso });
  return { 11: at(0.34, -1), 12: at(-0.34, -1), 23: at(0.19, 0), 24: at(-0.19, 0) };
}

// A limb that narrows from radius r1 to r2.
function limb(ctx, a, b, r1, r2, grow) {
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const nx = -Math.sin(angle), ny = Math.cos(angle);
  const p = Math.max(0, r1 + grow), q = Math.max(0, r2 + grow);
  ctx.beginPath();
  ctx.moveTo(a.x + nx * p, a.y + ny * p);
  ctx.lineTo(b.x + nx * q, b.y + ny * q);
  ctx.arc(b.x, b.y, q, angle + Math.PI / 2, angle - Math.PI / 2, true);
  ctx.lineTo(a.x - nx * p, a.y - ny * p);
  ctx.arc(a.x, a.y, p, angle - Math.PI / 2, angle + Math.PI / 2, true);
  ctx.fill();
}

// Outlines the joined-up shapes, hiding any line already drawn behind them.
function outline(ctx, shapes, color, line) {
  const fill = (mode, grow) => {
    ctx.globalCompositeOperation = mode;
    for (const shape of shapes) shape(grow);
  };
  ctx.fillStyle = color;
  fill('source-over', line / 2);
  fill('destination-out', -line / 2);
  ctx.globalCompositeOperation = 'source-over';
}

const ARM = [0.58, 0.5]; // upper and lower length, in torso lengths
const HAND = 0.2;

function armPoints(pose, body, side, mirrored, T) {
  const target = targetFor(pose, 'arm', side, mirrored);
  if (!target) return null; // this arm is holding the phone
  const points = [body[SIDES[side].arm[0]]];
  const lengths = [...(pose.reach ?? ARM), HAND];
  [target[0], target[1], target[1]].forEach((deg, i) => {
    const v = limbVector(deg, SIDES[side].out);
    points.push({ x: points[i].x + v.x * T * lengths[i], y: points[i].y + v.y * T * lengths[i] });
  });
  return points; // shoulder, elbow, wrist, fingertips
}

// `body` holds points 11, 12 (shoulders) and 23, 24 (hips). Needs a canvas with nothing else on it.
export function drawFigure(ctx, pose, body, mirrored, color) {
  const neck = mix(body[11], body[12], 0.5);
  const hips = mix(body[23], body[24], 0.5);
  const T = Math.hypot(neck.x - hips.x, neck.y - hips.y);
  if (!T) return;
  const line = Math.max(2, T * 0.026);
  const up = { x: (neck.x - hips.x) / T, y: (neck.y - hips.y) / T };
  // A point `x` torso lengths to the person's left of the spine and `y` above the hips.
  const spot = (x, y) => ({ x: hips.x + (-up.y * x + up.x * y) * T, y: hips.y + (up.x * x + up.y * y) * T });
  const across = (a, b) => Math.min(0.5, Math.hypot(a.x - b.x, a.y - b.y) / 2 / T);
  const sw = across(body[11], body[12]);
  const hw = across(body[23], body[24]);
  const tilt = Math.atan2(up.x, -up.y);

  const torso = (grow) => {
    const half = [[0.07, 1.16], [sw * 0.75, 1.07], [sw * 1.02, 0.98], [sw * 0.84, 0.78],
      [sw * 0.66, 0.42], [hw + 0.09, 0.14], [hw + 0.11, -0.04]];
    const ring = [...half.map(([x, y]) => spot(x, y)), ...half.reverse().map(([x, y]) => spot(-x, y))];
    ctx.beginPath();
    ring.forEach((p, i) => { // curve through the middle of each side
      const m = mix(p, ring[(i + 1) % ring.length], 0.5);
      if (i) ctx.quadraticCurveTo(p.x, p.y, m.x, m.y); else ctx.moveTo(m.x, m.y);
    });
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(0.01, (T * 0.03 + grow) * 2);
    ctx.stroke();
  };
  const head = (grow) => {
    const top = spot(0, 1.47), jaw = spot(0, 1.36);
    ctx.beginPath();
    ctx.ellipse(top.x, top.y, T * 0.16 + grow, T * 0.16 + grow, tilt, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(jaw.x, jaw.y, T * 0.135 + grow, T * 0.185 + grow, tilt, 0, Math.PI * 2);
    ctx.fill();
  };
  const shapes = [torso, head, (g) => limb(ctx, spot(0, 1.0), spot(0, 1.25), T * 0.085, T * 0.07, g)];
  for (const side of ['left', 'right']) {
    const out = SIDES[side].out;
    const target = pose.legs ? targetFor(pose, 'leg', side, mirrored) : [2, 1];
    const points = [body[SIDES[side].leg[0]]];
    target.forEach((deg, i) => {
      const v = limbVector(deg, out);
      points.push({ x: points[i].x + v.x * T * 0.8, y: points[i].y + v.y * T * 0.8 });
    });
    const [hip, knee, foot] = points;
    shapes.push((g) => limb(ctx, hip, knee, T * 0.15, T * 0.09, g));
    shapes.push((g) => limb(ctx, knee, foot, T * 0.09, T * 0.055, g));
    const toe = { x: foot.x + out * T * 0.1, y: foot.y + T * 0.05 };
    shapes.push((g) => limb(ctx, foot, toe, T * 0.055, T * 0.045, g));
  }

  const detail = (draw) => { // thin lines for hair and clothes
    ctx.beginPath();
    draw();
    ctx.strokeStyle = color;
    ctx.lineWidth = line * 0.75;
    ctx.stroke();
  };
  ctx.save();
  if (!pose.legs) { // legs are free, so the drawing stops at the thighs
    ctx.beginPath();
    ctx.rect(0, 0, ctx.canvas.width, hips.y + T * 0.55);
    ctx.clip();
  }
  outline(ctx, shapes, color, line);
  detail(() => { // hairline, collar, belt
    for (const [x, y, cy] of [[0.15, 1.45, 1.66], [0.13, 1.08, 0.9], [hw + 0.12, 0.1, 0.06]]) {
      const a = spot(-x, y), c = spot(0, cy), b = spot(x, y);
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
    }
  });
  for (const side of ['left', 'right']) {
    const points = armPoints(pose, body, side, mirrored, T);
    if (!points) continue;
    const [shoulder, elbow, wrist, tip] = points;
    const upper = (g) => limb(ctx, shoulder, elbow, T * 0.085, T * 0.065, g);
    outline(ctx, [
      upper,
      (g) => limb(ctx, elbow, wrist, T * 0.065, T * 0.042, g),
      (g) => limb(ctx, wrist, tip, T * 0.05, T * 0.032, g),
    ], color, line);
    // Blend the arm into the shoulder: near the joint, draw body and arm as one shape.
    ctx.save();
    ctx.beginPath();
    ctx.arc(shoulder.x, shoulder.y, T * 0.12, 0, Math.PI * 2);
    ctx.clip();
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    outline(ctx, [...shapes, upper], color, line);
    ctx.restore();
    const angle = Math.atan2(elbow.y - shoulder.y, elbow.x - shoulder.x);
    detail(() => { // sleeve
      const p = mix(shoulder, elbow, 0.55);
      const r = T * 0.072;
      ctx.moveTo(p.x - Math.sin(angle) * r, p.y + Math.cos(angle) * r);
      ctx.lineTo(p.x + Math.sin(angle) * r, p.y - Math.cos(angle) * r);
    });
    if (pose.hold && side === (mirrored ? 'right' : 'left')) drawHeld(ctx, pose.hold, tip, T, color, line);
  }
  ctx.restore();
}

function drawHeld(ctx, what, at, T, color, line) {
  if (what === 'peace') {
    for (const lean of [-0.07, 0.07]) {
      const end = { x: at.x + lean * T, y: at.y - T * 0.15 };
      outline(ctx, [(g) => limb(ctx, at, end, T * 0.02, T * 0.018, g)], color, line * 0.7);
    }
  } else {
    const cup = { x: at.x, y: at.y - T * 0.07 };
    outline(ctx, [(g) => limb(ctx, cup, { x: cup.x, y: cup.y + T * 0.13 }, T * 0.08, T * 0.06, g)], color, line);
  }
}

// Simple backdrops, as [colour, x, y, width, height] blocks in fractions of the card.
const SCENES = {
  Beach: [['#7db4d8', 0, 0, 1, 0.5], ['#2f7fa6', 0, 0.5, 1, 0.22], ['#cdb083', 0, 0.72, 1, 0.28]],
  Mountain: [['#8fb0c9', 0, 0, 1, 1], ['^#5d7285', -0.2, 0.25, 0.9, 0.75], ['^#3f5263', 0.35, 0.4, 0.95, 0.6]],
  'City street': [['#8b97a6', 0, 0, 1, 1], ['#4b5666', 0, 0.1, 0.3, 0.75], ['#5c6878', 0.68, 0.22, 0.32, 0.63], ['#39404b', 0, 0.85, 1, 0.15]],
  Landmark: [['#8fb3cf', 0, 0, 1, 1], ['^#a98f6b', 0.1, 0.14, 0.8, 0.22], ['#a98f6b', 0.18, 0.36, 0.1, 0.5], ['#a98f6b', 0.45, 0.36, 0.1, 0.5], ['#a98f6b', 0.72, 0.36, 0.1, 0.5], ['#77634a', 0, 0.85, 1, 0.15]],
  Wall: [['#96563f', 0, 0, 1, 1], ...[0.14, 0.3, 0.46, 0.62, 0.78].map((y) => ['#7a4331', 0, y, 1, 0.02])],
  Stairs: [['#7d8288', 0, 0, 1, 1], ...[0, 1, 2, 3].map((i) => [i % 2 ? '#565b61' : '#656a70', 0, 0.52 + i * 0.12, 1, 0.12])],
  'Café or indoors': [['#4d3626', 0, 0, 1, 1], ['#d99a4e', 0, 0.14, 1, 0.04], ['#d99a4e', 0, 0.38, 1, 0.04], ['#33231a', 0, 0.8, 1, 0.2]],
  Park: [['#93bcd1', 0, 0, 1, 1], ['#3f6b43', 0, 0.3, 1, 0.35], ['#5d8f52', 0, 0.62, 1, 0.38]],
};

export function drawCard(canvas, pose, place) {
  const w = canvas.width, h = canvas.height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#3a3f47';
  ctx.fillRect(0, 0, w, h);
  for (const [color, x, y, bw, bh] of SCENES[place] ?? []) {
    ctx.fillStyle = color.replace('^', '');
    if (color[0] === '^') { // a triangle
      ctx.beginPath();
      ctx.moveTo(x * w, (y + bh) * h);
      ctx.lineTo((x + bw / 2) * w, y * h);
      ctx.lineTo((x + bw) * w, (y + bh) * h);
      ctx.fill();
    } else ctx.fillRect(x * w, y * h, bw * w, bh * h);
  }
  ctx.fillStyle = '#0006'; // dim it so the white drawing stands out
  ctx.fillRect(0, 0, w, h);
  const figure = document.createElement('canvas');
  figure.width = w;
  figure.height = h;
  // As large as fits: wide poses are drawn smaller.
  const unit = standing(0, 0, 1);
  const spread = Math.max(...['left', 'right'].flatMap((side) => (armPoints(pose, unit, side, false, 1) ?? [])
    .map((p) => Math.abs(p.x))), pose.legs ? 1 : 0);
  const torso = Math.min(h * (pose.legs ? 0.235 : 0.33), (w * 0.46) / (spread + 0.05));
  const body = standing(w / 2, h * (pose.legs ? 0.53 : 0.8), torso);
  drawFigure(figure.getContext('2d'), pose, body, false, '#fff');
  ctx.drawImage(figure, 0, 0);
}
