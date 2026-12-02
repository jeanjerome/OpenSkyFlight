// The panel map of the Rafale (assets/models/rafale/ada/source/panels.json):
// panel lines as polylines in model metres, in three views, the top view for
// the upper surfaces, the side view for the sides and the bottom view for the
// underside, and where each view holds. Traced by trace-panels.js, drawn by the livery bake.
import { nearStroke, panels, strokeField } from './bake.js';

/** Grid the views are measured on (texels a metre) */
const GRID = 100;

/**
 * Views: how a model point reads in the view ([z, across]), the extent of
 * `across` (m), and the points of the view its lines hold for
 */
export const VIEWS = {
  plan: {
    point: (p) => [p[2], p[0]],
    across: [-5.9, 5.9],
    // Not the canopy: its frames and the glass of our two-seater
    keep: ([z, x]) => !(Math.abs(x) < 0.5 && z > 1.0 && z < 5.35),
  },
  side: {
    point: (p) => [p[2], p[1]],
    across: [0, 5.8],
    // The sides above the wing and ahead of it; below, the wing seen edge on, the
    // stores and the gear hide the nacelles, and not the canard seen edge on
    keep: ([z, y]) => (z > 0.84 || y > 1.95) && y > 1.05 && !(z > 0.6 && z < 2.45 && y > 2.1 && y < 2.5),
  },
  bottom: {
    point: (p) => [p[2], p[0]],
    across: [-5.9, 5.9],
    // Not the nozzles
    keep: ([z]) => z > -6.1,
  },
};
const Z = [-8.2, 8.2];

/** Grid texel of a view point */
export function toGrid(view, [z, across]) {
  return [(Z[1] - z) * GRID, (across - VIEWS[view].across[0]) * GRID];
}

/**
 * Per view: its lines' field (see strokeField, `reach` in metres) on the grid,
 * its panels (labels of the areas the lines close off) and its streaks (see
 * streaksFrom; `streaks` sets their length and how they slope down the sides)
 */
export function panelMap(json, reach, { minArea }, streaks) {
  const out = {};
  for (const name of Object.keys(VIEWS)) {
    const width = Math.ceil((Z[1] - Z[0]) * GRID);
    const height = Math.ceil((VIEWS[name].across[1] - VIEWS[name].across[0]) * GRID);
    const strokes = json[name].map((line) => {
      const pts = line.map((p) => toGrid(name, p));
      const arc = new Float32Array(pts.length);
      for (let k = 1; k < pts.length; k++)
        arc[k] = arc[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
      return { x: Float32Array.from(pts, (p) => p[0]), y: Float32Array.from(pts, (p) => p[1]), arc };
    });
    const field = strokeField(strokes, width, height, reach * GRID);
    const near = { d: 0, s: 0, end: false, side: 0 };
    const barrier = new Float32Array(width * height);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        barrier[y * width + x] = nearStroke(field, x + 0.5, y + 0.5, near).d < 1.5 ? 1 : 0;
    out[name] = {
      field,
      labels: panels(barrier, width, height, { threshold: 0.5, minArea }),
      streaks: streaksFrom(barrier, width, height, { ...streaks, slope: name === 'side' ? streaks.slope : 0 }),
      width,
      height,
    };
  }
  return out;
}

/**
 * Grime streaks: what the joints gather, drawn aft by the airflow (along the
 * grid's u, from nose to tail) and, on the sides, down by the rain (`slope`
 * metres down a metre aft). Broken across into separate streaks 1 to 4 cm
 * wide, most of them clean; each of the others its own strength and its own
 * length, up to `length` metres, over which it fades (0 clean to 1 darkest)
 */
function streaksFrom(seams, width, height, { length, slope }) {
  // Grid texels from the last joint upstream, along the streaks
  const run = new Float32Array(width * height).fill(Infinity);
  let drop = 0;
  for (let x = 0; x < width; x++) {
    drop += slope;
    const shift = drop >= 1 ? 1 : 0;
    if (shift) drop -= 1;
    for (let y = 0; y < height; y++) {
      const i = y * width + x;
      // Down the sides: toward smaller y (the grid's across is height above the ground)
      run[i] = seams[i] ? 0 : x > 0 && y + shift < height ? run[(y + shift) * width + x - 1] + 1 : Infinity;
    }
  }
  // Across: bands of their own strength and length, a sloping streak keeping the band it started on
  const strength = new Float32Array(height);
  const reach = new Float32Array(height);
  let k = 1;
  for (let y = 0; y < height; ) {
    const wide = 1 + Math.floor(rand(k++) * 4);
    const s = Math.max(0, rand(k++) * 2.2 - 1.2);
    const l = length * GRID * (0.3 + 0.7 * rand(k++));
    for (let j = y; j < Math.min(height, y + wide); j++) {
      strength[j] = s;
      reach[j] = l;
    }
    y += wide;
  }
  const out = new Float32Array(width * height);
  for (let i = 0; i < out.length; i++) {
    const x = i % width;
    const band = Math.min(height - 1, Math.floor(i / width) + Math.floor(x * slope));
    const d = run[i];
    // Darkest a little behind the joint, fading to nothing at its length
    out[i] = d > 0 && d < reach[band] ? strength[band] * Math.min(1, d / 3) * (1 - d / reach[band]) ** 1.5 : 0;
  }
  return out;
}

function rand(k) {
  return (((k * 2654435761) ^ (k >>> 7)) >>> 0) / 4294967296;
}

/** Metres a grid texel spans */
export const GRID_METRES = 1 / GRID;
