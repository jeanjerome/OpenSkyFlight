// Panel lines of the Rafale traced off drawings into polylines in model
// metres, written to the panel map the livery bake draws its seams and rivets
// from (scripts/rafale-livery.js).
//
//   node scripts/livery/trace-panels.js --top <top-view.png> --three-view <three-view.png>
//
// The top view: a Rafale M seen from above, nose up, 800 × 1214 px on a
// transparent background, joints drawn in dark grey over the camouflage. Its
// starboard half, which fits our model closest, is traced and mirrored to port,
// the joints being the same on both sides. The side view: from the Dassault
// Rafale C three-view by Dr Dan Saranga, 1640 × 2323 px (the-blueprints.com),
// side view below the plan view, nose to the left. That plan view shows the
// underside (gear doors, pylons): it gives the bottom view, one half traced
// and mirrored like the top view. Each view was registered
// against our model's silhouette (scale and offsets fitted for the best overlap
// of the filled outlines), which gives the frames below. Only the lines inside
// each view's outline are kept: the outline itself is where the surface turns
// away from the view, not a joint.
import { readFileSync, writeFileSync } from 'node:fs';
import { argv } from 'node:process';
import { decodePng } from './images.js';
import { simplifyLine, skeleton, traceStrokes } from './bake.js';
import { VIEWS as KEEP } from './panel-map.js';

const OUT = 'assets/models/rafale/ada/source/panels.json';

/**
 * Views: the drawing they come from and the rows they take; the model point
 * ([z, across]) of a drawing pixel (u, v); what is ink; whether the outline is
 * the drawing's transparency (else closed ink, see CLOSE); whether the
 * starboard half is mirrored to port; the size of the trace (px)
 */
const VIEWS = {
  plan: {
    drawing: 'top',
    toModel: (u, v) => [(619.89 - v) / 75.749, (400.02 - u) / 75.749],
    // Dark grey, not the colours of the markings, on the aircraft
    ink: ([r, g, b, a]) => a > 128 && Math.max(r, g, b) - Math.min(r, g, b) < 38 && 0.3 * r + 0.6 * g + 0.1 * b < 90,
    transparent: true,
    mirror: true,
    trace: { minLength: 5, smooth: 2, simplify: 0.6, link: { gap: 6, angle: 15, minLength: 5 }, bridge: 3 },
    blob: 1,
    margin: 3,
  },
  side: {
    drawing: 'threeView',
    rows: [1180, 1900],
    toModel: (u, v) => [(848.3 - u) / 106.88, (v - 572.02) / (-106.88 * 1.0375)],
    ink: ([r]) => r < 240,
    trace: { minLength: 6, smooth: 3, simplify: 0.9, link: { gap: 8, angle: 15, minLength: 6 }, bridge: 4 },
    blob: 2,
    margin: 4,
  },
  bottom: {
    drawing: 'threeView',
    rows: [0, 1130],
    toModel: (u, v) => [(823.92 - u) / 102.164, (v - 559.52) / 102.164],
    ink: ([r]) => r < 240,
    mirror: true,
    trace: { minLength: 6, smooth: 3, simplify: 0.9, link: { gap: 8, angle: 15, minLength: 6 }, bridge: 4 },
    blob: 2,
    margin: 4,
  },
};
/** Outline closed over gaps of `CLOSE` px of ink; lines kept a view's `margin` px inside it; blobs (wider than 2 `blob` + 1 px) left out */
const CLOSE = 3;
/**
 * Joints run straight between their corners: each line cut down to straight
 * runs within `straight` m of the trace (the drawing's pen wobble and joined
 * dashes left out); lines under `minLength` m, and open lines under
 * `curvy.below` m turning through more than `curvy.turn` degrees (lettering,
 * symbols, hooks of the drawing, not joints) dropped, and those under
 * `hook.below` m turning through more than `hook.turn` degrees. Closed outlines (access
 * hatches) keep their round corners, within `round` m, then rounded off
 * (see rounded); the drawing's symbols (crosses, arrows) are shorter than
 * `minLength`
 */
const CLEAN = {
  straight: 0.02,
  round: 0.004,
  minLength: 0.14,
  curvy: { turn: 100, below: 0.5 },
  hook: { turn: 75, below: 0.3 },
};
/**
 * The directions the joints of a view mostly run in (frames, stringers, the
 * wing's sweep): peaks of its segments' directions weighted by length, at
 * least `share` of the total; segments within `tolerance` degrees of one are
 * turned to it, the corners between them rebuilt where they meet
 */
const RECTIFY = { tolerance: 5, share: 0.015 };

