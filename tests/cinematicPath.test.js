import { test } from 'node:test';
import assert from 'node:assert/strict';
import FlightPath from '../js/cinematic/FlightPath.js';
import BankProfile from '../js/cinematic/BankProfile.js';

const DEG = Math.PI / 180;
const flat = () => 0;

/** A ridge across the track: `height` m high, 1 km wide at its foot, at x = 6 km */
const ridge = (height) => (x) => height * Math.max(0, 1 - Math.abs(x - 6000) / 500);

/** Points along x every `spacing` m, swinging `swing` m from side to side */
function zigzag(count, spacing, swing, extra) {
  return Array.from({ length: count }, (_, i) => ({ x: i * spacing, z: i % 2 ? swing : -swing, ...extra }));
}

/** Banks read every 1/60 s over the path */
function banks(path, profile) {
  const out = [];
  for (let t = 0; t <= path.duration; t += 1 / 60) out.push(profile.at(t));
  return out;
}

test('a zigzag is smoothed into turns of no more than the sideways load limit', () => {
  const path = new FlightPath(zigzag(8, 1500, 400, { msl: 1000 }), flat, { speed: 240, turnLimit: 2 });
  assert.ok(path.loads.turn <= 2.05, `turns at ${path.loads.turn.toFixed(2)} g`);
});

test('a ridge is crossed within the vertical load limits and above the ground', () => {
  const ground = ridge(600);
  const points = [0, 3000, 6000, 9000, 12000].map((x) => ({ x, z: 0, agl: 80 }));
  const path = new FlightPath(points, ground, { speed: 240, maxGradient: 0.6 });
  const [low, high] = path.loads.vertical;
  assert.ok(low >= -1.55 && high <= 6.05, `loads ${low.toFixed(2)} to ${high.toFixed(2)} g`);
  for (let s = 0; s < path.length; s += 20) {
    const p = path.positionAtDistance(s);
    assert.ok(p.y - ground(p.x, p.z) >= 15, `${(p.y - ground(p.x, p.z)).toFixed(0)} m above the ground at ${s} m`);
  }
});

test('straight and level flight has no bank', () => {
  const path = new FlightPath(
    [
      { x: 0, z: 0, msl: 1000 },
      { x: 20000, z: 0, msl: 1000 },
    ],
    flat,
    { speed: 240 },
  );
  const profile = new BankProfile(path);
  for (const bank of banks(path, profile)) assert.ok(Math.abs(bank) < 0.1 * DEG);
});

test('a steady turn is banked as a level turn', () => {
  const radius = 4000;
  const points = Array.from({ length: 13 }, (_, i) => {
    const a = (i / 12) * Math.PI;
    return { x: radius * Math.sin(a), z: radius * (1 - Math.cos(a)), msl: 1000 };
  });
  const path = new FlightPath(points, flat, { speed: 200 });
  const bank = Math.abs(new BankProfile(path).at(path.duration / 2));
  const expected = Math.atan((200 * 200) / (9.81 * radius));
  assert.ok(Math.abs(bank - expected) < 3 * DEG, `${(bank / DEG).toFixed(1)}° for ${(expected / DEG).toFixed(1)}°`);
});

test('the bank stays below its limit and rolls no faster than the roll rate', () => {
  const path = new FlightPath(zigzag(8, 1500, 400, { msl: 1000 }), flat, { speed: 240, turnLimit: 4 });
  const series = banks(path, new BankProfile(path, { maxBank: 50, rollRate: 90 }));
  for (let i = 1; i < series.length; i++) {
    assert.ok(Math.abs(series[i]) <= 50 * DEG + 1e-6);
    assert.ok(Math.abs(series[i] - series[i - 1]) * 60 <= 90 * DEG * 1.01);
  }
});

test('pushing over a ridge no longer tips the aircraft on its side', () => {
  const ground = ridge(600);
  const points = [0, 3000, 6000, 9000, 12000].map((x, i) => ({ x, z: i === 2 ? 150 : 0, agl: 80 }));
  const path = new FlightPath(points, ground, { speed: 240, maxGradient: 0.6 });
  for (const bank of banks(path, new BankProfile(path))) assert.ok(Math.abs(bank) < 30 * DEG);
});

test('allowed to, the aircraft rolls inverted over a ridge and back upright the same way round', () => {
  const ground = ridge(600);
  const points = [0, 3000, 6000, 9000, 12000].map((x) => ({ x, z: 0, agl: 80 }));
  const path = new FlightPath(points, ground, { speed: 200, maxGradient: 0.8, minLoad: -3 });
  const series = banks(path, new BankProfile(path, { invert: true, rollRate: 150 }));
  const furthest = Math.max(...series.map(Math.abs));
  assert.ok(furthest > 150 * DEG, `rolled to ${(furthest / DEG).toFixed(0)}°`);
  const last = series[series.length - 1];
  assert.ok(Math.abs(Math.abs(last) - 2 * Math.PI) < 10 * DEG, `ended at ${(last / DEG).toFixed(0)}°`);
});
