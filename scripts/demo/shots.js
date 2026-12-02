// Shot list of the demo film, recorded by scripts/cinematic-record.js and cut
// by scripts/demo/edit.js on the bars of the music (131 BPM, 4 beats a bar).
// Each shot starts at bar `bar` of the timeline (bar 0 is the first drop) and
// lasts `bars` bars; it is recorded with a little more for the transitions.

import * as THREE from 'three';
import { eciToEcefMatrix, julianDate, moonDirectionECI } from '../../js/atmosphere/ephemeris.js';
import { sunPosition } from '../../js/atmosphere/sunPosition.js';
import FigurePath from '../../js/cinematic/FigurePath.js';

/** Length of a bar (s) and time of bar 0 in the music (s) */
export const BAR = 4 * 0.4580016;
export const BAR0 = 14.7;

/** Extra seconds recorded after each shot, for the transitions */
const HANDLE = 0.6;

const R = 6371000;
const RAD = Math.PI / 180;
/** Place `dist` metres from `p` along a compass bearing, with extra fields */
function offset(p, bearing, dist, extra = {}) {
  const lat = p.lat + (dist * Math.cos(bearing * RAD)) / R / RAD;
  const lon = p.lon + (dist * Math.sin(bearing * RAD)) / (R * Math.cos(p.lat * RAD)) / RAD;
  return { lat, lon, ...extra };
}
const at = (lat, lon, extra = {}) => ({ lat, lon, ...extra });
const agl = (h) => (p) => ({ ...p, agl: h });
const msl = (h) => (p) => ({ ...p, msl: h });
/** Points on a circle around a centre, from a bearing, sweeping `sweep` degrees (clockwise when positive) */
function circle(centre, radius, from, sweep, n, extra) {
  return Array.from({ length: n + 1 }, (_, i) => offset(centre, from + (sweep * i) / n, radius, extra));
}
/** Compass bearing from `a` to `b` (°), on a local flat map */
function bearing(a, b) {
  const east = (b.lon - a.lon) * Math.cos(a.lat * RAD);
  return (Math.atan2(east, b.lat - a.lat) / RAD + 360) % 360;
}
/**
 * Two straight legs, `a` to `corner` and `corner` to `b`, joined by an arc of
 * constant radius (m) tangent to both: one steady turn, `n` points on the arc
 */
function bend(a, corner, b, radius, n, extra = {}) {
  const b1 = bearing(a, corner);
  const b2 = bearing(corner, b);
  const turn = ((b2 - b1 + 540) % 360) - 180;
  const side = Math.sign(turn);
  const tangent = radius * Math.tan((Math.abs(turn) * RAD) / 2);
  const start = offset(corner, b1 + 180, tangent);
  const centre = offset(start, b1 + side * 90, radius);
  return [{ ...a, ...extra }, ...circle(centre, radius, b1 - side * 90, turn, n, extra), { ...b, ...extra }];
}
/**
 * A straight pass in front of a disc in the sky: the camera at `camera` looks
 * toward `elevation` and `azimuth` (°), the path crosses its line of sight
 * `distance` metres away, square to it, or `angle` degrees off it, moving away
 * from the camera: the aircraft then drifts slowly across the disc, staying
 * at its elevation. `along` are the distances of the path's points from the
 * crossing (m).
 */
function crossing(camera, { elevation, azimuth }, distance, angle = 90, along = [-3500, -1500, 0, 1500, 3500]) {
  const el = elevation * RAD;
  const a = angle * RAD;
  // Unit sight vector s, its horizontal normal h: points at (distance + t·cos a)·s + t·sin a·h
  return along.map((t) => {
    const ds = distance + t * Math.cos(a);
    return offset(offset(camera, azimuth, ds * Math.cos(el)), azimuth + 90, t * Math.sin(a), {
      msl: camera.msl + ds * Math.sin(el),
    });
  });
}
/** Path times at which the moves of a figure start, flown with these options (s) */
function moveTimes(figure, options) {
  const path = new FigurePath({ x: 0, z: 0, msl: figure.start.msl }, figure.heading, figure.moves, () => 0, options);
  return figure.moves.map((_, i) => path.timeAtMove(i));
}
/** A pass in front of the sun of that day and time */
const sunCrossing = (camera, env, distance) =>
  crossing(camera, sunPosition(camera.lat, env.dayOfYear, env.timeOfDay), distance);
/**
 * Elevation and azimuth (°) of the moon seen from a place on a day and at a
 * solar time, as the sky draws it (js/atmosphere/ephemeris.js)
 */
function moonPosition({ lat, lon }, dayOfYear, timeOfDay) {
  const jd = julianDate(dayOfYear, timeOfDay, lon);
  const moon = moonDirectionECI(jd, new THREE.Vector3()).applyMatrix4(eciToEcefMatrix(jd));
  const up = new THREE.Vector3(
    Math.cos(lat * RAD) * Math.cos(lon * RAD),
    Math.cos(lat * RAD) * Math.sin(lon * RAD),
    Math.sin(lat * RAD),
  );
  const east = new THREE.Vector3(-Math.sin(lon * RAD), Math.cos(lon * RAD), 0);
  const north = new THREE.Vector3().crossVectors(up, east);
  return {
    elevation: Math.asin(moon.dot(up)) / RAD,
    azimuth: (Math.atan2(moon.dot(east), moon.dot(north)) / RAD + 360) % 360,
  };
}
/** A pass in front of the moon of that day and time */
const moonCrossing = (camera, env, distance, angle, along) =>
  crossing(camera, moonPosition(camera, env.dayOfYear, env.timeOfDay), distance, angle, along);

/** Shots followed by a long transition: they run on for longer */
const LONG_HANDLE = new Set([
  'i0-dawn-reveal',
  'i1-dawn-wing',
  'b1-stratosphere',
  'h2-st-helens-break',
  'd1-sunset-crossing',
  'f12-summit-vertical',
  'g1-departure',
]);

function shot(bar, bars, def) {
  return { bar, bars, duration: bars * BAR + (LONG_HANDLE.has(def.name) ? 1.6 : HANDLE), ...def };
}

// ---------------------------------------------------------------------------
// Places and light
// ---------------------------------------------------------------------------

/** Terrain centres: the shots of one region share theirs, so the terrain is not rebuilt between them */
const CHAMONIX = [45.92, 6.87];
const GRAND_CANYON = [36.09, -112.1];
const EVEREST = [27.98, 86.87];
const ALETSCH = [46.49, 8.03];

const MONT_BLANC = at(45.8326, 6.8652);
const AIGUILLE_DU_MIDI = at(45.8786, 6.8872);
const KALA_PATTHAR = at(27.9957, 86.8285);
const HOPI_POINT = at(36.0757, -112.1545);
const MATHER_POINT = at(36.0617, -112.1078);

/** Summer afternoon: the sun in the south-west lights the north faces of the massif */
const DAY = { dayOfYear: 200, timeOfDay: 14.8 };
const SUNRISE = {
  dayOfYear: 200,
  timeOfDay: 5.25,
  showClouds: true,
  cloudAltitude: 1900,
  cloudCover: 0.6,
  lensFlare: true,
};
const SPACE = { dayOfYear: 200, timeOfDay: 9.2, showClouds: true, cloudAltitude: 2400, cloudCover: 0.3 };
const STRATOSPHERE = { dayOfYear: 200, timeOfDay: 9.5 };
const CLOUDS = { dayOfYear: 200, timeOfDay: 11.2, showClouds: true, cloudAltitude: 2600, cloudCover: 0.55 };
/** A closed cloud deck from 2 600 to about 4 000 m, to fly through */
const CLOUD_DECK = { dayOfYear: 200, timeOfDay: 11.2, showClouds: true, cloudAltitude: 2600, cloudCover: 0.8 };
const CLOUDS_LOW_SUN = {
  dayOfYear: 200,
  timeOfDay: 16.8,
  showClouds: true,
  cloudAltitude: 2600,
  cloudCover: 0.5,
  lensFlare: true,
};
/**
 * The suns of the satellite imagery, measured by matching the shading of the
 * relief to the brightness of the photos: the relief's shadows then fall where
 * the photos have theirs, instead of baked shadows showing as black blocks on
 * lit slopes
 */
