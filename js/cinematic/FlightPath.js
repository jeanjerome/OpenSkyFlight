import * as THREE from 'three';
import { sample } from './keyframes.js';

/** Spacing of the samples along the path (m) */
const STEP = 2;

/** Time step of the integration of the speed along the path (s) */
const TIME_STEP = 1 / 240;

const G = 9.81;

/**
 * Span over which the curvature of the path is measured (samples either side,
 * 100 m): about what the aircraft covers in the 0.45 s over which its
 * attitude reads the path's acceleration
 */
const CURVATURE_SPAN = 50;

/** Smoothing of the track tried in turn until its turns meet the load limit (m), the largest kept if none does */
const SMOOTHING_GROWTH = 1.5;
const MAX_TRACK_SMOOTHING = 3000;

/** Last smoothing of the altitude profile, which rounds the joints of its arcs (m) */
const FINISH_SMOOTHING = 30;

/** Sweeps each way of the push-over limit: each lifts what the one before uncovered */
const PUSH_SWEEPS = 3;

/** Rounds of the push-over and pull-up limits */
const LIMIT_ROUNDS = 4;

/**
 * A smooth path through control points, flown at a speed that may change
 * over time, measured along the path, its climbs and descents included. The horizontal track is a centripetal Catmull-Rom spline through
 * the points. Each point sets the altitude there, above sea level (`msl`) or
 * above the ground (`agl`); between two points it eases from one to the
 * other. Above the ground the altitude follows the relief as a pilot would:
 * it climbs and descends no steeper than `maxGradient`, starting early enough
 * to clear what lies ahead, smoothed over `smoothing` metres, and never
 * passes lower than `minClearance` above the ground.
 *
 * At the path's highest speed the turns ask no more than `turnLimit` g of
 * sideways acceleration (the track is smoothed until they do), and the climbs
 * and descents keep the vertical load factor between `minLoad` and `maxLoad`
 * (the profile is raised where they would not): a fighter turns hard but not
 * in zigzags, and the relief no longer jolts its climbs and descents. A
 * pilot crossing a crest without rolling inverted pushes over at about
 * −1 g at most (minLoad); one who rolls inverted pulls instead, which allows
 * a lower minLoad.
 */
export default class FlightPath {
  /**
   * @param {{x: number, z: number, agl?: number, msl?: number}[]} points - world positions (m)
   * @param {(x: number, z: number) => number} ground - ground elevation at a world position (m)
   * @param {{speed?: number|Array, maxGradient?: number, smoothing?: number, minClearance?: number,
   *   turnLimit?: number, minLoad?: number, maxLoad?: number}} [options]
   */
  constructor(
    points,
    ground,
    {
      speed = 230,
      maxGradient = 0.35,
      smoothing = 250,
      minClearance = 25,
      turnLimit = 2,
      minLoad = -1.5,
      maxLoad = 6,
    } = {},
  ) {
    if (points.length < 2) throw new Error('A path needs at least two points');
    this.speed = speed;
    const top = topSpeed(speed);
    const spline = track(points);
    const { knots } = spline;
    let { xs, zs } = spline;
    const n = xs.length;

    // Turns no tighter than the sideways load allows at the top speed
    const turnRadius = (top * top) / (turnLimit * G);
    for (
      let sigma = 50;
      maxCurvature(xs, zs) * turnRadius > 1 && sigma <= MAX_TRACK_SMOOTHING;
      sigma *= SMOOTHING_GROWTH
    ) {
      xs = gaussian(spline.xs, sigma / STEP);
      zs = gaussian(spline.zs, sigma / STEP);
    }
    this.xs = xs;
    this.zs = zs;
    this.length = (n - 1) * STEP;

    // Ground below the track, and the altitude each point asks for
    const groundAt = new Float64Array(n);
    for (let k = 0; k < n; k++) groundAt[k] = ground(xs[k], zs[k]);
    const target = new Float64Array(n);
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      for (let k = knots[i]; k <= knots[i + 1]; k++) {
        const w = knots[i + 1] > knots[i] ? (k - knots[i]) / (knots[i + 1] - knots[i]) : 0;
        const e = w * w * (3 - 2 * w);
        const va = a.msl ?? groundAt[k] + (a.agl ?? 100);
        const vb = b.msl ?? groundAt[k] + (b.agl ?? 100);
        target[k] = va + (vb - va) * e;
      }
    }

