import { test } from 'node:test';
import assert from 'node:assert/strict';
import FigurePath from '../js/cinematic/FigurePath.js';
import CinematicDirector from '../js/cinematic/CinematicDirector.js';

const R = 6371000;
const DEG = Math.PI / 180;
const START = { x: 0, z: 0, msl: 4500 };
const flat = () => 0;

test('a loop comes back level on its heading, at its height, inverted over the top', () => {
  const radius = 600;
  const path = new FigurePath(START, 90, [{ straight: 400 }, { pull: 360, radius }, { straight: 400 }], flat, {
    speed: 200,
  });
  const end = path.positionAt(path.duration);
  assert.ok(Math.abs(end.y - START.msl) < 2, `ends at ${end.y.toFixed(1)} m`);
  assert.ok(Math.abs(end.z) < 1e-6, 'stays in its vertical plane');
  assert.ok(path.upAt(path.duration).y > 0.999);
  // Highest point: inverted, about a diameter above the entry
  let top = { y: -Infinity };
  for (let t = 0; t < path.duration; t += 0.05) {
    const p = path.positionAt(t);
    if (p.y > top.y) top = { y: p.y, t };
  }
  assert.ok(Math.abs(top.y - START.msl - 2 * radius) < 0.1 * radius, `top ${Math.round(top.y - START.msl)} m above`);
  assert.ok(path.upAt(top.t).y < -0.99);
});

test('an Immelmann ends upright on the opposite heading, a split-S below its start', () => {
  const up = new FigurePath(
    START,
    0,
    [
      { pull: 180, radius: 500 },
      { roll: 180, over: 300 },
    ],
    flat,
    { speed: 200 },
  );
  const a = up.positionAt(up.duration - 0.5);
  const b = up.positionAt(up.duration);
  assert.ok(b.z - a.z > 90, 'flies south after a start to the north');
  assert.ok(up.upAt(up.duration).y > 0.999);
  assert.ok(b.y - START.msl > 900);

  const down = new FigurePath(
    START,
    0,
    [
      { roll: 180, over: 300 },
      { pull: 180, radius: 500 },
    ],
    flat,
    { speed: 200 },
  );
  const end = down.positionAt(down.duration);
  assert.ok(START.msl - end.y > 900);
  assert.ok(down.upAt(down.duration).y > 0.999);
});

test('a banked pull turns without climbing', () => {
  const path = new FigurePath(
    START,
    0,
    [
      { roll: 90, over: 200 },
      { pull: 90, radius: 500 },
      { roll: -90, over: 200 },
    ],
    flat,
  );
  const a = path.positionAt(path.duration - 0.5);
  const b = path.positionAt(path.duration);
  assert.ok(Math.abs(b.y - START.msl) < 1);
  assert.ok(b.x - a.x > 90, 'a right turn from north ends heading east');
  assert.ok(path.upAt(path.duration).y > 0.999);
});

test('the load is the pull plus the weight carried, and the speed follows the height', () => {
  const radius = 600;
  const speed = 200;
  const path = new FigurePath(START, 0, [{ straight: 300 }, { pull: 360, radius }], flat, { speed, energy: 1 });
  // Bottom of the loop: v²/(r g) + 1
  const expected = (speed * speed) / (radius * 9.81) + 1;
  assert.ok(Math.abs(path.loads.vertical[1] - expected) < 0.15, `${path.loads.vertical[1].toFixed(2)} g`);
  let top = { y: -Infinity };
  for (let t = 0; t < path.duration; t += 0.05) {
    const p = path.positionAt(t);
    if (p.y > top.y) top = { y: p.y, t };
  }
  const slower = Math.sqrt(speed * speed - 2 * 9.81 * (top.y - START.msl));
  assert.ok(Math.abs(path.speedAt(top.t) - slower) < 2, `${path.speedAt(top.t).toFixed(0)} m/s over the top`);
});

test('the director flies the aircraft through a loop, inverted over the top', async () => {
  const [lat0, lon0] = [45, 6];
  const director = new CinematicDirector({
    geoToWorld: (lat, lon) => ({ x: (lon - lon0) * DEG * R * Math.cos(lat0 * DEG), z: -(lat - lat0) * DEG * R }),
    worldToGeo: (x, z) => ({ lat: lat0 - z / R / DEG, lon: lon0 + x / (R * Math.cos(lat0 * DEG)) / DEG }),
    getGroundElevation: () => 0,
    groundHeight: () => 0,
  });
  director._groundSampler = async () => () => 0;
  await director.prepare({
    duration: 20,
    aircraft: {
      figure: {
        start: { lat: 45, lon: 6, msl: 4500 },
        heading: 90,
        moves: [{ straight: 400 }, { pull: 360, radius: 600 }],
      },
      speed: 200,
      energy: 0.75,
    },
    camera: { type: 'game' },
  });
  let highest = { y: -Infinity };
  for (let t = 0; t < 20; t += 0.1) {
    const { position } = director.update(t).aircraft;
    if (position.y > highest.y) highest = { y: position.y, t };
  }
  const { aircraft, camera } = director.update(highest.t);
  // World height of the airframe's top axis
  const { x, z } = aircraft.quaternion;
  const upY = 1 - 2 * (x * x + z * z);
  assert.ok(upY < -0.9, 'the aircraft is on its back');
  assert.ok(Number.isFinite(camera.position.y));
});