/** Chamonix valley: azimuth 155°, elevation 44° */
const CHAMONIX_PHOTO = { dayOfYear: 260, timeOfDay: 10.8 };
/**
 * Aletsch glacier: azimuth 130–145°, elevation 30–40°; flown with a lower sun
 * from nearly the same side (azimuth 113°, elevation 24°), whose relief
 * shading keeps the snowfields from reading flat white
 */
const ALETSCH_PHOTO = { dayOfYear: 260, timeOfDay: 8.25 };
/** Grand Canyon: azimuth 170°, elevation 35° */
const CANYON_PHOTO = { dayOfYear: 320, timeOfDay: 11.4, lensFlare: true };
const CANYON_SUNSET = { dayOfYear: 200, timeOfDay: 18.9, lensFlare: true };
/**
 * The night falls on the full moon of 2026 (day 210), which rises in the
 * east-south-east as the sun sets and stays low, about 20° high late at night
 */
/** Just after sunset above the clouds, the massif in the afterglow */
const AFTERGLOW = { dayOfYear: 210, timeOfDay: 19.57, showClouds: true, cloudAltitude: 2600, cloudCover: 0.45 };
/** Blue hour: the sun 6° below the horizon, the first stars, the moon just risen */
const BLUE_HOUR = { dayOfYear: 210, timeOfDay: 20.1, showClouds: true, cloudAltitude: 2600, cloudCover: 0.4 };
/**
 * The full moon rising in the east-south-east, 3° high, in the twilight
 * opposite the sunset, over a sea of clouds
 */
const MOONRISE = { dayOfYear: 210, timeOfDay: 20, showClouds: true, cloudAltitude: 2600, cloudCover: 0.8 };
/** Full night under the full moon (azimuth 153°, 20° high), the towns' lights off */
const MOONLIGHT = {
  dayOfYear: 210,
  timeOfDay: 22.5,
  showClouds: true,
  cloudAltitude: 2600,
  cloudCover: 0.4,
  cityLights: false,
};
/**
 * The sun of the satellite imagery around Everest (azimuth 140°, elevation 33°):
 * the relief's shadows fall where the photos have theirs
 */
const HIMALAYA = { dayOfYear: 320, timeOfDay: 9.7 };
/** Sunrise behind Everest, seen from EVEREST_SUN_CAMERA: the sun just peeks out at the summit */
const EVEREST_SUNRISE = { dayOfYear: 320, timeOfDay: 6.98, lensFlare: true };
/** Morning clouds under the sun of the Chamonix imagery, which lights the massif from the side */
/** A closed cloud deck over the Arve valley in the white morning light, to climb through */
/** The sun 1.4° above the horizon, azimuth 60.6°, over a closed cloud deck */
const SUNRISE_DECK = {
  dayOfYear: 200,
  timeOfDay: 4.6,
  showClouds: true,
  cloudAltitude: 2600,
  cloudCover: 1,
  lensFlare: true,
};
const CLOUD_CEILING = {
  dayOfYear: 200,
  timeOfDay: 7.75,
  showClouds: true,
  cloudAltitude: 2600,
  cloudCover: 1,
  lensFlare: true,
};
const MORNING_CLOUDS = { dayOfYear: 260, timeOfDay: 10.8, showClouds: true, cloudAltitude: 2200, cloudCover: 0.55 };

// ---------------------------------------------------------------------------
// Flight paths
// ---------------------------------------------------------------------------

/**
 * Over the Aletsch glacier, eastward along the Aletschfirn: level at about
 * 3,920 m, then suddenly down, pushing over a 450 m radius into an 82° dive,
 * a pull-out over the same radius (about 9 g at 200 m/s) to level flight
 * 250 m above the ice just before Konkordiaplatz, a break turn of 60° to the
 * right there (456 m radius, about 9 g, 84° of bank) and down the Grosser
 * Aletschgletscher. Sampled every 2° along the arcs and every 30 m along the
 * dive: the altitude eases between points, so that sparse points would
 * climb and descend in steps. The ridge of the Jungfrau, the Mönch and the
 * Eiger stays out of the views: seen from the south, the imagery of their
 * north faces is draped over the rounded summits of the relief as grey
 * vertical streaks.
 */
const ALETSCH_ENTRY = at(46.4955, 7.975);
const KONKORDIA = at(46.4976, 8.0402);
const ALETSCH_EXIT = at(46.477, 8.059);
const ALETSCH_IN = bearing(ALETSCH_ENTRY, KONKORDIA);
const ALETSCH_LEVEL_MSL = 3000;
/** Distance from ALETSCH_ENTRY, along ALETSCH_IN, where the pull-out ends (m) */
const ALETSCH_LEVEL_AT = 4600;
const ALETSCH_PULL = 450;
const ALETSCH_DIVE = 82;
const ALETSCH_DIVE_LENGTH = 150;
/** Level flight before the push into the dive (m) */
const ALETSCH_LEVEL_BEFORE = 600;
const ALETSCH_SPEED = 200;
const aletschPoint = (d, msl) => offset(ALETSCH_ENTRY, ALETSCH_IN, d, { msl });
const ALETSCH_DIVE_SIN = Math.sin(ALETSCH_DIVE * RAD);
const ALETSCH_DIVE_COS = Math.cos(ALETSCH_DIVE * RAD);
const ALETSCH_PULL_START = {
  d: ALETSCH_LEVEL_AT - ALETSCH_PULL * ALETSCH_DIVE_SIN,
  h: ALETSCH_LEVEL_MSL + ALETSCH_PULL * (1 - ALETSCH_DIVE_COS),
};
const ALETSCH_DIVE_START = {
  d: ALETSCH_PULL_START.d - ALETSCH_DIVE_LENGTH * ALETSCH_DIVE_COS,
  h: ALETSCH_PULL_START.h + ALETSCH_DIVE_LENGTH * ALETSCH_DIVE_SIN,
};
const ALETSCH_TOP = {
  d: ALETSCH_DIVE_START.d - ALETSCH_PULL * ALETSCH_DIVE_SIN,
  h: ALETSCH_DIVE_START.h + ALETSCH_PULL * (1 - ALETSCH_DIVE_COS),
};
const ALETSCH_RUN = [
  aletschPoint(ALETSCH_TOP.d - ALETSCH_LEVEL_BEFORE, ALETSCH_TOP.h),
  aletschPoint(ALETSCH_TOP.d - ALETSCH_LEVEL_BEFORE / 2, ALETSCH_TOP.h),
  aletschPoint(ALETSCH_TOP.d, ALETSCH_TOP.h),
  // Push over into the dive
  ...Array.from({ length: ALETSCH_DIVE / 2 }, (_, i) => {
    const a = 2 * (i + 1) * RAD;
    return aletschPoint(ALETSCH_TOP.d + ALETSCH_PULL * Math.sin(a), ALETSCH_TOP.h - ALETSCH_PULL * (1 - Math.cos(a)));
  }),
  // The dive
  ...Array.from({ length: 4 }, (_, i) => {
    const l = (ALETSCH_DIVE_LENGTH * (i + 1)) / 5;
    return aletschPoint(ALETSCH_DIVE_START.d + l * ALETSCH_DIVE_COS, ALETSCH_DIVE_START.h - l * ALETSCH_DIVE_SIN);
  }),
  // Pull-out
  ...Array.from({ length: ALETSCH_DIVE / 2 }, (_, i) => {
    const a = (ALETSCH_DIVE - 2 * i) * RAD;
    return aletschPoint(
      ALETSCH_LEVEL_AT - ALETSCH_PULL * Math.sin(a),
      ALETSCH_LEVEL_MSL + ALETSCH_PULL * (1 - Math.cos(a)),
    );
  }),
  aletschPoint(ALETSCH_LEVEL_AT, ALETSCH_LEVEL_MSL),
  // Break turn, then down the glacier
  ...bend(ALETSCH_ENTRY, KONKORDIA, ALETSCH_EXIT, 456, 10)
    .slice(1, -1)
    .map((p) => ({ ...p, msl: ALETSCH_LEVEL_MSL })),
  { ...ALETSCH_EXIT, msl: ALETSCH_LEVEL_MSL },
  offset(ALETSCH_EXIT, bearing(KONKORDIA, ALETSCH_EXIT), 2500, { msl: 2900 }),
];
/**
 * The arcs already hold the loads: the profile's smoothing would flatten them,
 * and its load bounds read the curvature of the altitude against the distance
 * on the map, which grows as 1/cos³ of the dive angle
 */