    // Climbs and descents no steeper than the gradient (the highest cone over
    // the targets), smoothed; then kept above the ground, and raised where it
    // would push over harder than minLoad allows; then the bottoms of its
    // pull-ups raised, so that the load stays below maxLoad
    const slope = maxGradient * STEP;
    const ys = Float64Array.from(target);
    for (let k = 1; k < n; k++) ys[k] = Math.max(ys[k], ys[k - 1] - slope);
    for (let k = n - 2; k >= 0; k--) ys[k] = Math.max(ys[k], ys[k + 1] - slope);
    const wanted = gaussian(ys, smoothing / STEP);
    const floor = new Float64Array(n);
    for (let k = 0; k < n; k++) floor[k] = Math.max(wanted[k], groundAt[k] + minClearance);
    const push = ((1 - minLoad) * G) / (top * top);
    const pull = ((maxLoad - 1) * G) / (top * top);
    // Each limit, met, can break the other where they meet: a few rounds settle them
    let bounded = floor;
    for (let round = 0; round < LIMIT_ROUNDS; round++) {
      bounded = pullUpEnvelope(pushOverLimit(bounded, push * STEP * STEP), pull * STEP * STEP);
    }
    const heights = gaussian(bounded, FINISH_SMOOTHING / STEP);
    for (let k = 0; k < n; k++) heights[k] = Math.max(heights[k], groundAt[k] + minClearance * 0.8);
    this.ys = heights;
    this.ground = groundAt;
    const [lowLoad, highLoad] = verticalLoads(heights, top);
    /** Largest sideways load and range of vertical load of the path at its top speed (g) */
    this.loads = { turn: maxCurvature(xs, zs) * ((top * top) / G), vertical: [lowLoad, highLoad] };

