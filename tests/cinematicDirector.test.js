import { test } from 'node:test';
import assert from 'node:assert/strict';
import CinematicDirector from '../js/cinematic/CinematicDirector.js';

const R = 6371000;
const DEG = Math.PI / 180;

/** Flat terrain at 0 m around a centre, in the world frame of the terrain manager (x east, z south) */
function flatTerrain([lat0, lon0]) {
  return {
    geoToWorld: (lat, lon) => ({ x: (lon - lon0) * DEG * R * Math.cos(lat0 * DEG), z: -(lat - lat0) * DEG * R }),
    worldToGeo: (x, z) => ({ lat: lat0 - z / R / DEG, lon: lon0 + x / (R * Math.cos(lat0 * DEG)) / DEG }),
    getGroundElevation: () => 0,
    groundHeight: () => 0,
  };
}

/** A director playing a straight level run eastwards at 240 m/s, with the given aircraft options */
async function straightRun(aircraft) {
  const director = new CinematicDirector(flatTerrain([45, 6]));
  director._groundSampler = async () => () => 0;
  await director.prepare({
    duration: 6,
    aircraft: {
      path: [6, 6.1, 6.2, 6.3].map((lon) => ({ lat: 45, lon, msl: 3000 })),
      speed: 240,
      t0: 10,
      ...aircraft,
    },
    camera: { type: 'chase', offset: [0, 2, 20] },
  });
  return director;
}

test('an extra climb angle raises the aircraft by the height it climbs', async () => {
  const level = await straightRun({});
  const climbing = await straightRun({
    pitch: [
      [1, 0],
      [2, 3],
      [3, 3],
      [4, 0],
    ],
  });
  const rise = (t) => climbing.update(t).aircraft.position.y - level.update(t).aircraft.position.y;
  assert.ok(Math.abs(rise(1)) < 1e-6);
  // Half a second ramping up, one at 3°, half ramping down: two seconds at 3° in all
  const expected = 2 * 240 * Math.tan(3 * DEG);
  assert.ok(Math.abs(rise(5) - expected) < 0.5, `rose ${rise(5).toFixed(1)} m, ${expected.toFixed(1)} expected`);
  assert.ok(climbing.update(2.5).aircraft.pitch > 2.9 * DEG);
});

test('the roll command leads the roll and checks it before it stops', async () => {
  const director = await straightRun({
    roll: [
      [1, 0],
      [3, 360],
    ],
  });
  const command = (t) => director.update(t).aircraft.model.surfaces.roll;
  // Elevons deflected as the roll starts, before the aircraft has banked
  assert.ok(Math.abs(command(1.02)) > 0.1, `command ${command(1.02).toFixed(2)} as the roll starts`);
  // Within the elevons' range at the roll's top rate, not held at full throw
  assert.ok(Math.abs(command(2)) < 0.9, `command ${command(2).toFixed(2)} at the top rate`);
  // Reversed while the aircraft still rolls, to stop it
  assert.ok(Math.sign(command(2.95)) === -Math.sign(command(1.5)), 'no check before the roll stops');
  assert.ok(Math.abs(command(4)) < 0.01);
});
