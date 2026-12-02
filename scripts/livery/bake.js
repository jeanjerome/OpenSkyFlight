// Tools of the livery bake: triangles rasterised into a texture, padding
// grown around the charts, 3D noise, panels found between the panel lines,
// rivets told from lines, height turned into normals.

/**
 * Calls `texel(x, y, w0, w1, w2)` for every texel whose centre lies in the
 * triangle (a, b, c, in texels), with its barycentric weights
 */
export function rasterTriangle(a, b, c, width, height, texel) {
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
  const x1 = Math.min(width - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
  const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
  const y1 = Math.min(height - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
  if (Math.abs(area) < 1e-12) return;
  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      const w0 = ((b[0] - px) * (c[1] - py) - (c[0] - px) * (b[1] - py)) / area;
      const w1 = ((c[0] - px) * (a[1] - py) - (a[0] - px) * (c[1] - py)) / area;
      const w2 = 1 - w0 - w1;
      if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
      texel(x, y, w0, w1, w2);
    }
  }
}

/**
 * Grows the written texels (`mask` 1) over their unwritten neighbours,
 * `steps` texels deep, each new texel the mean of its written neighbours:
 * filtering and mipmaps then read the charts' own colour across their edges.
 * `channels` arrays of `stride` values per texel are grown together.
 */
export function dilate(mask, width, height, steps, channels) {
  let front = mask;
  for (let s = 0; s < steps; s++) {
    const next = Uint8Array.from(front);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (front[i]) continue;
        let n = 0;
        const sums = channels.map(({ stride }) => new Float64Array(stride));
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            const j = ny * width + nx;
            if (!front[j]) continue;
            n++;
            channels.forEach(({ data, stride }, k) => {
              for (let c = 0; c < stride; c++) sums[k][c] += data[j * stride + c];
            });
          }
        if (!n) continue;
        next[i] = 1;
        channels.forEach(({ data, stride }, k) => {
          for (let c = 0; c < stride; c++) data[i * stride + c] = sums[k][c] / n;
        });
      }
    front = next;
  }
  return front;
}

/** Gradient noise in 3D (improved Perlin), about −1 to 1, seeded */
export function noise3(seed = 1) {
  const perm = new Uint8Array(512);
  const p = Array.from({ length: 256 }, (_, i) => i);
  let s = seed;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const grad = (h, x, y, z) => {
    const u = h < 8 ? x : y;
    const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
    return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
  };
  const lerp = (t, a, b) => a + t * (b - a);
  return (x, y, z) => {
    const X = Math.floor(x) & 255;
    const Y = Math.floor(y) & 255;
    const Z = Math.floor(z) & 255;
    x -= Math.floor(x);
    y -= Math.floor(y);
    z -= Math.floor(z);
    const u = fade(x);
    const v = fade(y);
    const w = fade(z);
    const A = perm[X] + Y;
    const AA = perm[A] + Z;
    const AB = perm[A + 1] + Z;
    const B = perm[X + 1] + Y;
    const BA = perm[B] + Z;
    const BB = perm[B + 1] + Z;
    return lerp(
      w,
      lerp(
        v,
        lerp(u, grad(perm[AA] & 15, x, y, z), grad(perm[BA] & 15, x - 1, y, z)),
        lerp(u, grad(perm[AB] & 15, x, y - 1, z), grad(perm[BB] & 15, x - 1, y - 1, z)),
      ),
      lerp(
        v,
        lerp(u, grad(perm[AA + 1] & 15, x, y, z - 1), grad(perm[BA + 1] & 15, x - 1, y, z - 1)),
        lerp(u, grad(perm[AB + 1] & 15, x, y - 1, z - 1), grad(perm[BB + 1] & 15, x - 1, y - 1, z - 1)),
      ),
    );
  };
}

/**
 * Panels: the areas enclosed by the panel lines (`detail` at least
 * `threshold`), labelled 1, 2… (0 on the lines and on `holes`); areas
 * smaller than `minArea` texels are left at 0
 */
