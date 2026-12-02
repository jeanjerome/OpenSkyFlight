// Markings drawn for the livery bake: lines of text set in a font, and plain
// shapes, as coverage masks in metres, laid on the model by a projection.
import { readFileSync } from 'node:fs';
import opentype from 'opentype.js';

/** A TrueType or OpenType font file */
export function loadFont(path) {
  const bytes = readFileSync(path);
  return opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
}

/**
 * Coverage mask (0 to 1) of polygons given in metres, x to the right and y
 * up, at `pxPerMetre`; the mask's centre is (0, 0) unless `origin` is given
 * @returns {{width: number, height: number, px: number, data: Float32Array}}
 */
export function shapeMask(polygons, pxPerMetre, { pad = 2 } = {}) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const poly of polygons)
    for (const [x, y] of poly) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  // Centred on (0, 0): the mask spans the larger extent either way
  const halfW = Math.max(Math.abs(x0), Math.abs(x1));
  const halfH = Math.max(Math.abs(y0), Math.abs(y1));
  const width = Math.ceil(halfW * 2 * pxPerMetre) + 2 * pad;
  const height = Math.ceil(halfH * 2 * pxPerMetre) + 2 * pad;
  const toPx = ([x, y]) => [width / 2 + x * pxPerMetre, height / 2 - y * pxPerMetre];
  return {
    width,
    height,
    px: pxPerMetre,
    data: fill(
      polygons.map((p) => p.map(toPx)),
      width,
      height,
    ),
  };
}

/**
 * Coverage mask of a line of text centred on (0, 0): capitals `capHeight`
 * metres tall, letters `tracking` of the capital height further apart,
 * narrowed to `condense` of their width and leaning by `slant` (run over rise)
 */
export function textMask(font, text, pxPerMetre, { capHeight, tracking = 0, condense = 1, slant = 0, pad = 2 }) {
  const cap = font.tables.os2.sCapHeight || font.unitsPerEm * 0.7;
  const size = (capHeight * font.unitsPerEm) / cap;
  const path = font.getPath(text, 0, 0, size, { kerning: true, letterSpacing: (tracking * cap) / font.unitsPerEm });
  // The font's coordinates: x right, y down from the baseline, in metres
  const polygons = [];
  let poly = null;
  let at = [0, 0];
  const point = (x, y) => [x * condense - slant * y, -y];
  for (const c of path.commands) {
    if (c.type === 'M') {
      poly = [point(c.x, c.y)];
      polygons.push(poly);
      at = [c.x, c.y];
    } else if (c.type === 'L') {
      poly.push(point(c.x, c.y));
      at = [c.x, c.y];
    } else if (c.type === 'Q' || c.type === 'C') {
      const steps = 8;
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const u = 1 - t;
        const x =
          c.type === 'Q'
            ? u * u * at[0] + 2 * u * t * c.x1 + t * t * c.x
            : u * u * u * at[0] + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x;
        const y =
          c.type === 'Q'
            ? u * u * at[1] + 2 * u * t * c.y1 + t * t * c.y
            : u * u * u * at[1] + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y;
        poly.push(point(x, y));
      }
      at = [c.x, c.y];
    }
  }
  // Centred: half the advance across, half the capitals up
  let [x0, x1] = [Infinity, -Infinity];
  for (const p of polygons) for (const [x] of p) [x0, x1] = [Math.min(x0, x), Math.max(x1, x)];
  const mx = (x0 + x1) / 2;
  const my = capHeight / 2;
  return shapeMask(
    polygons.map((p) => p.map(([x, y]) => [x - mx, y - my])),
    pxPerMetre,
    { pad },
  );
}

/** Bilinear coverage of a mask at a point (m) from its centre, x right and y up */
export function coverage(mask, x, y) {
  const u = mask.width / 2 + x * mask.px - 0.5;
  const v = mask.height / 2 - y * mask.px - 0.5;
  if (u < 0 || v < 0 || u >= mask.width - 1 || v >= mask.height - 1) return 0;
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  const fx = u - x0;
  const fy = v - y0;
  const i = y0 * mask.width + x0;
  const d = mask.data;
  return (
    (d[i] * (1 - fx) + d[i + 1] * fx) * (1 - fy) + (d[i + mask.width] * (1 - fx) + d[i + mask.width + 1] * fx) * fy
  );
}

/**
 * Non-zero fill of polygons (pixel coordinates) into a coverage image: four
 * rows sampled per pixel, the spans' ends covered in part
 */
function fill(polygons, width, height) {
  const data = new Float32Array(width * height);
  const SUB = 4;
  const edges = [];
  for (const poly of polygons)
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k];
      const b = poly[(k + 1) % poly.length];
      if (a[1] !== b[1]) edges.push(a[1] < b[1] ? [a[0], a[1], b[0], b[1], 1] : [b[0], b[1], a[0], a[1], -1]);
    }
  const row = new Float32Array(width);
  for (let y = 0; y < height; y++) {
    row.fill(0);
    for (let s = 0; s < SUB; s++) {
      const sy = y + (s + 0.5) / SUB;
      const hits = [];
      for (const [ax, ay, bx, by, dir] of edges)
        if (sy >= ay && sy < by) hits.push([ax + ((sy - ay) / (by - ay)) * (bx - ax), dir]);
      hits.sort((p, q) => p[0] - q[0]);
      let winding = 0;
      for (let k = 0; k < hits.length - 1; k++) {
        winding += hits[k][1];
        if (!winding) continue;
        const from = Math.max(0, hits[k][0]);
        const to = Math.min(width, hits[k + 1][0]);
        for (let x = Math.floor(from); x < Math.ceil(to); x++)
          row[x] += (Math.min(x + 1, to) - Math.max(x, from)) / SUB;
      }
    }
    for (let x = 0; x < width; x++) data[y * width + x] = Math.min(1, row[x]);
  }
  return data;
}