const ALETSCH_OPTIONS = {
  speed: ALETSCH_SPEED,
  smoothing: 40,
  maxGradient: 20,
  minLoad: -1000,
  maxLoad: 1000,
  turnLimit: 9.5,
  maxBank: 85,
  rollRate: 250,
};
/** Path time of a1's start: 1.4 s of level flight before the push into the dive */
const ALETSCH_A1_T0 = ALETSCH_LEVEL_BEFORE / ALETSCH_SPEED - 1.4;
/** a2 skips the last 0.6 s of the pull-out: it opens on the roll into the turn */
const ALETSCH_A2_T0 = ALETSCH_A1_T0 + 4 * BAR + 0.6;

/** Over the Brévent, down into the valley, up the Bossons glacier to the summit */
const CROSS = [
  at(45.962, 6.8, { msl: 2900 }),
  at(45.936, 6.835, { agl: 110 }),
  at(45.922, 6.85, { agl: 70 }),
  at(45.909, 6.856, { agl: 60 }),
  at(45.895, 6.852, { agl: 90 }),
  at(45.875, 6.856, { agl: 110 }),
  at(45.86, 6.862, { agl: 150 }),
  at(45.84, 6.866, { agl: 250 }),
  at(45.82, 6.87, { msl: 5200 }),
];
const CROSS_OPTIONS = { speed: 240, maxGradient: 0.75, smoothing: 200 };

/** Down the Bossons glacier from the summit */
const DESCENT = [
  at(45.815, 6.87, { msl: 5100 }),
  at(45.84, 6.866, { agl: 200 }),
  at(45.86, 6.862, { agl: 120 }),
  at(45.88, 6.856, { agl: 100 }),
  at(45.9, 6.852, { agl: 80 }),
  at(45.915, 6.858, { agl: 70 }),
  at(45.93, 6.875, { agl: 70 }),
];

/** Down the Mer de Glace from the Vallée Blanche, out over Chamonix */
const MER_DE_GLACE = [
  at(45.862, 6.935, { msl: 4100 }),
  at(45.885, 6.94, { agl: 150 }),
  at(45.905, 6.94, { agl: 100 }),
  at(45.925, 6.93, { agl: 90 }),
  at(45.942, 6.92, { agl: 100 }),
  at(45.957, 6.903, { agl: 180 }),
];

const VALLEE_BLANCHE_TURN = circle(at(45.868, 6.915), 2600, 250, 300, 10, { msl: 4500 });
const GEANT_TURN = circle(at(45.872, 6.955), 1300, 0, -330, 11, { msl: 4050 });

/**
 * North-north-east past the summit, 600 m east of it and 140 m above it,
 * then, on the same heading, a pull-up on a 1,250 m radius (about 5.7 g at
 * 240 m/s) to a 60° climb, which keeps the Alps' horizon in the view of a
 * camera below the aircraft. Sampled every 5° along the arc
 * and every 50 m of map along the climb: the altitude eases between points,
 * so that sparse points would climb in steps.
 */
const SUMMIT_HEADING = 20;
const SUMMIT_ABEAM = offset(MONT_BLANC, SUMMIT_HEADING + 90, 600, { msl: 4950 });
const SUMMIT_PULL = 650;
const SUMMIT_RADIUS = 1250;
const SUMMIT_CLIMB_ANGLE = 60;
const summitPoint = (d, msl) => offset(SUMMIT_ABEAM, SUMMIT_HEADING, d, { msl });
const SUMMIT_CLIMB = [
  ...[-8000, -4000, -1000, 0, SUMMIT_PULL].map((d) => summitPoint(d, SUMMIT_ABEAM.msl)),
  ...Array.from({ length: SUMMIT_CLIMB_ANGLE / 5 }, (_, i) => {
    const a = (i + 1) * 5 * RAD;
    return summitPoint(SUMMIT_PULL + SUMMIT_RADIUS * Math.sin(a), SUMMIT_ABEAM.msl + SUMMIT_RADIUS * (1 - Math.cos(a)));
  }),
  ...Array.from({ length: 20 }, (_, i) => {
    const a = SUMMIT_CLIMB_ANGLE * RAD;
    const d = (i + 1) * 50;
    return summitPoint(
      SUMMIT_PULL + SUMMIT_RADIUS * Math.sin(a) + d,
      SUMMIT_ABEAM.msl + SUMMIT_RADIUS * (1 - Math.cos(a)) + d * Math.tan(a),
    );
  }),
];
/**
 * The arc already holds the load: the profile's smoothing would start the
 * pull-up early and flatten it, and its load bound, which reads the curvature
 * of the altitude against the distance on the map, takes the steep end of the
 * arc for an overload (that curvature grows as 1/cos³ of the climb angle)
 */
const SUMMIT_OPTIONS = { speed: 240, maxGradient: 4, smoothing: 40, maxLoad: 100 };
/** Path time abeam of the summit (s) */
const SUMMIT_TIME = 8000 / 240;

/**
 * Out of a closed cloud deck straight into the rising sun: level inside the
 * deck, then a steady 20° climb, on one heading, the sun's at SUNRISE_DECK.
 * Sampled every 250 m: the altitude eases between points, so that a climb
 * set by distant points only would rise in steps.
 */
const SUNRISE_HEADING = 60.6;
const SUNRISE_CLIMB = Array.from({ length: 41 }, (_, i) => {
  const d = i * 250;
  return offset(at(45.86, 6.6), SUNRISE_HEADING, d, { msl: 2900 + Math.max(0, d - 2500) * Math.tan(20 * RAD) });
});

/** Cruising in the stratosphere */
const STRATO_RUN = [at(45.7, 6.5, { msl: 17000 }), at(45.85, 6.85, { msl: 17000 }), at(46.0, 7.2, { msl: 17000 })];

/** Cruising past the summit above the clouds */
const SUMMIT_CRUISE = [
  at(45.8, 6.74, { msl: 4600 }),
  at(45.822, 6.83, { msl: 4600 }),
  at(45.845, 6.905, { msl: 4600 }),
  at(45.87, 6.99, { msl: 4600 }),
];
/** Climbing through the cloud deck at about 35° */
const CLOUD_PUNCH = [
  at(45.965, 6.73, { msl: 2500 }),
  at(45.96, 6.74, { msl: 3200 }),
  at(45.955, 6.75, { msl: 3900 }),
  at(45.95, 6.76, { msl: 4600 }),
  at(45.945, 6.77, { msl: 5300 }),
  at(45.94, 6.78, { msl: 6000 }),
];
/**
 * Down the Arve valley from Sallanches to Le Fayet, level 350 m above the
 * floor under the cloud deck, then a pull-up at 40° to its base and a climb
 * at about 17° through it, east-south-east, out into the sun with Mont Blanc
 * ahead
 */