export function panels(detail, width, height, { threshold, minArea, holes }) {
  const labels = new Int32Array(width * height);
  const stack = new Int32Array(width * height);
  let next = 1;
  for (let start = 0; start < labels.length; start++) {
    if (labels[start] || detail[start] >= threshold || holes?.[start]) continue;
    const label = next++;
    let top = 0;
    stack[top++] = start;
    labels[start] = label;
    const members = [];
    while (top) {
      const i = stack[--top];
      members.push(i);
      const x = i % width;
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j < 0 || j >= labels.length || labels[j] || detail[j] >= threshold || holes?.[j]) continue;
        labels[j] = label;
        stack[top++] = j;
      }
    }
    if (members.length < minArea) for (const i of members) labels[i] = -1;
  }
  for (let i = 0; i < labels.length; i++) if (labels[i] < 0) labels[i] = 0;
  return labels;
}

/**
 * Tangent-space normal map (glTF convention) from a height map in metres,
 * `texel` metres apart, written into an RGBA byte image
 */
export function normalsFromHeight(height, width, h, texel, mask) {
  const data = new Uint8ClampedArray(width * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const at = (dx, dy) => {
        const nx = Math.min(width - 1, Math.max(0, x + dx));
        const ny = Math.min(h - 1, Math.max(0, y + dy));
        const j = ny * width + nx;
        return mask && !mask[j] ? height[i] : height[j];
      };
      const du = (at(1, 0) - at(-1, 0)) / (2 * texel);
      const dv = (at(0, 1) - at(0, -1)) / (2 * texel);
      const len = Math.hypot(du, dv, 1);
      data[i * 4] = (0.5 - du / len / 2) * 255;
      data[i * 4 + 1] = (0.5 + dv / len / 2) * 255;
      data[i * 4 + 2] = (0.5 + 0.5 / len) * 255;
      data[i * 4 + 3] = 255;
    }
  return data;
}

/** Zhang–Suen thinning: `mask` (1 on, 0 off) worn down to one-texel lines, in place */
export function skeleton(mask, width, height) {
  const off = [];
  for (let changed = true; changed; ) {
    changed = false;
    for (const pass of [0, 1]) {
      off.length = 0;
      for (let y = 1; y < height - 1; y++)
        for (let x = 1; x < width - 1; x++) {
          const i = y * width + x;
          if (!mask[i]) continue;
          // Neighbours clockwise from north
          const p = [
            mask[i - width],
            mask[i - width + 1],
            mask[i + 1],
            mask[i + width + 1],
            mask[i + width],
            mask[i + width - 1],
            mask[i - 1],
            mask[i - width - 1],
          ];
          const count = p.reduce((a, b) => a + b, 0);
          if (count < 2 || count > 6) continue;
          let turns = 0;
          for (let k = 0; k < 8; k++) if (!p[k] && p[(k + 1) % 8]) turns++;
          if (turns !== 1) continue;
          if (pass === 0 ? p[0] * p[2] * p[4] || p[2] * p[4] * p[6] : p[0] * p[2] * p[6] || p[0] * p[4] * p[6])
            continue;
          off.push(i);
        }
      for (const i of off) mask[i] = 0;
      if (off.length) changed = true;
    }
  }
  return mask;
}

const NEIGHBOURS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
  [1, -1],
];

/**
 * Strokes along a one-texel skeleton, as smoothed polylines (texel centres):
 * chains walked from their ends (then around loops), each kept if at least
 * `minLength` texels long and, under `longLength`, nearly straight (chord over
 * length above `straightness`), as grime squiggles are not; each end then
 * carried on along its direction for up to `bridge` texels where that meets
 * another stroke, closing the gaps the sheets leave in their lines. The
 * smoothed chains are cut down to the fewest points within `simplify` texels
 * of them (Douglas–Peucker), so that seams run straight between their bends;
 * pieces of one line are joined (see linkStrokes) and what is still shorter
 * than `link.minLength` dropped.
 * @returns {{x: Float32Array, y: Float32Array, arc: Float32Array}[]}
 */
