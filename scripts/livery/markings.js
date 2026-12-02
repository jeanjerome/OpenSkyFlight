// Markings of Rafale B no. 361, code 30-SJ, of the Armée de l'Air et de
// l'Espace: those common to all French Rafales, no squadron badge, placed as
// on photographs of two-seaters seen side on. Those of the sides are painted
// on both sides, projected across the aircraft (along x) onto the faces of
// their parts that look that way; lettering reads the right way on each side
// (toward the tail on the port side, toward the nose on starboard) while
// shapes marked `fore` keep pointing at the nose. Those of the wings are
// projected from above or below, on both wings.
import { coverage, loadFont, shapeMask, textMask } from './lettering.js';

const FONTS = 'assets/models/rafale/ada/source/fonts';
/** Mask resolution (px a metre): finer than the bake's texels */
const PX = 800;

/** Low-visibility dark grey of the lettering, and the colours of the insignia */
const GREY = [72, 75, 80];
const WHITE = [228, 228, 224];
const RED = [178, 34, 42];
const DARK_RED = [118, 30, 34];
const BLUE = [26, 58, 128];
const AMBER = [222, 168, 62];
const YELLOW = [226, 190, 40];
const BLACK = [34, 34, 36];

const semibold = loadFont(`${FONTS}/Barlow-SemiBold.ttf`);
const regular = loadFont(`${FONTS}/Barlow-Regular.ttf`);

const circle = (r, n = 72) =>
  Array.from({ length: n }, (_, k) => [r * Math.cos((k / n) * 2 * Math.PI), r * Math.sin((k / n) * 2 * Math.PI)]);
const rect = (w, h) => [
  [-w / 2, -h / 2],
  [w / 2, -h / 2],
  [w / 2, h / 2],
  [-w / 2, h / 2],
];
/** Triangle pointing down, `side` metres a side */
const triangle = (side) => {
  const h = (side * Math.sqrt(3)) / 2;
  return [
    [-side / 2, h / 3],
    [side / 2, h / 3],
    [0, (-2 * h) / 3],
  ];
};
/** Arrow pointing along +x: `length` overall, `h` tall, its head `head` long */
const arrow = (length, h, head) => [
  [-length / 2, -h / 2],
  [length / 2 - head, -h / 2],
  [length / 2, 0],
  [length / 2 - head, h / 2],
  [-length / 2, h / 2],
];

const FUSELAGE = /^Fuselage$/;
const FIN = /^Tail$/;
const RUDDER = /^Rudder$/;

const ARMEE = textMask(semibold, 'ARMÉE DE L’AIR', PX, { capHeight: 0.13, tracking: 0.08 });
const ESPACE = textMask(regular, '& DE L’ESPACE', PX, { capHeight: 0.105, tracking: 0.06 });
// Width of a text mask (m), to align the lettering's lines on their first letters
const span = (mask) => mask.width / mask.px;
/** Roundel: red, white and blue discs, a third of the radius each */
const roundel = (where, r) => [
  { ...where, mask: shapeMask([circle(r)], PX), colour: RED },
  { ...where, mask: shapeMask([circle((r * 2) / 3)], PX), colour: WHITE },
  { ...where, mask: shapeMask([circle(r / 3)], PX), colour: BLUE },
];
/** Formation light strip: an amber lens in its frame, `turn` degrees nose up */
const strip = (where, length) => [
  { ...where, fore: true, mask: shapeMask([rect(length + 0.03, 0.075)], PX), colour: GREY },
  { ...where, fore: true, mask: shapeMask([rect(length, 0.045)], PX), colour: AMBER },
];

/**
 * Markings: the parts they go on, the faces they are projected on (`face`:
 * the sides by default, or 'top' and 'bottom'), where (`at`: z and y in metres
 * on the sides, z and the distance from the centreline on the wings: the
 * mask's centre, moved `along` metres in the reading direction), the mask,
 * turned `turn` degrees nose up, and its colour. `fore`: the mask's x runs
 * toward the nose on both sides. Laid in order, later over earlier.
 */