const CLOUD_PULL = at(45.914, 6.69);
const CLOUD_CLIMB = [
  at(45.9512, 6.6292, { msl: 900 }),
  at(45.9308, 6.6485, { msl: 900 }),
  at(45.9196, 6.6609, { msl: 900 }),
  { ...CLOUD_PULL, msl: 900 },
  offset(CLOUD_PULL, 105, 1900, { msl: 2500 }),
  offset(CLOUD_PULL, 105, 4500, { msl: 3300 }),
  offset(CLOUD_PULL, 105, 7500, { msl: 4000 }),
];
const CLOUD_CLIMB_OPTIONS = { speed: 230, maxGradient: 1, smoothing: 600 };
/** West, into the afternoon sun, above the clouds */
const CLOUDS_WEST = [
  at(45.87, 7.02, { msl: 4250 }),
  at(45.865, 6.92, { msl: 4250 }),
  at(45.858, 6.8, { msl: 4250 }),
  at(45.85, 6.68, { msl: 4250 }),
];
/** Level above the cloud deck, then a dive into it at about 35° */
const CLOUD_DIVE = [
  at(45.86, 6.66, { msl: 4600 }),
  at(45.862, 6.69, { msl: 4600 }),
  at(45.864, 6.705, { msl: 4450 }),
  at(45.866, 6.715, { msl: 3900 }),
  at(45.868, 6.725, { msl: 3300 }),
  at(45.87, 6.735, { msl: 2700 }),
];
/** Climbing away above the morning clouds */
const DEPARTURE = [
  at(45.85, 6.72, { msl: 4200 }),
  at(45.86, 6.78, { msl: 4400 }),
  at(45.875, 6.86, { msl: 4900 }),
  at(45.89, 6.95, { msl: 5600 }),
  at(45.905, 7.05, { msl: 6400 }),
];

/** Down Yosemite Valley from the east, over the camera at Tunnel View */
const YOSEMITE_WEST = [
  at(37.742, -119.585, { agl: 110 }),
  at(37.736, -119.605, { agl: 90 }),
  at(37.729, -119.625, { agl: 90 }),
  at(37.725, -119.645, { agl: 80 }),
  at(37.72, -119.668, { agl: 70 }),
  at(37.7165, -119.69, { agl: 120 }),
  at(37.714, -119.71, { agl: 300 }),
];
const TUNNEL_VIEW = at(37.7156, -119.6772);

/** Down the Colorado in the Grand Canyon, east to west, below the rims */
const CANYON_RUN = [
  at(36.063, -112.01),
  at(36.078, -112.03),
  at(36.087, -112.05),
  at(36.096, -112.07),
  at(36.1, -112.1),
  at(36.098, -112.13),
  at(36.104, -112.15),
  at(36.1, -112.18),
  at(36.098, -112.21),
].map(msl(1350));
/** Low in the canyon, then up to the vertical past the rim */
const CANYON_PULL = [
  at(36.087, -112.05, { msl: 1300 }),
  at(36.096, -112.07, { msl: 1300 }),
  at(36.099, -112.09, { msl: 1350 }),
  at(36.1, -112.1, { msl: 1900 }),
  at(36.1005, -112.104, { msl: 2700 }),
  at(36.101, -112.108, { msl: 3500 }),
];
/** Turning as hard as the river does: up to 4 g and 80° of bank in its bends */
const CANYON_BENDS = { speed: 240, smoothing: 300, turnLimit: 6, maxBank: 80, rollRate: 160 };
const CANYON_TURN = circle(at(36.095, -112.1), 1600, 90, 300, 10, { msl: 1700 });

/** High above the Alps toward the lowlands of Geneva, whose lights show far ahead */
const TOWARD_GENEVA = [
  at(45.98, 6.75, { msl: 6000 }),
  at(46.03, 6.62, { msl: 6000 }),
  at(46.08, 6.49, { msl: 6000 }),
  at(46.13, 6.36, { msl: 6000 }),
];

/** Past the summit of Everest from the south-west */
const EVEREST_PASS = [
  at(27.95, 86.86, { msl: 9300 }),
  at(27.97, 86.895, { msl: 9300 }),
  at(27.99, 86.93, { msl: 9350 }),
  at(28.01, 86.965, { msl: 9400 }),
];
/** Up the Khumbu glacier from Lobuche, toward the icefall and the Western Cwm */
const KHUMBU = [
  at(27.93, 86.805, { agl: 150 }),
  at(27.948, 86.81, { agl: 110 }),
  at(27.965, 86.818, { agl: 100 }),
  at(27.978, 86.828, { agl: 100 }),
  at(27.986, 86.845, { agl: 120 }),
  at(27.99, 86.862, { agl: 150 }),
  at(27.985, 86.885, { agl: 250 }),
  at(27.978, 86.905, { msl: 7600 }),
];

// Sunsets: a camera looking at the setting sun, the aircraft crossing its disc 3 km away
const CANYON_SUN_CAMERA = { ...HOPI_POINT, msl: 2250 };
/**
 * 25 km west-north-west of Everest at 7,000 m, on the line of the sunrise of
 * EVEREST_SUNRISE (azimuth 113.5°): the summit stands 3.8° high
 */
const EVEREST_SUN_CAMERA = at(28.0778, 86.6915, { msl: 7000 });

const AMA_DABLAM = at(27.8617, 86.8614);
/**
 * North past the west-north-west side of Ama Dablam, 4.5 km out at 5,300 m:
 * seen from the aircraft's left, its shaded pyramid stands behind the jet
 */
const AMA_DABLAM_PASS_POINT = offset(AMA_DABLAM, 300, 4500, { msl: 5300 });
const AMA_DABLAM_RUN = [-4000, -2000, 0, 2000, 4000].map((d) =>
  offset(AMA_DABLAM_PASS_POINT, 0, d, { msl: AMA_DABLAM_PASS_POINT.msl }),
);
/**
 * 18 km north-west of Mont Blanc, above the cloud deck (its tops reach 4,050 m):
 * the moon of MOONRISE rises just left of the summit, which stands 1.2° high
 */
const MOONRISE_CAMERA = at(45.9219, 6.6715, { msl: 4400 });
/**
 * 5 km south-east of Mont Blanc, above the cloud deck, the moon of MOONLIGHT
 * behind it: the summit's Italian faces, lit by the moon, are those the sun
 * of the imagery lights too
 */
const MOONLIT_CAMERA = offset(MONT_BLANC, 150, 5000, { msl: 4700 });
/** From behind that camera, 40 m to its right and 10 m below, toward the summit */
const MOONLIT_RUN = [-3000, -1000, 0, 1500, 3000].map((d) =>
  offset(offset(MOONLIT_CAMERA, 60, 40), 330, d, { msl: MOONLIT_CAMERA.msl - 10 }),
);

/**
 * North-north-west past the east side of Mont Blanc, above the morning
 * clouds: the rising sun lights the aircraft's right side, and the massif
 * stands behind it seen from that side
 */
const DAWN_START = at(45.74, 6.985);
const DAWN_ALONG = [0, 4000, 8000, 12000, 16000, 20000];
const DAWN_RUN = DAWN_ALONG.map((d) => offset(DAWN_START, 340, d, { msl: 4350 }));
/** 26 m to the right of DAWN_RUN and 3 m above it, for a camera in formation */
const DAWN_ESCORT = DAWN_ALONG.map((d) => offset(offset(DAWN_START, 340, d), 70, 26, { msl: 4353 }));

/**
 * A loop above the cloud deck of CLOUD_CLIMB, on its heading, toward the
 * morning sun: in at 180 m/s on a 450 m radius (about 8 g at the bottom),
 * 140 m/s and 3.5 g inverted over the top, 900 m higher, 18 s round
 */