export function traceStrokes(
  skel,
  width,
  height,
  { minLength, longLength, straightness, smooth, simplify, link, bridge },
) {
  const on = (x, y) => x >= 0 && y >= 0 && x < width && y < height && skel[y * width + x] === 1;
  const degree = (x, y) => NEIGHBOURS.reduce((n, [dx, dy]) => n + (on(x + dx, y + dy) ? 1 : 0), 0);
  const seen = new Uint8Array(skel.length);
  const chains = [];
  const walk = (sx, sy) => {
    const chain = [[sx, sy]];
    seen[sy * width + sx] = 1;
    let [x, y] = [sx, sy];
    let dir = null;
    for (;;) {
      let best = null;
      let bestScore = -Infinity;
      for (const [dx, dy] of NEIGHBOURS) {
        const nx = x + dx;
        const ny = y + dy;
        if (!on(nx, ny) || seen[ny * width + nx]) continue;
        const score = dir ? (dx * dir[0] + dy * dir[1]) / Math.hypot(dx, dy) : -Math.hypot(dx, dy);
        if (score > bestScore) {
          bestScore = score;
          best = [nx, ny, dx, dy];
        }
      }
      if (!best) break;
      [x, y] = best;
      dir = [best[2], best[3]];
      seen[y * width + x] = 1;
      chain.push([x, y]);
    }
    // Touch the junction it stopped at
    for (const [dx, dy] of NEIGHBOURS)
      if (
        on(x + dx, y + dy) &&
        chain.length > 2 &&
        !chain.slice(-3).some(([cx, cy]) => cx === x + dx && cy === y + dy)
      ) {
        chain.push([x + dx, y + dy]);
        break;
      }
    chains.push(chain);
  };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) if (on(x, y) && !seen[y * width + x] && degree(x, y) === 1) walk(x, y);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (on(x, y) && !seen[y * width + x]) walk(x, y);

  const strokes = [];
  for (const chain of chains) {
    let length = 0;
    for (let k = 1; k < chain.length; k++)
      length += Math.hypot(chain[k][0] - chain[k - 1][0], chain[k][1] - chain[k - 1][1]);
    if (length < minLength) continue;
    const chord = Math.hypot(chain.at(-1)[0] - chain[0][0], chain.at(-1)[1] - chain[0][1]);
    if (length < longLength && chord / length < straightness) continue;
    // Moving average over the chain, its ends held
    const pts = chain.map(([x, y], k) => {
      if (k === 0 || k === chain.length - 1) return [x + 0.5, y + 0.5];
      const r = Math.min(smooth, k, chain.length - 1 - k);
      let sx = 0;
      let sy = 0;
      for (let j = k - r; j <= k + r; j++) {
        sx += chain[j][0];
        sy += chain[j][1];
      }
      return [sx / (2 * r + 1) + 0.5, sy / (2 * r + 1) + 0.5];
    });
    strokes.push(simplifyLine(pts, simplify));
  }
  linkStrokes(strokes, link);
  for (let k = strokes.length - 1; k >= 0; k--) if (polylineLength(strokes[k]) < link.minLength) strokes.splice(k, 1);
  // Which stroke owns each texel, to find the others from a stroke's ends
  const owner = new Int32Array(skel.length).fill(-1);
  strokes.forEach((pts, s) => {
    for (const [x, y] of pts) owner[Math.floor(y) * width + Math.floor(x)] = s;
  });
  for (const [s, pts] of strokes.entries()) {
    if (pts.length < 4) continue;
    for (const end of [0, 1]) {
      const tip = end ? pts.at(-1) : pts[0];
      const back = end ? pts.at(-4) : pts[3];
      const len = Math.hypot(tip[0] - back[0], tip[1] - back[1]);
      if (!len) continue;
      const d = [(tip[0] - back[0]) / len, (tip[1] - back[1]) / len];
      for (let t = 1; t <= bridge; t += 0.5) {
        const x = Math.floor(tip[0] + d[0] * t);
        const y = Math.floor(tip[1] + d[1] * t);
        if (x < 0 || y < 0 || x >= width || y >= height) break;
        const o = owner[y * width + x];
        if (o >= 0 && o !== s) {
          const meet = [tip[0] + d[0] * t, tip[1] + d[1] * t];
          if (end) pts.push(meet);
          else pts.unshift(meet);
          break;
        }
      }
    }
  }
  return strokes.map((pts) => {
    const x = Float32Array.from(pts, (p) => p[0]);
    const y = Float32Array.from(pts, (p) => p[1]);
    const arc = new Float32Array(pts.length);
    for (let k = 1; k < pts.length; k++) arc[k] = arc[k - 1] + Math.hypot(x[k] - x[k - 1], y[k] - y[k - 1]);
    return { x, y, arc };
  });
}