const files = {};
for (let k = 2; k < argv.length; k += 2) files[{ '--top': 'top', '--three-view': 'threeView' }[argv[k]]] = argv[k + 1];
const map = {};
for (const [name, view] of Object.entries(VIEWS)) {
  const drawing = decodePng(readFileSync(files[view.drawing]));
  const [y0, y1] = view.rows ?? [0, drawing.height];
  const w = drawing.width;
  const h = y1 - y0;
  const ink = new Uint8Array(w * h);
  const outside = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const px = drawing.data.subarray((i + y0 * w) * 4, (i + y0 * w) * 4 + 4);
    ink[i] = view.ink(px) ? 1 : 0;
    if (view.transparent) outside[i] = px[3] <= 128 ? 1 : 0;
  }
  if (!view.transparent) {
    // Outside: reached from the edges without crossing ink thickened by CLOSE
    const wall = grow(ink, w, h, CLOSE);
    const stack = [];
    for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
    for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
    while (stack.length) {
      const i = stack.pop();
      if (outside[i] || wall[i]) continue;
      outside[i] = 1;
      const x = i % w;
      if (x > 0) stack.push(i - 1);
      if (x < w - 1) stack.push(i + 1);
      if (i >= w) stack.push(i - w);
      if (i < w * (h - 1)) stack.push(i + w);
    }
  }
  const nearOutside = grow(outside, w, h, (view.transparent ? 0 : CLOSE) + view.margin);
  // Blobs (glazing, wheels, hatching, filled symbols): what survives an opening of the ink
  const blobs = grow(shrink(ink, w, h, view.blob), w, h, view.blob + 1);
  const lines = new Uint8Array(w * h);
  for (let i = 0; i < lines.length; i++) lines[i] = ink[i] && !blobs[i] && !nearOutside[i] ? 1 : 0;
  const strokes = traceStrokes(skeleton(lines, w, h), w, h, { longLength: 0, straightness: 0, ...view.trace });
  // Each line cut where it leaves what the view keeps (and, mirrored, the port half)
  const keep = (p) => KEEP[name].keep(p) && !(view.mirror && p[1] > 0.005);
  let traced = [];
  for (const { x, y } of strokes) {
    let piece = [];
    for (let k = 0; k <= x.length; k++) {
      const p = k < x.length ? view.toModel(x[k], y[k]) : null;
      if (p && keep(p)) piece.push(p);
      else {
        if (piece.length > 1) traced.push(piece);
        piece = [];
      }
    }
  }
  traced = traced.map((line) => simplifyLine(line, closed(line) ? CLEAN.round : CLEAN.straight)).filter(isJoint);
  const directions = mainDirections(traced.filter((line) => !closed(line)));
  traced = traced.map((line) => (closed(line) ? rounded(line) : rectify(line, directions)));
  if (view.mirror)
    traced = traced.concat(
      traced.filter((line) => line.some(([, a]) => a < -0.01)).map((line) => line.map(([z, a]) => [z, -a])),
    );
  map[name] = traced.map((line) => line.map((p) => p.map((m) => Math.round(m * 1000) / 1000)));
  console.log(
    `${name}: ${map[name].length} lines, mostly at ${directions.map((d) => ((d * 180) / Math.PI).toFixed(0)).join('°, ')}°`,
  );
}
writeFileSync(
  OUT,
  `${JSON.stringify({
    source:
      'top: Rafale M top view (starboard half, mirrored); side and bottom (one half, mirrored): Dassault Rafale C three-view, Dr Dan Saranga (the-blueprints.com); traced by scripts/livery/trace-panels.js',
    frames: {
      plan: '[z, x] of the upper surfaces, seen from above',
      side: '[z, y] of the sides, seen from the left',
      bottom: '[z, x] of the underside',
    },
    ...map,
  })}\n`,
);

/** Peaks of the segments' directions (radians, 0 to π), weighted by length (see RECTIFY) */
function mainDirections(lines) {
  const bins = new Float64Array(180);
  let total = 0;
  for (const line of lines)
    for (let k = 1; k < line.length; k++) {
      const dz = line[k][0] - line[k - 1][0];
      const dq = line[k][1] - line[k - 1][1];
      const length = Math.hypot(dz, dq);
      const angle = ((Math.atan2(dq, dz) * 180) / Math.PI + 360) % 180;
      bins[Math.round(angle) % 180] += length;
      total += length;
    }
  // Smoothed over ±2°, a peak the largest within ±6°
  const smooth = bins.map((_, i) => [-2, -1, 0, 1, 2].reduce((sum, d) => sum + bins[(i + d + 180) % 180], 0));
  const peaks = [];
  for (let i = 0; i < 180; i++) {
    let top = true;
    for (let d = -6; d <= 6 && top; d++) if (d && smooth[(i + d + 180) % 180] > smooth[i]) top = false;
    if (top && smooth[i] >= RECTIFY.share * total) {
      // Refined: the length-weighted mean of the directions about the peak
      let sum = 0;
      let weight = 0;
      for (let d = -3; d <= 3; d++) {
        sum += (i + d) * bins[(i + d + 180) % 180];
        weight += bins[(i + d + 180) % 180];
      }
      const peak = ((sum / weight) * Math.PI) / 180;
      if (!peaks.some((p) => Math.abs(p - peak) < 0.05)) peaks.push(peak);
    }
  }
  return peaks;
}