const LOOP = {
  start: offset(CLOUD_PULL, 105, 8500, { msl: 4350 }),
  heading: 105,
  moves: [{ straight: 600 }, { pull: 360, radius: 450 }, { straight: 1500 }],
};
const LOOP_OPTIONS = { speed: 180, energy: 0.75, minSpeed: 120 };
const [, LOOP_PULL, LOOP_END] = moveTimes(LOOP, LOOP_OPTIONS);
const LOOP_TOP = (LOOP_PULL + LOOP_END) / 2;

/**
 * Mount Fuji from the south-west: 400 m above its flank as it steepens (18°
 * then 32° of climb), a half roll at the rim, inverted over the crater
 * pulling down the far side (600 m radius, about 4 g at 155 m/s, 430 m above
 * the summit), upright again along the north-east flank and level at its
 * foot. Crossing a crest inverted keeps the pilot under positive g, where
 * pushing over it at that rate would take −3 g.
 */
const FUJI = at(35.3606, 138.7274);
const FUJI_ORIGIN = [35.36, 138.73];
const FUJI_HEADING = 45;
const FUJI_FIGURE = {
  start: offset(FUJI, FUJI_HEADING + 180, 6000, { msl: 1750 }),
  heading: FUJI_HEADING,
  moves: [
    { straight: 1000 },
    { pull: 18, radius: 1500 },
    { straight: 1480 },
    { pull: 14, radius: 1500 },
    { straight: 2650 },
    { roll: 180, over: 350 },
    { pull: 62, radius: 600 },
    { roll: 180, over: 350 },
    { straight: 3000 },
    { pull: 30, radius: 1200 },
    { straight: 3000 },
  ],
};
const FUJI_OPTIONS = { speed: 230, energy: 0.6, minSpeed: 140 };
const FUJI_TIMES = moveTimes(FUJI_FIGURE, FUJI_OPTIONS);
/** Path times of the half roll at the rim and of the end of the roll back upright */
const FUJI_ROLL = FUJI_TIMES[5];
const FUJI_UPRIGHT = FUJI_TIMES[8];
/** An autumn morning over the bare cone, the sun in the south-east */
const FUJI_MORNING = { dayOfYear: 290, timeOfDay: 9.5 };

/**
 * Mount St Helens from the north: up the breach of its horseshoe crater,
 * 600 m east of its axis, levelling at the height of the rim, then a break
 * turn to the right round the lava dome inside the amphitheatre (600 m
 * radius, about 6 g at 190 m/s, 82° of bank) and out north again
 */
const ST_HELENS_ORIGIN = [46.2, -122.19];
const ST_HELENS_DOME = at(46.1965, -122.1885);
const ST_HELENS_FIGURE = {
  start: offset(offset(ST_HELENS_DOME, 0, 5100), 90, 600, { msl: 1500 }),
  heading: 180,
  moves: [
    { pull: 19, radius: 2000 },
    { straight: 2617 },
    { pull: -19, radius: 3500 },
    { roll: 82, over: 250 },
    { pull: 180, radius: 600 },
    { roll: -82, over: 250 },
    { straight: 3000 },
  ],
};
const ST_HELENS_OPTIONS = { speed: 215, energy: 0.5, minSpeed: 150 };
/** Path time of the roll into the break turn */
const ST_HELENS_ROLL = moveTimes(ST_HELENS_FIGURE, ST_HELENS_OPTIONS)[3];
const ST_HELENS_MORNING = { dayOfYear: 200, timeOfDay: 10.5 };

/**
 * North toward the Rupal face of Nanga Parbat, level at 5,800 m, then, 4 km
 * short of the summit, a pull-up on a 1,000 m radius (about 6 g at 230 m/s)
 * into a 50° climb up the face. The summits of K2 and Gasherbrum IV show the
 * spikes of their elevation data from any distance.
 */
const NANGA = at(35.2375, 74.5892);
const NANGA_ORIGIN = [35.2, 74.59];
const NANGA_FIGURE = {
  start: offset(NANGA, 180, 13000, { msl: 5800 }),
  heading: 0,
  moves: [{ straight: 9000 }, { pull: 50, radius: 1000 }, { straight: 4500 }],
};
const NANGA_OPTIONS = { speed: 230, energy: 0.35, minSpeed: 150 };
const NANGA_PULL = moveTimes(NANGA_FIGURE, NANGA_OPTIONS)[1];
const NANGA_MORNING = { dayOfYear: 260, timeOfDay: 11 };

// ---------------------------------------------------------------------------
// Shots
// ---------------------------------------------------------------------------