/**
 * For each texel within `reach` of a stroke, the stroke segment nearest its
 * centre, to measure in `nearStroke` the exact distance from any point
 * @returns {{width: number, height: number, nearest: Int32Array, segments: Float32Array}}
 *   segments: x0, y0, x1, y1, the length along the stroke at both ends, and
 *   whether they start (1) or end (2) their stroke
 */
export function strokeField(strokes, width, height, reach) {
  const count = strokes.reduce((n, s) => n + s.x.length - 1, 0);
  const segments = new Float32Array(count * SEGMENT);
  const nearest = new Int32Array(width * height).fill(-1);
  const best = new Float32Array(width * height).fill(Infinity);
  let k = 0;
  for (const { x, y, arc } of strokes)
    for (let j = 0; j < x.length - 1; j++, k++) {
      segments.set(
        [x[j], y[j], x[j + 1], y[j + 1], arc[j], arc[j + 1], (j === 0 ? 1 : 0) + (j === x.length - 2 ? 2 : 0)],
        k * SEGMENT,
      );
      const x0 = Math.max(0, Math.floor(Math.min(x[j], x[j + 1]) - reach));
      const x1 = Math.min(width - 1, Math.ceil(Math.max(x[j], x[j + 1]) + reach));
      const y0 = Math.max(0, Math.floor(Math.min(y[j], y[j + 1]) - reach));
      const y1 = Math.min(height - 1, Math.ceil(Math.max(y[j], y[j + 1]) + reach));
      for (let ty = y0; ty <= y1; ty++)
        for (let tx = x0; tx <= x1; tx++) {
          const d = segmentDistance(segments, k, tx + 0.5, ty + 0.5).d;
          const i = ty * width + tx;
          if (d < reach && d < best[i]) {
            best[i] = d;
            nearest[i] = k;
          }
        }
    }
  return { width, height, nearest, segments };
}

/**
 * Distance (texels) from a point to the nearest stroke (Infinity beyond the
 * field's reach), the length along that stroke at the closest point, and
 * whether that point is one of the stroke's ends; `side` tells on which side
 * of the stroke (along its direction) the point lies, 1 or −1
 */
export function nearStroke(field, x, y, out = { d: Infinity, s: 0, end: false, side: 0 }) {
  out.d = Infinity;
  const fx = Math.floor(x);
  const fy = Math.floor(y);
  // The segments of the four texels about the point, as the nearest changes between texel centres
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const tx = fx + dx;
      const ty = fy + dy;
      if (tx < 0 || ty < 0 || tx >= field.width || ty >= field.height) continue;
      const k = field.nearest[ty * field.width + tx];
      if (k < 0) continue;
      const r = segmentDistance(field.segments, k, x, y);
      if (r.d < out.d) {
        out.d = r.d;
        out.s = r.s;
        out.end = r.end;
        out.side = r.side;
      }
    }
  return out;
}

function polylineLength(pts) {
  let length = 0;
  for (let k = 1; k < pts.length; k++) length += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
  return length;
}

/**
 * Pieces of one line joined end to end, in place: two ends facing each other
 * across at most `gap` texels, both running within `angle` degrees of the line
 * between them, the closest pairs first
 */