export const MARKINGS = [
  // Side code low on the forward fuselage, ahead of the intake
  {
    parts: FUSELAGE,
    at: [3.6, 1.76],
    mask: textMask(semibold, '30-SJ', PX, { capHeight: 0.24, tracking: 0.06 }),
    colour: GREY,
  },
  // Ejection seat warning triangle below the canopy sill between the seats, red framed in white
  { parts: FUSELAGE, at: [3.1, 2.24], mask: shapeMask([triangle(0.16)], PX), colour: WHITE },
  { parts: FUSELAGE, at: [3.1, 2.24], mask: shapeMask([triangle(0.105)], PX), colour: DARK_RED },
  // Formation light strip under the windscreen
  ...strip({ parts: FUSELAGE, at: [4.66, 2.1] }, 0.28),
  // Rescue marking below it: a yellow arrow lettered SAUVETAGE pointing at the
  // canopy release ahead of it, and the release's instructions placard
  { parts: FUSELAGE, at: [4.26, 1.98], fore: true, mask: shapeMask([arrow(0.4, 0.05, 0.06)], PX), colour: YELLOW },
  {
    parts: FUSELAGE,
    at: [4.24, 1.98],
    mask: textMask(semibold, 'SAUVETAGE', PX, { capHeight: 0.026, tracking: 0.12 }),
    colour: BLACK,
  },
  { parts: FUSELAGE, at: [4.53, 1.98], mask: shapeMask([rect(0.05, 0.05)], PX), colour: BLACK },
  { parts: FUSELAGE, at: [4.55, 1.78], mask: shapeMask([rect(0.2, 0.085)], PX), colour: YELLOW },
  { parts: FUSELAGE, at: [4.55, 1.78], mask: shapeMask([rect(0.185, 0.07)], PX), colour: BLACK },
  // Roundels: on the flanks behind the canards, above the wing roots, and on the wings, upper and lower
  ...roundel({ parts: FUSELAGE, at: [0.42, 2.1] }, 0.21),
  ...roundel({ parts: FUSELAGE, face: 'top', at: [-3.8, 4.65] }, 0.25),
  ...roundel({ parts: FUSELAGE, face: 'bottom', at: [-3.8, 4.65] }, 0.25),
  // Rear fuselage: a formation light strip and a warning triangle on the nacelles
  ...strip({ parts: FUSELAGE, at: [-5.3, 2.25] }, 0.3),
  { parts: FUSELAGE, at: [-4.5, 2.25], mask: shapeMask([triangle(0.085)], PX), colour: WHITE },
  { parts: FUSELAGE, at: [-4.5, 2.25], mask: shapeMask([triangle(0.055)], PX), colour: DARK_RED },
  // Fin: the service in two lines low on the fixed fin, the serial under the pod, the type on
  // the rudder, a formation light strip along the leading edge
  { parts: FIN, at: [-4.95, 3.15], mask: ARMEE, colour: GREY },
  { parts: FIN, at: [-4.95, 2.97], along: (span(ESPACE) - span(ARMEE)) / 2, mask: ESPACE, colour: GREY },
  {
    parts: FIN,
    at: [-6.4, 4.58],
    mask: textMask(regular, '361', PX, { capHeight: 0.1, tracking: 0.04 }),
    colour: GREY,
  },
  {
    parts: RUDDER,
    at: [-7.02, 4.6],
    mask: textMask(regular, 'RAFALE', PX, { capHeight: 0.06, tracking: 0.12 }),
    colour: GREY,
  },
  ...strip({ parts: FIN, at: [-5.42, 4.05], turn: -41 }, 0.4),
].map((m) => ({
  ...m,
  cos: Math.cos(((m.turn ?? 0) * Math.PI) / 180),
  sin: Math.sin(((m.turn ?? 0) * Math.PI) / 180),
}));

/** Faces looking further sideways than this (|nx|) take the sides' markings, further up or down (|ny|) the wings' */
const SIDEWAYS = 0.3;
const UPWARD = 0.5;

/**
 * Markings over a colour (`sample`, RGB 0–255, changed in place) at a point
 * `p` of part `name` with normal `n`
 */
export function paintMarkings(sample, name, p, n) {
  // The sides, each on its own: the inner walls of the far intake look the same way
  const side = Math.abs(n[0]) >= SIDEWAYS && Math.sign(n[0]) === Math.sign(p[0]);
  const face = n[1] > UPWARD ? 'top' : n[1] < -UPWARD ? 'bottom' : null;
  if (!side && !face) return;
  const port = p[0] > 0;
  for (const m of MARKINGS) {
    if (!m.parts.test(name)) continue;
    let x;
    let y;
    if (m.face) {
      if (m.face !== face) continue;
      x = p[2] - m.at[0];
      y = Math.abs(p[0]) - m.at[1];
    } else {
      if (!side) continue;
      const along = m.along ?? 0;
      // Toward the nose and up from the mask's centre, turned with the mask
      const f = p[2] - (port ? m.at[0] - along : m.at[0] + along);
      const u = p[1] - m.at[1];
      const fore = f * m.cos + u * m.sin;
      y = u * m.cos - f * m.sin;
      // Across the mask: in the reading direction, toward the tail on the port side
      x = m.fore || !port ? fore : -fore;
    }
    const a = coverage(m.mask, x, y);
    if (a > 0) for (let ch = 0; ch < 3; ch++) sample[ch] += (m.colour[ch] - sample[ch]) * a;
  }
}