    // Distance flown against time, the speed along the climbs and descents:
    // the distances are measured on the map, a climb covers less of them
    const distances = [0];
    let s = 0;
    let t = 0;
    while (s < this.length) {
      s += sample(speed, t + TIME_STEP / 2, 'smooth') * TIME_STEP * this._mapShare(s);
      t += TIME_STEP;
      distances.push(s);
    }
    this._distances = Float64Array.from(distances);
    /** Time to fly the whole path (s) */
    this.duration = t;
  }

  /**
   * Share of the distance flown that the map shows at a distance along the
   * path: the cosine of its climb or descent there
   */
  _mapShare(s) {
    const ys = this.ys;
    const k = Math.max(1, Math.min(ys.length - 2, Math.round(s / STEP)));
    const slope = (ys[k + 1] - ys[k - 1]) / (2 * STEP);
    return 1 / Math.sqrt(1 + slope * slope);
  }

  /** Distance along the map flown at time t (m); past either end, at the speed and slope there */
  distanceAt(t) {
    const d = this._distances;
    if (t <= 0) return t * sample(this.speed, 0) * this._mapShare(0);
    const f = t / TIME_STEP;
    const i = Math.floor(f);
    if (i >= d.length - 1) {
      const end = d[d.length - 1];
      return end + (t - (d.length - 1) * TIME_STEP) * sample(this.speed, t) * this._mapShare(end);
    }
    return d[i] + (d[i + 1] - d[i]) * (f - i);
  }

  /** Speed at time t (m/s) */
  speedAt(t) {
    return sample(this.speed, Math.max(0, t));
  }

  /** World position at a distance along the path; past either end, straight on */
  positionAtDistance(s, target = new THREE.Vector3()) {
    const n = this.xs.length;
    const f = s / STEP;
    let i = Math.floor(f);
    let w = f - i;
    if (i < 0) {
      i = 0;
      w = f;
    } else if (i >= n - 1) {
      i = n - 2;
      w = f - i;
    }
    const at = (a) => a[i] + (a[i + 1] - a[i]) * w;
    return target.set(at(this.xs), at(this.ys), at(this.zs));
  }

  /** World position at time t */
  positionAt(t, target = new THREE.Vector3()) {
    return this.positionAtDistance(this.distanceAt(t), target);
  }

  /** Ground elevation below a distance along the path (m) */
  groundAtDistance(s) {
    const k = Math.max(0, Math.min(this.ground.length - 1, Math.round(s / STEP)));
    return this.ground[k];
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
    return this.timeAtDistance(bestK * STEP);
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

/**
 * Horizontal track through the points, resampled every STEP metres
 * @returns {{xs: Float64Array, zs: Float64Array, knots: number[]}} - knots: sample index of each point
 */
function track(points) {
  const p = points.map(({ x, z }) => new THREE.Vector2(x, z));
  const first = p[0].clone().multiplyScalar(2).sub(p[1]);
  const last = p[p.length - 1]
    .clone()
    .multiplyScalar(2)
    .sub(p[p.length - 2]);
  const ctrl = [first, ...p, last];
  // Dense polyline with its cumulative length
  const dense = [];
  const denseLength = [0];
  const knotLength = [0];
  const SUB = 400;
  for (let i = 1; i < ctrl.length - 2; i++) {
    for (let j = i === 1 ? 0 : 1; j <= SUB; j++) {
      const q = catmullRom(ctrl[i - 1], ctrl[i], ctrl[i + 1], ctrl[i + 2], j / SUB);
      if (dense.length) denseLength.push(denseLength[denseLength.length - 1] + q.distanceTo(dense[dense.length - 1]));
      dense.push(q);
    }
    knotLength.push(denseLength[denseLength.length - 1]);
  }
  const total = denseLength[denseLength.length - 1];
  const n = Math.max(2, Math.floor(total / STEP) + 1);
  const xs = new Float64Array(n);
  const zs = new Float64Array(n);
  let j = 0;
  for (let k = 0; k < n; k++) {
    const s = k * STEP;
    while (j < dense.length - 2 && denseLength[j + 1] < s) j++;
    const w = Math.min(1, (s - denseLength[j]) / Math.max(1e-9, denseLength[j + 1] - denseLength[j]));
    xs[k] = dense[j].x + (dense[j + 1].x - dense[j].x) * w;
    zs[k] = dense[j].y + (dense[j + 1].y - dense[j].y) * w;
  }
  const knots = knotLength.map((s) => Math.min(n - 1, Math.round(s / STEP)));
  return { xs, zs, knots };
}

/** Centripetal Catmull-Rom point between p1 and p2 */
function catmullRom(p0, p1, p2, p3, u) {
  const alpha = 0.5;
  const t0 = 0;
  const t1 = t0 + Math.max(1e-6, p0.distanceTo(p1) ** alpha);
  const t2 = t1 + Math.max(1e-6, p1.distanceTo(p2) ** alpha);
  const t3 = t2 + Math.max(1e-6, p2.distanceTo(p3) ** alpha);
  const t = t1 + (t2 - t1) * u;
  const lerp = (a, b, ta, tb) =>
    a
      .clone()
      .multiplyScalar((tb - t) / (tb - ta))
      .add(b.clone().multiplyScalar((t - ta) / (tb - ta)));
  const a1 = lerp(p0, p1, t0, t1);
  const a2 = lerp(p1, p2, t1, t2);
  const a3 = lerp(p2, p3, t2, t3);
  const b1 = lerp(a1, a2, t0, t2);
  const b2 = lerp(a2, a3, t1, t3);
  return lerp(b1, b2, t1, t2);
}

/**
 * Gaussian blur of a series, sigma in samples; past its ends the series goes
 * on along its slope there (point reflection), so that a climb or a heading
 * held to the end is not bent
 */
function gaussian(values, sigma) {
  if (sigma < 0.5) return Float64Array.from(values);
  const radius = Math.ceil(sigma * 3);
  const kernel = new Float64Array(2 * radius + 1);
  let sum = 0;
  for (let i = -radius; i <= radius; i++) {
    kernel[i + radius] = Math.exp(-(i * i) / (2 * sigma * sigma));
    sum += kernel[i + radius];
  }
  const n = values.length;
  const out = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    let acc = 0;
    for (let i = -radius; i <= radius; i++) {
      const j = k + i;
      let v;
      if (j < 0) v = 2 * values[0] - values[Math.min(n - 1, -j)];
      else if (j > n - 1) v = 2 * values[n - 1] - values[Math.max(0, 2 * (n - 1) - j)];
      else v = values[j];
      acc += v * kernel[i + radius];
    }
    out[k] = acc / sum;
  }
  return out;
}

