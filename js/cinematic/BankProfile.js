import * as THREE from 'three';

const G = 9.81;
const DEG = Math.PI / 180;

/** Time step of the table (s) */
const STEP = 1 / 120;

/** Half-span over which the path's acceleration is read (s), as for the aircraft's load */
const SPAN = 0.45;

/** Half-span of the last smoothing of the bank, which rounds the starts and ends of the rolls (s) */
const SMOOTHING = 0.15;

/** Vertical load factor below which an aircraft allowed to roll inverted does so to pull instead of pushing */
const INVERT_BELOW = -0.5;

/** Change of bank beyond which the bank flips over (rolling inverted or back): it then keeps the turning sense */
const FLIP = 150 * DEG;

/**
 * Bank of an aircraft flying a path, worked out once for the whole path so
 * that any time can be read on its own, frame by frame:
 * - the bank of a level turn for the sideways acceleration of the path
 *   (tan φ = sideways / max(g + vertical, g)): pushing over a crest no
 *   longer tips the aircraft on its side, pulling up still banks it more;
 * - no more than `maxBank` (°);
 * - rolling no faster than `rollRate` (°/s), the rolls starting before the
 *   turns and ending after them as a pilot anticipates;
 * - with `invert`, rolled inverted where the path asks for a vertical load
 *   below INVERT_BELOW, pulling toward the ground instead of pushing over,
 *   and back upright after, both rolls turning the same way.
 */
export default class BankProfile {
  /**
   * @param {import('./FlightPath.js').default} path
   * @param {{maxBank?: number, rollRate?: number, invert?: boolean}} [options]
   */
  constructor(path, { maxBank = 65, rollRate = 90, invert = false } = {}) {
    this.from = -SPAN - 5;
    const to = path.duration + SPAN + 5;
    const n = Math.ceil((to - this.from) / STEP) + 1;
    const limit = maxBank * DEG;
    const [p, a, b, forward, right, up] = Array.from({ length: 6 }, () => new THREE.Vector3());
    const acceleration = new THREE.Vector3();

    // Bank asked for by the path at each time
    const wanted = new Float64Array(n);
    let sense = 0;
    for (let k = 0; k < n; k++) {
      const t = this.from + k * STEP;
      path.positionAt(t, p);
      path.positionAt(t + 0.05, a);
      path.positionAt(t - 0.05, b);
      forward.subVectors(a, b).normalize();
      path.positionAt(t + SPAN, a);
      path.positionAt(t - SPAN, b);
      acceleration
        .copy(a)
        .add(b)
        .addScaledVector(p, -2)
        .divideScalar(SPAN * SPAN);
      right.crossVectors(forward, THREE.Object3D.DEFAULT_UP).normalize();
      up.crossVectors(right, forward).normalize();
      const sideways = acceleration.dot(right);
      const lift = G + acceleration.dot(up);
      let bank;
      if (invert && lift < INVERT_BELOW * G) bank = Math.atan2(sideways, lift);
      else bank = Math.max(-limit, Math.min(limit, Math.atan2(sideways, Math.max(lift, G))));
      // Continuous over time; a flip turns the same way as the one before
      if (k > 0) {
        let d = wrap(bank - wanted[k - 1]);
        if (Math.abs(d) > FLIP) {
          if (sense === 0) sense = Math.sign(sideways) || 1;
          if (Math.sign(d) !== sense) d += sense * 2 * Math.PI;
        }
        bank = wanted[k - 1] + d;
      }
      wanted[k] = bank;
    }

    // Roll rate limited, centred on the changes: the mean of a forward and a backward limit
    const rate = rollRate * DEG * STEP;
    const forwardPass = Float64Array.from(wanted);
    for (let k = 1; k < n; k++) {
      forwardPass[k] = Math.max(forwardPass[k - 1] - rate, Math.min(forwardPass[k - 1] + rate, wanted[k]));
    }
    const backwardPass = Float64Array.from(wanted);
    for (let k = n - 2; k >= 0; k--) {
      backwardPass[k] = Math.max(backwardPass[k + 1] - rate, Math.min(backwardPass[k + 1] + rate, wanted[k]));
    }
    const limited = new Float64Array(n);
    for (let k = 0; k < n; k++) limited[k] = (forwardPass[k] + backwardPass[k]) / 2;
    this._bank = smooth(limited, SMOOTHING / STEP);
  }

  /** Bank at a time along the path (rad, positive to the right) */
  at(t) {
    const f = (t - this.from) / STEP;
    const bank = this._bank;
    if (f <= 0) return bank[0];
    if (f >= bank.length - 1) return bank[bank.length - 1];
    const i = Math.floor(f);
    return bank[i] + (bank[i + 1] - bank[i]) * (f - i);
  }
}

function wrap(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/** Gaussian blur of a series, sigma in samples, the ends held */
function smooth(values, sigma) {
  const radius = Math.ceil(sigma * 3);
  const n = values.length;
  const out = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    let acc = 0;
    let sum = 0;
    for (let i = -radius; i <= radius; i++) {
      const w = Math.exp(-(i * i) / (2 * sigma * sigma));
      acc += values[Math.max(0, Math.min(n - 1, k + i))] * w;
      sum += w;
    }
    out[k] = acc / sum;
  }
  return out;
}
