// Works out where the user is from image embeddings. No browser APIs, so it runs under Node for tests.
import { BIAS, PLACE_NAMES, SCALE, WEIGHTS } from './place-model.js';

const weights = Int8Array.from(atob(WEIGHTS), (c) => c.charCodeAt(0));
const SURE = 0.6; // below this, say nothing rather than guess
const KEEP = 0.6; // how much earlier looks count, so one odd frame cannot change the place
const MIN_LOOKS = 3;

// Returns one probability per entry in PLACE_NAMES.
export function placeScores(embedding) {
  const size = Math.hypot(...embedding);
  const raw = BIAS.map((bias, row) => {
    let sum = 0;
    for (let i = 0; i < embedding.length; i++) sum += embedding[i] * weights[row * embedding.length + i];
    return bias + (sum * SCALE) / size;
  });
  const top = Math.max(...raw);
  const exp = raw.map((r) => Math.exp(r - top));
  const total = exp.reduce((a, b) => a + b);
  return exp.map((e) => e / total);
}

export class PlaceTracker {
  constructor() { this.reset(); }
  reset() { this.average = null; this.looks = 0; }
  // Returns the place name, or null while unsure.
  add(scores) {
    this.average = this.average ? this.average.map((a, i) => a * KEEP + scores[i] * (1 - KEEP)) : scores;
    this.looks++;
    const best = Math.max(...this.average);
    return this.looks >= MIN_LOOKS && best >= SURE ? PLACE_NAMES[this.average.indexOf(best)] : null;
  }
}