export default [
  // ===== Intro: the Rafale at sunrise above the clouds, close up =====
  shot(-8, 3, {
    name: 'i0-dawn-reveal',
    origin: CHAMONIX,
    env: SUNRISE,
    aircraft: { path: DAWN_RUN, speed: 200, core: 0.85, t0: 20 },
    // Close on the nose and the canopy, sliding back along the sunlit side
    camera: {
      type: 'orbit',
      radius: [
        [0, 12],
        [6, 17],
      ],
      azimuth: [
        [0, 158],
        [6, 105],
      ],
      elevation: [
        [0, 2],
        [6, 7],
      ],
      look: [0, 0.5, -2],
      fov: 38,
    },
  }),
  shot(-5, 2, {
    name: 'i1-dawn-wing',
    origin: CHAMONIX,
    env: SUNRISE,
    aircraft: { path: DAWN_RUN, speed: 200, core: 0.85, t0: 30 },
    // From above and behind: the delta wing and its roundels over the valleys and the clouds
    camera: {
      type: 'orbit',
      radius: 20,
      azimuth: [
        [0, 35],
        [4.3, 12],
      ],
      elevation: [
        [0, 38],
        [4.3, 30],
      ],
      look: [0, 0, -3],
      fov: 40,
    },
  }),
  shot(-3, 3, {
    name: 'i2-dawn-burner',
    origin: CHAMONIX,
    env: SUNRISE,
    // The afterburner lights on the last bar of the intro and the aircraft pulls away
    aircraft: {
      path: DAWN_RUN,
      speed: [
        [43.6, 200],
        [48, 290],
      ],
      core: [
        [3.4, 0.85],
        [3.8, 1],
      ],
      reheat: [
        [3.4, 0],
        [3.9, 1],
      ],
      t0: 40,
    },
    // In formation on its right, a little ahead, Mont Blanc behind it
    camera: {
      type: 'path',
      points: DAWN_ESCORT,
      speed: 200,
      t0: 40 - 9 / 200,
      look: 'aircraft',
      fov: [
        [0, 42],
        [6, 34],
      ],
      shake: 0.06,
    },
  }),

  // ===== Drop A: a dive onto the Aletsch glacier, then down the Grand Canyon =====
  // a1, a2, a3: one flight, down to the ice, the break turn at Konkordiaplatz, down the glacier
  shot(0, 4, {
    name: 'a1-aletsch-dive',
    origin: ALETSCH,
    env: ALETSCH_PHOTO,
    aircraft: {
      path: ALETSCH_RUN,
      ...ALETSCH_OPTIONS,
      t0: ALETSCH_A1_T0,
      reheat: [
        [0, 0],
        [2.4, 0],
        [3, 1],
      ],
    },
    // The game's own chase view: it dives with the aircraft and lags its pull-out
    camera: { type: 'game', fov: 70 },
  }),
  shot(4, 2, {
    name: 'a2-aletsch-break',
    origin: ALETSCH,
    env: ALETSCH_PHOTO,
    aircraft: {
      path: ALETSCH_RUN,
      ...ALETSCH_OPTIONS,
      t0: ALETSCH_A2_T0,
      reheat: [
        [0, 0],
        [0.3, 1],
      ],
    },
    // Behind the left wing, banking with the aircraft: the glacier turns into a wall
    camera: { type: 'chase', offset: [-5, 3, 24], look: [0, 0, -40], fov: 60, lag: 0.25, bankFollow: 1, shake: 0.18 },
  }),
  shot(6, 2, {
    name: 'a3-aletsch-glacier',
    origin: ALETSCH,
    env: ALETSCH_PHOTO,
    aircraft: { path: ALETSCH_RUN, ...ALETSCH_OPTIONS, t0: ALETSCH_A2_T0 + 2 * BAR, reheat: 1 },
    // High behind, swinging to its left as it rolls out down the glacier
    camera: {
      type: 'orbit',
      radius: 42,
      azimuth: [
        [0, 25],
        [4.3, -10],
      ],
      elevation: [
        [0, 14],
        [4.3, 9],
      ],
      look: [0, 0, -60],
      fov: 50,
      shake: 0.1,
    },
  }),
  // The canyon from above, as the imagery saw it: its cliffs, seen from the side, are stretched photographs
  shot(8, 2, {
    name: 'c10-canyon-plunge',
    origin: GRAND_CANYON,
    env: CANYON_PHOTO,
    aircraft: { path: CANYON_RUN, speed: 240, smoothing: 300, t0: 34, reheat: 1 },
    camera: {
      type: 'chase',
      offset: [0, 20, 28],
      look: [0, -4, -14],
      fov: 60,
      lag: 0.25,
      bankFollow: 0.2,
      shake: 0.08,
    },
  }),
  // Down the bends of the Colorado, banking from one into the next
  shot(10, 2, {
    name: 'c8-canyon-bends',
    origin: GRAND_CANYON,
    env: CANYON_PHOTO,
    aircraft: { path: CANYON_RUN, ...CANYON_BENDS, t0: 49, reheat: 1 },
    camera: {
      type: 'orbit',
      radius: 55,
      azimuth: [
        [0, 14],
        [4.3, -14],
      ],
      elevation: [
        [0, 56],
        [4.3, 62],
      ],
      look: [0, 0, -10],
      fov: 55,
      shake: 0.08,
    },
  }),
  shot(12, 2, {
    name: 'c9-canyon-head-on',
    origin: GRAND_CANYON,
    env: CANYON_PHOTO,
    aircraft: { path: CANYON_RUN, ...CANYON_BENDS, t0: 53.4, reheat: 1 },
    // Above and ahead of it, looking back down: it comes on over the river
    camera: {
      type: 'orbit',
      radius: [
        [0, 60],
        [4.3, 42],
      ],
      azimuth: [
        [0, 172],
        [4.3, 196],
      ],
      elevation: [
        [0, 50],
        [4.3, 42],
      ],
      fov: 50,
      shake: 0.08,
    },
  }),
  shot(14, 2, {
    name: 'c12-canyon-pull-up',
    origin: GRAND_CANYON,
    env: CANYON_PHOTO,
    aircraft: { path: CANYON_PULL, speed: 240, maxGradient: 3, smoothing: 120, reheat: 1, t0: 5 },
    camera: { type: 'chase', offset: [-3, -4, 30], look: [0, 3, -40], fov: 62, lag: 0.25, bankFollow: 0.3, shake: 0.1 },
  }),

  // ===== Break A: the stratosphere, then down under the cloud deck and up into it =====
  shot(16, 3, {
    name: 'b1-stratosphere',
    origin: CHAMONIX,
    env: STRATOSPHERE,
    aircraft: { path: STRATO_RUN, speed: 450, t0: 30, reheat: 1 },
    camera: {
      type: 'orbit',
      radius: 32,
      azimuth: [
        [0, 75],
        [8, 125],
      ],
      elevation: [
        [0, 6],
        [8, -2],
      ],
      fov: 50,
    },
  }),

  // b3, b4, c13a, c13b: one climb from under the cloud deck, through it, out into the sun
  shot(19, 3, {
    name: 'b3-under-deck',
    origin: CHAMONIX,
    env: CLOUD_CEILING,
    aircraft: { path: CLOUD_CLIMB, ...CLOUD_CLIMB_OPTIONS, t0: 22 },
    camera: { type: 'chase', offset: [6, -4, 30], look: [0, 2, -40], fov: 55, lag: 0.25, bankFollow: 0.3, shake: 0.1 },
  }),
  shot(22, 2, {
    name: 'b4-in-deck',
    origin: CHAMONIX,
    env: CLOUD_CEILING,
    // Twice as fast: the grey inside the deck gives no sense of speed
    speed: 2,
    aircraft: { path: CLOUD_CLIMB, ...CLOUD_CLIMB_OPTIONS, t0: 41, reheat: 1 },
    camera: {
      type: 'chase',
      offset: [2, 1.5, 18],
      look: [0, 1, -40],
      fov: 55,
      lag: 0.15,
      bankFollow: 0.3,
      shake: 0.12,
    },
  }),
  // ===== Drop B: out of the clouds, a loop and a roll above them, Mount Fuji =====
  shot(24, 2, {
    name: 'c13a-cloud-breakout',
    origin: CHAMONIX,
    env: CLOUD_CEILING,
    aircraft: { path: CLOUD_CLIMB, ...CLOUD_CLIMB_OPTIONS, reheat: 1 },
    camera: {
      type: 'fixed',
      at: { pathTime: 51, side: -200, msl: 3300 },
      passAt: 1.2,
      zoom: 0.2,
      zoomMin: 8,
      zoomMax: 50,
      lag: 0.1,
    },
  }),
  shot(26, 2, {
    name: 'c13b-climb-into-sun',
    origin: CHAMONIX,
    env: CLOUD_CEILING,
    aircraft: { path: CLOUD_CLIMB, ...CLOUD_CLIMB_OPTIONS, t0: 52, reheat: 1 },
    camera: { type: 'chase', offset: [-4, 3, 28], look: [0, 1, -60], fov: 55, lag: 0.25, bankFollow: 0.3, shake: 0.1 },
  }),
  // l1, l2, l3: one loop above the cloud deck, up into the morning sun
  shot(28, 2, {
    name: 'l1-loop-pull',
    origin: CHAMONIX,
    env: CLOUD_CEILING,
    aircraft: { figure: LOOP, ...LOOP_OPTIONS, t0: LOOP_PULL - 0.7, reheat: 1 },
    // The game's chase view: the horizon drops away as it pulls up
    camera: { type: 'game', fov: 70 },
  }),
  shot(30, 2, {
    name: 'l2-loop-top',
    origin: CHAMONIX,
    env: CLOUD_CEILING,
    aircraft: { figure: LOOP, ...LOOP_OPTIONS, t0: LOOP_TOP - BAR, reheat: 1 },
    // Ahead of the aircraft, riding its frame: inverted over the top, the sea of clouds above it
    camera: {
      type: 'orbit',
      radius: 24,
      azimuth: [
        [0, 205],
        [4.3, 160],
      ],
      elevation: [
        [0, 16],
        [4.3, 22],
      ],
      fov: 50,
    },
  }),
  shot(32, 2, {
    name: 'l3-loop-exit',
    origin: CHAMONIX,
    env: CLOUD_CEILING,
    aircraft: { figure: LOOP, ...LOOP_OPTIONS, t0: LOOP_END - 2 * BAR + 0.4, reheat: 1 },
    // Down the back of the loop toward the clouds, and the pull-out just above them
    camera: { type: 'chase', offset: [-4, 4, 26], look: [0, 1, -40], fov: 60, lag: 0.3, shake: 0.12 },
  }),
  // A slight pull-up, the roll (360° in 2.8 s), then the wings overshoot level and settle
  shot(34, 3, {
    name: 'c3-aileron-roll',
    origin: CHAMONIX,
    env: CLOUDS_LOW_SUN,
    aircraft: {
      path: CLOUDS_WEST,
      speed: 240,
      t0: 14,
      pitch: [
        [0.3, 0],
        [1, 2.5],
        [3.4, 0],
        [4.1, 0.6],
        [4.8, 0],
      ],
      roll: [
        [1, 0],
        [3.8, 366],
        [4.3, 359],
        [4.8, 360],
      ],
    },
    camera: { type: 'chase', offset: [-10, 4, 16], look: [0, 0, -4], fov: 42, lag: 0.1, bankFollow: 0, shake: 0.1 },
  }),
  // fj1, fj2, fj3: one flight up the south-west flank of Mount Fuji, inverted over its crater, down the far side
  shot(37, 2, {
    name: 'fj1-fuji-flank',
    origin: FUJI_ORIGIN,
    env: FUJI_MORNING,
    aircraft: { figure: FUJI_FIGURE, ...FUJI_OPTIONS, t0: FUJI_ROLL - 2 * BAR - 0.2, reheat: 1 },
    // Above and behind, looking down its climb: the red flank below, the rim ahead
    camera: {
      type: 'chase',
      offset: [
        [0, [7, 11, 34]],
        [4.3, [3, 8, 26]],
      ],
      look: [0, -16, -60],
      fov: 58,
      lag: 0.2,
      shake: 0.1,
    },
  }),
  shot(39, 3, {
    name: 'fj2-fuji-crater',
    origin: FUJI_ORIGIN,
    env: FUJI_MORNING,
    aircraft: { figure: FUJI_FIGURE, ...FUJI_OPTIONS, t0: FUJI_ROLL - 0.4, reheat: 1 },
    // Behind and above, rising as it rolls inverted: its belly up, the crater opening below
    camera: {
      type: 'orbit',
      world: true,
      radius: [
        [0, 30],
        [6, 46],
      ],
      azimuth: [
        [0, 25],
        [6, -18],
      ],
      elevation: [
        [0, 38],
        [6, 64],
      ],
      look: [0, 0, -6],
      fov: 52,
      shake: 0.08,
    },
  }),
  shot(42, 2, {
    name: 'fj3-fuji-descent',
    origin: FUJI_ORIGIN,
    env: FUJI_MORNING,
    aircraft: { figure: FUJI_FIGURE, ...FUJI_OPTIONS, t0: FUJI_UPRIGHT + 0.3, reheat: 1 },
    // Ahead of it and above its line, looking back: the summit it has just crossed behind it
    camera: {
      type: 'chase',
      offset: [
        [0, [-8, 8, -34]],
        [4.3, [-13, 10, -24]],
      ],
      look: [0, -1, 0],
      fov: 48,
      lag: 0.08,
      shake: 0.1,
    },
  }),

  // h1, h2: one flight into the crater of Mount St Helens and round its dome
  shot(44, 2, {
    name: 'h1-st-helens-breach',
    origin: ST_HELENS_ORIGIN,
    env: ST_HELENS_MORNING,
    aircraft: { figure: ST_HELENS_FIGURE, ...ST_HELENS_OPTIONS, t0: ST_HELENS_ROLL - 2 * BAR, reheat: 1 },
    camera: { type: 'chase', offset: [6, 9, 32], look: [0, -8, -60], fov: 58, lag: 0.2, shake: 0.1 },
  }),
  shot(46, 2, {
    name: 'h2-st-helens-break',
    origin: ST_HELENS_ORIGIN,
    env: ST_HELENS_MORNING,
    aircraft: { figure: ST_HELENS_FIGURE, ...ST_HELENS_OPTIONS, t0: ST_HELENS_ROLL - 0.3, reheat: 1 },
    // Above and behind, outside the turn: its back toward the camera, the dome and the crater floor beyond
    camera: {
      type: 'orbit',
      world: true,
      radius: 32,
      azimuth: [
        [0, -15],
        [4.3, -50],
      ],
      elevation: [
        [0, 42],
        [4.3, 55],
      ],
      look: [0, 0, -4],
      fov: 55,
      shake: 0.1,
    },
  }),
  // ===== Break B: sunset over the Grand Canyon, afterglow above the Alps =====
  shot(48, 5, {
    name: 'd1-sunset-crossing',
    origin: GRAND_CANYON,
    env: CANYON_SUNSET,
    // Past the sun's disc the afterburner lights and the aircraft speeds away, out of frame as the shot ends
    aircraft: {
      path: sunCrossing(CANYON_SUN_CAMERA, CANYON_SUNSET, 800),
      // Path time: it passes in front of the sun at 17.5 s
      speed: [
        [17.7, 200],
        [21.7, 240],
      ],
      core: 0.85,
      reheat: [
        [4.6, 0],
        [5.1, 1],
      ],
    },
    camera: {
      type: 'fixed',
      at: CANYON_SUN_CAMERA,
      passAt: 4.4,
      fov: 9,
      lag: 0.25,
      // Falls behind the aircraft once past the sun: it slips out on the right as the shot ends
      release: 4.8,
      releaseTime: 1.5,
      follow: 0.82,
    },
  }),
  shot(53, 3, {
    name: 'e1-afterglow-orbit',
    origin: CHAMONIX,
    env: AFTERGLOW,
    aircraft: { path: SUMMIT_CRUISE, speed: 210, core: 0.85, t0: 10 },
    camera: {
      type: 'orbit',
      radius: 30,
      azimuth: [
        [0, 150],
        [4.3, 185],
      ],
      elevation: [
        [0, 3],
        [4.3, 6],
      ],
      fov: 45,
    },
  }),

  // ===== Build: blue hour, moonrise, the full moon =====
  shot(56, 2, {
    name: 'e3-afterburner',
    origin: CHAMONIX,
    env: BLUE_HOUR,
    aircraft: { path: CLOUDS_WEST, speed: 230, reheat: 1, t0: 8 },
    camera: { type: 'chase', offset: [1.5, -2.2, 15], look: [0, 0.5, -30], fov: 52, lag: 0.1, shake: 0.12 },
  }),
  shot(58, 2, {
    name: 'e6-moonrise',
    origin: CHAMONIX,
    env: MOONRISE,
    // Flying away 12° off the line of sight, it drifts across the disc at 1.3°/s;
    // 2 km away, seen from behind, its silhouette (0.31°) fits inside the moon's disc (0.53°)
    aircraft: {
      path: moonCrossing(MOONRISE_CAMERA, MOONRISE, 2000, 12, [-1500, -1000, 0, 1500, 3500]),
      speed: 220,
      core: 0.85,
      // On the moon's centre at 1.9 s: the path's closest point to the camera is its start, not the crossing
      t0: 1500 / 220 - 1.9,
    },
    // Telephoto: follows the aircraft as the moon slides in, then stops on the
    // moon as it crosses it, Mont Blanc's summit at the bottom
    camera: {
      type: 'fixed',
      at: MOONRISE_CAMERA,
      fov: 4.5,
      lag: 0,
      release: 1.9,
      releaseTime: 0.5,
      follow: 0,
    },
  }),
  shot(60, 1, {
    name: 'e4-strobe-side',
    origin: CHAMONIX,
    env: MOONLIGHT,
    aircraft: { path: CLOUDS_WEST, speed: 230, reheat: 1, t0: 16 },
    camera: {
      type: 'chase',
      offset: [
        [0, [-16, 3, 8]],
        [2.4, [-14, 3, -2]],
      ],
      look: [0, -1, 0],
      fov: 50,
      lag: 0.05,
      bankFollow: 0.5,
      shake: 0.12,
    },
  }),
  shot(61, 1, {
    name: 'e5-strobe-front',
    origin: CHAMONIX,
    env: MOONLIGHT,
    aircraft: { path: CLOUDS_WEST, speed: 230, reheat: 1, t0: 22 },
    camera: {
      type: 'chase',
      offset: [
        [0, [-3, 1, -30]],
        [2.4, [-2, 0.5, -18]],
      ],
      look: [0, 0, 0],
      fov: 50,
      lag: 0.05,
      shake: 0.12,
    },
  }),
  shot(62, 2, {
    name: 'e7-moonlight',
    origin: CHAMONIX,
    env: MOONLIGHT,
    // Just past the camera on afterburner, lights on, flying away toward the moonlit summit
    aircraft: { path: MOONLIT_RUN, speed: 230, reheat: 1, core: 0.85 },
    camera: {
      type: 'fixed',
      at: MOONLIT_CAMERA,
      // Already 70 m past it as the shot starts: the camera has turned to face the summit
      passAt: -0.3,
      // Keeps the aircraft's size as it flies away: the frame tightens on Mont Blanc
      zoom: 0.12,
      zoomMin: 8,
      zoomMax: 60,
      lag: 0.1,
      shake: 0.1,
    },
  }),

  // ===== Drop C: sunrise, the Himalaya, the Karakoram, the summit of Mont Blanc =====
  shot(64, 4, {
    name: 'f1-sunrise-climb',
    origin: CHAMONIX,
    env: SUNRISE_DECK,
    aircraft: { path: SUNRISE_CLIMB, speed: 250, maxGradient: 1.2, smoothing: 150, reheat: 1, t0: 13.3 },
    camera: { type: 'chase', offset: [-3, 3, 26], look: [0, 3, -60], fov: 58, lag: 0.25, bankFollow: 0.3, shake: 0.12 },
  }),
  shot(68, 2, {
    name: 'f13-everest-sunrise',
    origin: EVEREST,
    env: EVEREST_SUNRISE,
    // Across the sun's disc 2.5 km away, as it clears the ridge beside the summit
    aircraft: { path: sunCrossing(EVEREST_SUN_CAMERA, EVEREST_SUNRISE, 2500), speed: 230, core: 0.85 },
    camera: {
      type: 'fixed',
      at: EVEREST_SUN_CAMERA,
      passAt: 2.4,
      fov: 9,
      lag: 0.1,
      // Stops on the sun and the summit as the aircraft crosses it, which slips out of frame
      release: 2.4,
      releaseTime: 0.5,
      follow: 0,
    },
  }),
  shot(70, 2, {
    name: 'f2-everest-pass',
    origin: EVEREST,
    env: HIMALAYA,
    aircraft: { path: EVEREST_PASS, speed: 240, t0: 8 },
    camera: {
      type: 'orbit',
      radius: 34,
      azimuth: [
        [0, 110],
        [4.3, 160],
      ],
      elevation: [
        [0, 8],
        [4.3, 3],
      ],
      fov: 50,
    },
  }),
  shot(72, 2, {
    name: 'f3-everest-summit',
    origin: EVEREST,
    env: HIMALAYA,
    aircraft: { path: EVEREST_PASS.map((p) => ({ ...p, msl: 9050 })), speed: 240, reheat: 1, t0: 4 },
    camera: { type: 'chase', offset: [6, 3, 30], look: [0, 14, -220], fov: 58, lag: 0.2, bankFollow: 0.3, shake: 0.1 },
  }),
  shot(74, 2, {
    name: 'f14-ama-dablam-orbit',
    origin: EVEREST,
    env: HIMALAYA,
    // Abeam of Ama Dablam 1.8 s in
    aircraft: { path: AMA_DABLAM_RUN, speed: 240, reheat: 1, t0: 4000 / 240 - 1.8 },
    // From the front-left to the left side, the pyramid sliding behind the jet
    // (f2 swings round the right, the other way)
    camera: {
      type: 'orbit',
      radius: 40,
      azimuth: [
        [0, -140],
        [4.3, -100],
      ],
      elevation: [
        [0, -4],
        [4.3, -8],
      ],
      look: [0, 4, 0],
      fov: 42,
    },
  }),
  // n1, n2: one flight toward the Rupal face of Nanga Parbat and up it
  shot(76, 2, {
    name: 'n1-nanga-approach',
    origin: NANGA_ORIGIN,
    env: NANGA_MORNING,
    aircraft: { figure: NANGA_FIGURE, ...NANGA_OPTIONS, t0: 20, reheat: 1 },
    camera: { type: 'chase', offset: [5, 4, 30], look: [0, 6, -80], fov: 52, lag: 0.2, shake: 0.1 },
  }),
  shot(78, 2, {
    name: 'n2-nanga-climb',
    origin: NANGA_ORIGIN,
    env: NANGA_MORNING,
    aircraft: { figure: NANGA_FIGURE, ...NANGA_OPTIONS, t0: NANGA_PULL - 0.4, reheat: 1 },
    // Behind and above its back: it pulls up along the face, which runs below it
    camera: { type: 'chase', offset: [4, 12, 26], look: [0, -4, -60], fov: 58, lag: 0.3, shake: 0.12 },
  }),
  // f10, f11, f12: one flight past the summit of Mont Blanc and up to the vertical
  shot(80, 2, {
    name: 'f10-summit-run',
    origin: CHAMONIX,
    env: CHAMONIX_PHOTO,
    aircraft: { path: SUMMIT_CLIMB, ...SUMMIT_OPTIONS, t0: SUMMIT_TIME - BAR },
    // Ahead of it, sliding from its left to its nose: it comes on, the Italian side behind it
    camera: {
      type: 'chase',
      offset: [
        [0, [-16, 3, -30]],
        [4.3, [-5, 2, -40]],
      ],
      look: [0, 0, 0],
      fov: 45,
      lag: 0.05,
      bankFollow: 0.3,
      shake: 0.1,
    },
  }),
  shot(82, 2, {
    name: 'f11-summit-pull-up',
    origin: CHAMONIX,
    env: CHAMONIX_PHOTO,
    aircraft: {
      path: SUMMIT_CLIMB,
      ...SUMMIT_OPTIONS,
      t0: SUMMIT_TIME + BAR,
      reheat: [
        [0, 0],
        [0.6, 1],
      ],
    },
    camera: { type: 'chase', offset: [5, 3, 28], look: [0, -2, -90], fov: 58, lag: 0.2, bankFollow: 0.4, shake: 0.1 },
  }),
  shot(84, 4, {
    name: 'f12-summit-vertical',
    origin: CHAMONIX,
    env: CHAMONIX_PHOTO,
    aircraft: {
      path: SUMMIT_CLIMB,
      ...SUMMIT_OPTIONS,
      reheat: 1,
      t0: SUMMIT_TIME + 3 * BAR,
      // A slow roll on the way up
      roll: [
        [3.2, 0],
        [7.6, 360],
      ],
    },
    // Behind and below the aircraft, aimed 12° up between it and the horizon
    // (the orbit's frame pitches with the climb: from 35 to 60° of climb, 25°
    // above its axis is 10 to 35° below the aircraft): the climbing aircraft
    // high in the frame, the horizon of the Alps low
    camera: {
      type: 'orbit',
      radius: 40,
      azimuth: [
        [0, -12],
        [8.9, 14],
      ],
      elevation: 25,
      look: [0, -8, 14],
      fov: 62,
      shake: 0.1,
    },
  }),

  // ===== Outro: departure, back to orbit =====
  shot(88, 4, {
    name: 'g1-departure',
    origin: CHAMONIX,
    env: MORNING_CLOUDS,
    aircraft: {
      path: DEPARTURE,
      speed: 230,
      t0: 6,
      // The afterburner lights while the camera is still close behind
      core: [
        [1.2, 0.9],
        [1.6, 1],
      ],
      reheat: [
        [1.2, 0],
        [1.6, 1],
      ],
    },
    camera: {
      type: 'chase',
      offset: [
        [0, [4, 3, 30]],
        [8, [10, 14, 230]],
      ],
      look: [0, 2, -40],
      fov: 42,
      lag: 0.3,
      bankFollow: 0.2,
    },
  }),
  shot(92, 6, {
    name: 'g2-back-to-orbit',
    origin: CHAMONIX,
    env: SPACE,
    camera: {
      type: 'path',
      points: [at(45.72, 6.7, { msl: 9000 }), at(45.6, 6.55, { msl: 20000 }), at(45.45, 6.38, { msl: 38000 })],
      speed: 3000,
      maxGradient: 20,
      look: { ...MONT_BLANC, msl: 4000 },
      fov: 45,
    },
  }),
];