function linkStrokes(strokes, { gap, angle }) {
  const cos = Math.cos((angle * Math.PI) / 180);
  // An end: its tip and the direction it runs out in, from its last segment at least 3 texels long
  const endOf = (pts, last) => {
    const tip = last ? pts.at(-1) : pts[0];
    for (let k = 1; k < pts.length; k++) {
      const from = last ? pts.at(-1 - k) : pts[k];
      const len = Math.hypot(tip[0] - from[0], tip[1] - from[1]);
      if (len >= 3 || k === pts.length - 1) return { tip, d: [(tip[0] - from[0]) / len, (tip[1] - from[1]) / len] };
    }
    return null;
  };
  for (;;) {
    const ends = [];
    strokes.forEach((pts, s) => {
      if (pts.length < 2) return;
      for (const last of [false, true]) {
        const e = endOf(pts, last);
        if (e) ends.push({ s, last, ...e });
      }
    });
    const pairs = [];
    for (let a = 0; a < ends.length; a++)
      for (let b = a + 1; b < ends.length; b++) {
        const A = ends[a];
        const B = ends[b];
        if (A.s === B.s) continue;
        const gx = B.tip[0] - A.tip[0];
        const gy = B.tip[1] - A.tip[1];
        const g = Math.hypot(gx, gy);
        if (g > gap) continue;
        if (g < 0.5) {
          pairs.push({ a, b, g });
          continue;
        }
        if ((A.d[0] * gx + A.d[1] * gy) / g < cos || -(B.d[0] * gx + B.d[1] * gy) / g < cos) continue;
        pairs.push({ a, b, g });
      }
    if (!pairs.length) return;
    pairs.sort((p, q) => p.g - q.g);
    const used = new Set();
    const merged = new Set();
    for (const { a, b } of pairs) {
      const A = ends[a];
      const B = ends[b];
      if (used.has(A.s) || used.has(B.s)) continue;
      used.add(A.s);
      used.add(B.s);
      const first = A.last ? strokes[A.s] : strokes[A.s].slice().reverse();
      const second = B.last ? strokes[B.s].slice().reverse() : strokes[B.s];
      strokes[A.s] = first.concat(second);
      merged.add(B.s);
    }
    for (const s of [...merged].sort((p, q) => q - p)) strokes.splice(s, 1);
  }
}

/** Douglas–Peucker: the points of a polyline that keep it within `epsilon` of the original */
export function simplifyLine(pts, epsilon) {
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a];
    const dx = pts[b][0] - ax;
    const dy = pts[b][1] - ay;
    const len = Math.hypot(dx, dy);
    let far = -1;
    let farD = epsilon;
    for (let k = a + 1; k < b; k++) {
      // From the chord, or from its one point when it closes on itself (a loop)
      const d =
        len > 1e-9
          ? Math.abs((pts[k][0] - ax) * dy - (pts[k][1] - ay) * dx) / len
          : Math.hypot(pts[k][0] - ax, pts[k][1] - ay);
      if (d > farD) {
        farD = d;
        far = k;
      }
    }
    if (far < 0) continue;
    keep[far] = 1;
    stack.push([a, far], [far, b]);
  }
  return pts.filter((_, k) => keep[k]);
}

const SEGMENT = 7;
const measured = { d: 0, s: 0, end: false, side: 0 };
function segmentDistance(seg, k, px, py) {
  const o = k * SEGMENT;
  const ax = seg[o];
  const ay = seg[o + 1];
  const bx = seg[o + 2] - ax;
  const by = seg[o + 3] - ay;
  const len2 = bx * bx + by * by;
  const t = len2 ? Math.min(1, Math.max(0, ((px - ax) * bx + (py - ay) * by) / len2)) : 0;
  measured.d = Math.hypot(px - ax - bx * t, py - ay - by * t);
  measured.s = seg[o + 4] + (seg[o + 5] - seg[o + 4]) * t;
  measured.side = Math.sign(bx * (py - ay) - by * (px - ax));
  measured.end = (t === 0 && (seg[o + 6] & 1) !== 0) || (t === 1 && (seg[o + 6] & 2) !== 0);
  return measured;
}
