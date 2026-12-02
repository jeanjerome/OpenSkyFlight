import * as THREE from 'three';
import { sample } from './keyframes.js';

/** Spacing of the samples along the path (m) */
const STEP = 2;

/** Time step of the integration of the speed along the path (s) */
const TIME_STEP = 1 / 240;

const G = 9.81;
const DEG = Math.PI / 180;

/** Length over which a pull builds up to its radius and eases off it (m): about half a second of flight */
const ONSET = 90;

/**
 * A path flown as a pilot strings aerobatic figures together, which a path
 * drawn on the map cannot hold (it gives one altitude per place, so it never
 * passes the vertical). From a start, level on a heading, each move carries
 * the aircraft's own frame on:
 * - { straight: m }: straight ahead;
 * - { pull: °, radius: m }: pitching about its wing axis on that radius,
 *   toward its own top (a negative angle pushes), whatever its roll: a pull
 *   with the wings level climbs, banked 80° it turns, inverted it dives;
 * - { roll: °, over: m }: rolling about the flight path (positive to the
 *   right) along a straight of that length;
 * - a pull may carry a `roll` as well, spread over its arc (a rolling pull).
 * A loop is a pull of 360°, an Immelmann a pull of 180° then a roll of 180°,
 * a split-S that roll then that pull, a break turn a roll, a pull and the
 * roll back.
 *
 * The speed is either keyed over time, or follows the energy: with
 * `energy` (0 to 1) the aircraft trades that share of the height it gains
 * for speed, from `speed` at the start (1: no thrust to spare, 0: constant
 * speed), never slower than `minSpeed`.
 *
 * The lift direction is the path's own (upAt), rolls included: the bank is
 * not worked out from the turns as on a FlightPath.
 */
export default class FigurePath {
  /**
   * @param {{x: number, z: number, msl: number}} start - world position (m)
   * @param {number} heading - compass heading at the start (°)
   * @param {Array<{straight?: number, pull?: number, radius?: number, roll?: number, over?: number}>} moves
   * @param {(x: number, z: number) => number} ground - ground elevation at a world position (m)
   * @param {{speed?: number|Array, energy?: number, minSpeed?: number}} [options]
   */
  constructor(start, heading, moves, ground, { speed = 200, energy, minSpeed = 90 } = {}) {
    this.speed = speed;
    const h = heading * DEG;
    // World frame: x east, y up, z south
    const forward = new THREE.Vector3(Math.sin(h), 0, -Math.cos(h));
    const up = new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3();
    const position = new THREE.Vector3(start.x, start.msl, start.z);
    const xs = [];
    const ys = [];
    const zs = [];
    const ups = [];
    const curvatures = [];
    const push = (curvature) => {
      xs.push(position.x);
      ys.push(position.y);
      zs.push(position.z);
      ups.push(up.x, up.y, up.z);
      curvatures.push(curvature);
    };
    push(0);
    const starts = [];
    for (const move of moves) {
      starts.push(xs.length - 1);
      const angle = (move.pull ?? 0) * DEG;
      const roll = (move.roll ?? 0) * DEG;
      const length = angle ? Math.abs(angle) * move.radius + ONSET : (move.straight ?? move.over ?? 0);
      const steps = Math.max(1, Math.round(length / STEP));
      const ds = length / steps;
      // The pull builds up and eases off over ONSET: a trapezoid of curvature holding the whole angle
      const onset = Math.min(ONSET, length / 2);
      const peak = angle / (length - onset);
      let rolled = 0;
      for (let k = 0; k < steps; k++) {
        const s = (k + 0.5) * ds;
        const curvature = peak * Math.min(1, s / onset, (length - s) / onset);
        right.crossVectors(forward, up).normalize();
        // Half the turn, the step, the other half: the chord of the arc
        const half = (curvature * ds) / 2;
        forward.applyAxisAngle(right, half);
        position.addScaledVector(forward, ds);
        forward.applyAxisAngle(right, half).normalize();
        up.crossVectors(right, forward).normalize();
        if (roll) {
          const w = (k + 1) / steps;
          const eased = roll * w * w * (3 - 2 * w);
          up.applyAxisAngle(forward, eased - rolled);
          rolled = eased;
        }
        push(curvature);
      }
    }
    this.xs = Float64Array.from(xs);
    this.ys = Float64Array.from(ys);
    this.zs = Float64Array.from(zs);
    this._ups = Float64Array.from(ups);
    const n = xs.length;
    /** Mean spacing of the samples (m): the moves round their lengths to whole steps of about STEP */
    this._ds = STEP;
    // Distance of each sample along the path
    const along = new Float64Array(n);
    for (let k = 1; k < n; k++) {
      along[k] = along[k - 1] + Math.hypot(xs[k] - xs[k - 1], ys[k] - ys[k - 1], zs[k] - zs[k - 1]);
    }
    this._along = along;
    this._moveStarts = starts;
    /** Length of the path (m) */
    this.length = along[n - 1];
    this.ground = Float64Array.from(xs, (x, k) => ground(x, zs[k]));

    // Distance flown against time
    const speedAtHeight = (y) => Math.max(minSpeed, Math.sqrt(Math.max(0, speed0 ** 2 - 2 * G * energy * (y - ys[0]))));
    const speed0 = sample(speed, 0);
    const byEnergy = energy !== undefined;
    const distances = [0];
    const speeds = [speed0];
    let s = 0;
    let t = 0;
    const p = new THREE.Vector3();
    while (s < this.length) {
      const v = byEnergy ? speedAtHeight(this.positionAtDistance(s, p).y) : sample(speed, t + TIME_STEP / 2, 'smooth');
      s += v * TIME_STEP;
      t += TIME_STEP;
      distances.push(s);
      speeds.push(v);
    }
    this._distances = Float64Array.from(distances);
    this._speeds = Float64Array.from(speeds);
    /** Time to fly the whole path (s) */
    this.duration = t;

    // Load factor along the lift at each sample: the pull's own, plus the weight it carries
    let low = Infinity;
    let high = -Infinity;
    for (let k = 0; k < n; k++) {
      const v = this.speedAt(this.timeAtDistance(along[k]));
      const load = (curvatures[k] * v * v) / G + ups[3 * k + 1];
      low = Math.min(low, load);
      high = Math.max(high, load);
    }
    /** Range of the load factor along the path (g); its turns are pulls, so no sideways load */
    this.loads = { turn: 0, vertical: [low, high] };
  }

