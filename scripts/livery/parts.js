// Colours of the parts that do not wear the airframe's panel map: pylons, pod,
// weapons, landing gear, wheel wells and cockpit. Each part is painted its own
// plain colour; the weapons get their seeker or radome, the bands that mark
// their warhead and motor, and for the bombs the olive body between the grey
// guidance and wing kits.

/** Colours (sRGB) */
const LIGHT_GREY = [186, 189, 190];
const RADOME = [206, 203, 192];
const SEEKER = [30, 32, 36];
const YELLOW = [214, 176, 40];
const BROWN = [118, 78, 44];
const OLIVE = [84, 88, 62];
const KIT_GREY = [130, 134, 133];

/**
 * Parts by node name, the first match holding: `colour` ('paint' for the
 * airframe's grey) and `roughness`. Weapons, which lie along z with their
 * nose forward, add zones along their length (0 at the nose, 1 at the tail):
 * `nose` up to that share, `sections` [from, to, colour], and `bands`
 * [at, colour] of BAND_WIDTH metres round the body only, not its fins.
 */
const PARTS = [
  { nodes: /^(Pylon.*|FuelIntake|HookBase|Canopy(Front|Rear))$/, colour: 'paint', roughness: 0.55 },
  { nodes: /^Damocles$/, colour: 'paint', roughness: 0.5, nose: [0.07, SEEKER] },
  { nodes: /^Hook$/, colour: [98, 100, 104], roughness: 0.45 },
  {
    nodes: /^(Meteor|MICA)/,
    colour: LIGHT_GREY,
    roughness: 0.42,
    nose: [0.07, RADOME],
    bands: [
      [0.24, YELLOW],
      [0.55, BROWN],
    ],
  },
  { nodes: /^Exocet$/, colour: [178, 184, 190], roughness: 0.42, nose: [0.1, RADOME], bands: [[0.3, YELLOW]] },
  {
    nodes: /^GBU/,
    colour: KIT_GREY,
    roughness: 0.5,
    nose: [0.025, SEEKER],
    sections: [[0.17, 0.7, OLIVE]],
    bands: [[0.22, YELLOW]],
  },
  // Landing gear: light grey legs, lamps on the nose leg; the wells and the inside of their doors
  { nodes: /Strut/, colour: [172, 175, 178], roughness: 0.38 },
  { nodes: /^FrontLights$/, colour: [216, 216, 206], roughness: 0.3 },
  { nodes: /^(GearBox|Doors)/, colour: [160, 163, 166], roughness: 0.6 },
  // Cockpit: dark tub, black glare shields, seats
  { nodes: /^CockpitTub$/, colour: [56, 58, 62], roughness: 0.7 },
  { nodes: /Hub$/, colour: [24, 24, 26], roughness: 0.75 },
  { nodes: /Seat$/, colour: [42, 43, 41], roughness: 0.7 },
  // The nozzles, which the game draws with a material of its own
  { nodes: /^Engine/, colour: [62, 60, 58], roughness: 0.5 },
];
const FALLBACK = { colour: 'paint', roughness: 0.55 };
const BAND_WIDTH = 0.03;

const frames = new Map();

/**
 * Measures a part from its vertices (x, y, z triplets): its extent along z,
 * its axis (the median x and y) and its body's radius (the median distance of
 * the vertices from the axis)
 */
export function measurePart(name, positions) {
  const xs = [];
  const ys = [];
  let z0 = Infinity;
  let z1 = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    xs.push(positions[i]);
    ys.push(positions[i + 1]);
    z0 = Math.min(z0, positions[i + 2]);
    z1 = Math.max(z1, positions[i + 2]);
  }
  const median = (a) => a.sort((p, q) => p - q)[a.length >> 1];
  const cx = median(xs);
  const cy = median(ys);
  const radii = [];
  for (let i = 0; i < positions.length; i += 3) radii.push(Math.hypot(positions[i] - cx, positions[i + 1] - cy));
  frames.set(name, { cx, cy, z0, z1, radius: median(radii) });
}

/**
 * Colour of part `name` at point `p` (m), written to `sample` (RGB 0–255),
 * `paint` being the airframe's grey; returns its roughness
 */
export function partColour(name, p, paint, sample) {
  const part = PARTS.find((entry) => entry.nodes.test(name)) ?? FALLBACK;
  let colour = part.colour;
  const frame = frames.get(name);
  if (frame && (part.nose || part.sections || part.bands)) {
    const length = frame.z1 - frame.z0;
    const along = (frame.z1 - p[2]) / length;
    const onBody = Math.hypot(p[0] - frame.cx, p[1] - frame.cy) < frame.radius * 1.25;
    for (const [from, to, c] of part.sections ?? []) if (onBody && along >= from && along < to) colour = c;
    for (const [at, c] of part.bands ?? []) if (onBody && Math.abs(along - at) * length < BAND_WIDTH / 2) colour = c;
    if (part.nose && along < part.nose[0]) colour = part.nose[1];
  }
  sample.set(colour === 'paint' ? paint : colour);
  return part.roughness;
}