/** Highest speed of a speed, constant or keyed (m/s) */
function topSpeed(speed) {
  if (typeof speed === 'number') return speed;
  return Math.max(...speed.map(([, v]) => v));
}

/** Largest curvature of a track (1/m), measured over CURVATURE_SPAN samples either side */
function maxCurvature(xs, zs) {
  const h = CURVATURE_SPAN;
  let worst = 0;
  for (let k = h; k < xs.length - h; k++) {
    // Turn of the heading between the chord before and the chord after, over their length
    const ax = xs[k] - xs[k - h];
    const az = zs[k] - zs[k - h];
    const bx = xs[k + h] - xs[k];
    const bz = zs[k + h] - zs[k];
    const turn = Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz));
    worst = Math.max(worst, turn / (h * STEP));
  }
  return worst;
}

/** Lowest and highest vertical load factor of an altitude profile flown at a speed (g) */
function verticalLoads(ys, speed) {
  const h = CURVATURE_SPAN;
  const span = h * STEP;
  let lo = Infinity;
  let hi = -Infinity;
  for (let k = h; k < ys.length - h; k++) {
    const curvature = (ys[k + h] - 2 * ys[k] + ys[k - h]) / (span * span);
    const load = 1 + (curvature * speed * speed) / G;
    lo = Math.min(lo, load);
    hi = Math.max(hi, load);
  }
  return lo === Infinity ? [1, 1] : [lo, hi];
}

/**
 * Lowest profile above a series that never curves upward more than
 * `curvature` (per sample squared): with that curvature taken out, the
 * series' least concave majorant (its upper hull), the curvature put back.
 * Raises the bottoms of the pull-ups that are too tight and nothing else.
 */
function pullUpEnvelope(values, curvature) {
  const n = values.length;
  const bend = (k) => 0.5 * curvature * k * k;
  // Upper hull of the points (k, values[k] - bend(k)), monotone chain
  const hull = [];
  for (let k = 0; k < n; k++) {
    const y = values[k] - bend(k);
    while (hull.length >= 2) {
      const [x1, y1] = hull[hull.length - 2];
      const [x2, y2] = hull[hull.length - 1];
      // Drop the last point when it lies on or below the chord to the new one
      if ((y2 - y1) * (k - x1) <= (y - y1) * (x2 - x1)) hull.pop();
      else break;
    }
    hull.push([k, y]);
  }
  const out = new Float64Array(n);
  let h = 0;
  for (let k = 0; k < n; k++) {
    while (h < hull.length - 2 && hull[h + 1][0] < k) h++;
    const [x1, y1] = hull[h];
    const [x2, y2] = hull[Math.min(h + 1, hull.length - 1)];
    const y = x2 === x1 ? y1 : y1 + ((y2 - y1) * (k - x1)) / (x2 - x1);
    out[k] = y + bend(k);
  }
  return out;
}

/**
 * Raises a series where it curves downward more than `curvature` (per sample
 * squared), as little as that takes: sweeps both ways lift each sample to the
 * arc of that curvature drawn on from the two before it. Over a crest the
 * series becomes the arc a pilot holding the push limit would fly; elsewhere
 * it is left as it is.
 */
function pushOverLimit(values, curvature) {
  const n = values.length;
  const out = Float64Array.from(values);
  for (let sweep = 0; sweep < PUSH_SWEEPS; sweep++) {
    for (let k = 2; k < n; k++) out[k] = Math.max(out[k], 2 * out[k - 1] - out[k - 2] - curvature);
    for (let k = n - 3; k >= 0; k--) out[k] = Math.max(out[k], 2 * out[k + 1] - out[k + 2] - curvature);
  }
  return out;
}