  /** Sample index and share for a distance along the path */
  _index(s) {
    const along = this._along;
    const n = along.length;
    if (s <= 0) return [0, s / (along[1] - along[0])];
    if (s >= along[n - 1]) return [n - 2, 1 + (s - along[n - 1]) / (along[n - 1] - along[n - 2])];
    let lo = Math.min(n - 2, Math.floor(s / this._ds));
    while (lo > 0 && along[lo] > s) lo--;
    while (lo < n - 2 && along[lo + 1] < s) lo++;
    return [lo, (s - along[lo]) / (along[lo + 1] - along[lo])];
  }

  /** Distance flown at time t (m); past either end, at the speed there */
  distanceAt(t) {
    const d = this._distances;
    if (t <= 0) return t * this._speeds[0];
    const f = t / TIME_STEP;
    const i = Math.floor(f);
    if (i >= d.length - 1) return d[d.length - 1] + (t - (d.length - 1) * TIME_STEP) * this._speeds[d.length - 1];
    return d[i] + (d[i + 1] - d[i]) * (f - i);
  }

  /** Speed at time t (m/s) */
  speedAt(t) {
    const v = this._speeds;
    const f = Math.max(0, Math.min(v.length - 1, t / TIME_STEP));
    const i = Math.min(v.length - 2, Math.floor(f));
    return v[i] + (v[i + 1] - v[i]) * (f - i);
  }

  /** World position at a distance along the path; past either end, straight on */
  positionAtDistance(s, target = new THREE.Vector3()) {
    const [i, w] = this._index(s);
    const at = (a) => a[i] + (a[i + 1] - a[i]) * w;
    return target.set(at(this.xs), at(this.ys), at(this.zs));
  }

  /** World position at time t */
  positionAt(t, target = new THREE.Vector3()) {
    return this.positionAtDistance(this.distanceAt(t), target);
  }

  /** Lift direction at time t: the top of the aircraft, its rolls included */
  upAt(t, target = new THREE.Vector3()) {
    const [i, f] = this._index(this.distanceAt(t));
    const w = Math.max(0, Math.min(1, f));
    const u = this._ups;
    return target
      .set(
        u[3 * i] + (u[3 * i + 3] - u[3 * i]) * w,
        u[3 * i + 1] + (u[3 * i + 4] - u[3 * i + 1]) * w,
        u[3 * i + 2] + (u[3 * i + 5] - u[3 * i + 2]) * w,
      )
      .normalize();
  }

  /** Ground elevation below a distance along the path (m) */
  groundAtDistance(s) {
    const [i, w] = this._index(s);
    return this.ground[Math.max(0, Math.min(this.ground.length - 1, Math.round(i + w)))];
  }

  /** Time at which the path passes closest to a world position (s) */
  closestTime(point) {
    let best = Infinity;
    let bestK = 0;
    for (let k = 0; k < this.xs.length; k++) {
      const d = (this.xs[k] - point.x) ** 2 + (this.ys[k] - point.y) ** 2 + (this.zs[k] - point.z) ** 2;
      if (d < best) {
        best = d;
        bestK = k;
      }
    }
    return this.timeAtDistance(this._along[bestK]);
  }

  /** Time at which a move starts, by its place in the list (s): the end of the path past the last */
  timeAtMove(index) {
    const k = this._moveStarts[index] ?? this._along.length - 1;
    return this.timeAtDistance(this._along[k]);
  }

  /** Time at which a distance along the path is reached (s) */
  timeAtDistance(s) {
    const d = this._distances;
    let lo = 0;
    let hi = d.length - 1;
    if (s >= d[hi]) return hi * TIME_STEP;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (d[mid] < s) lo = mid;
      else hi = mid;
    }
    return (lo + (s - d[lo]) / Math.max(1e-9, d[hi] - d[lo])) * TIME_STEP;
  }
}