/**
 * A line with its segments near a main direction turned to it about their
 * middles, consecutive segments of one direction merged, and the corners put
 * where the turned segments meet
 */
function rectify(line, directions) {
  const tolerance = (RECTIFY.tolerance * Math.PI) / 180;
  // Each segment as a line: a point and a direction
  const runs = [];
  for (let k = 1; k < line.length; k++) {
    const [a, b] = [line[k - 1], line[k]];
    let angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (const d of directions)
      for (const turn of [d, d - Math.PI, d + Math.PI, d - 2 * Math.PI])
        if (Math.abs(angle - turn) < tolerance) angle = turn;
    const run = { mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dir: [Math.cos(angle), Math.sin(angle)], length };
    const last = runs.at(-1);
    if (last && Math.abs(last.dir[0] * run.dir[1] - last.dir[1] * run.dir[0]) < Math.sin(tolerance)) {
      // Same direction as the previous run: one run through both, weighted by length
      const w = last.length + length;
      last.mid = [
        (last.mid[0] * last.length + run.mid[0] * length) / w,
        (last.mid[1] * last.length + run.mid[1] * length) / w,
      ];
      last.length = w;
      continue;
    }
    runs.push(run);
  }
  const onRun = (run, p) => {
    const t = (p[0] - run.mid[0]) * run.dir[0] + (p[1] - run.mid[1]) * run.dir[1];
    return [run.mid[0] + run.dir[0] * t, run.mid[1] + run.dir[1] * t];
  };
  const out = [onRun(runs[0], line[0])];
  for (let k = 1; k < runs.length; k++) {
    const [r, q] = [runs[k - 1], runs[k]];
    const cross = r.dir[0] * q.dir[1] - r.dir[1] * q.dir[0];
    const t = ((q.mid[0] - r.mid[0]) * q.dir[1] - (q.mid[1] - r.mid[1]) * q.dir[0]) / cross;
    out.push([r.mid[0] + r.dir[0] * t, r.mid[1] + r.dir[1] * t]);
  }
  out.push(onRun(runs.at(-1), line.at(-1)));
  return out;
}

/** A closed outline with its corners cut twice (Chaikin), as hatches are rounded */
function rounded(line) {
  let pts = line.slice(0, -1);
  for (let pass = 0; pass < 2; pass++)
    pts = pts.flatMap((p, k) => {
      const q = pts[(k + 1) % pts.length];
      return [
        [p[0] * 0.75 + q[0] * 0.25, p[1] * 0.75 + q[1] * 0.25],
        [p[0] * 0.25 + q[0] * 0.75, p[1] * 0.25 + q[1] * 0.75],
      ];
    });
  return [...pts, pts[0]];
}

/** Whether a line closes on itself (an access hatch) */
function closed(line) {
  return Math.hypot(line.at(-1)[0] - line[0][0], line.at(-1)[1] - line[0][1]) < 0.03;
}

/** Whether a cleaned line reads as a joint (see CLEAN) */
function isJoint(line) {
  let length = 0;
  let turn = 0;
  for (let k = 1; k < line.length; k++) {
    const [a, b] = [line[k - 1], line[k]];
    length += Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (k < line.length - 1) {
      const c = line[k + 1];
      const t = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
      turn += Math.abs(Math.atan2(Math.sin(t), Math.cos(t)));
    }
  }
  if (length < CLEAN.minLength) return false;
  const degrees = (turn * 180) / Math.PI;
  if (closed(line)) return true;
  if (length < CLEAN.hook.below && degrees > CLEAN.hook.turn) return false;
  return length >= CLEAN.curvy.below || degrees <= CLEAN.curvy.turn;
}

/** Mask grown by r px (square) */
function grow(mask, w, h, r) {
  return square(mask, w, h, r, 1);
}

/** Mask shrunk by r px (square) */
function shrink(mask, w, h, r) {
  return square(mask, w, h, r, 0);
}

function square(mask, w, h, r, hit) {
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = 1 - hit;
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r) && m !== hit; k++)
        if (mask[y * w + k] === hit) m = hit;
      tmp[y * w + x] = m;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = 1 - hit;
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r) && m !== hit; k++)
        if (tmp[k * w + x] === hit) m = hit;
      out[y * w + x] = m;
    }
  return out;
}
