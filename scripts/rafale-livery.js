// Builds the Rafale in the Armée de l'Air livery, written as
// assets/models/rafale/ada/Rafale.gltf with its textures: the airframe in a
// plain grey paint, its joints and rivets drawn from a panel map traced off
// drawings (assets/models/rafale/ada/source/panels.json), its markings, each
// panel its own tone and the weathering of the whole; the stores, landing gear
// and cockpit from the model's former texture. Every part is unwrapped to
// texels of its own, on which colour, roughness and relief are baked.
//
// The model: x span, positive on the left wing, y up, z forward, in metres.
//
// Usage: npm run livery:build
import { Buffer } from 'node:buffer';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { readGltf } from './livery/gltf.js';
import { decodePng, encodePng, createImage, sampleBilinear } from './livery/images.js';
import { rasterTriangle, dilate, noise3, normalsFromHeight, nearStroke } from './livery/bake.js';
import { unwrap } from './livery/unwrap.js';
import { GRID_METRES, VIEWS, panelMap, toGrid } from './livery/panel-map.js';
import { paintMarkings } from './livery/markings.js';

const MODEL = 'assets/models/rafale/Rafale.gltf';
const FORMER_TEXTURE = 'assets/models/rafale/Rafale_texture.png';
/** Panel lines in model metres (see scripts/livery/trace-panels.js), and how far from them (m) the bake looks */
const PANEL_MAP = 'assets/models/rafale/ada/source/panels.json';
const PANEL_REACH = 0.04;
const OUT = 'assets/models/rafale/ada';

/** Intakes' lips (z) and the depth over which their ducts darken (m) */
const INTAKE_LIP = 2.62;
const DUCT_DEPTH = 1.6;
/** The airframe's grey (sRGB), a touch blue as on the aircraft */
const PAINT = [138, 141, 146];
/** Tyre rubber and wheel hubs (sRGB) */
const RUBBER = [34, 34, 36];
const HUB = [150, 153, 157];
/** Semi-matt paint */
const ROUGHNESS = 0.55;
/**
 * Bakes: the airframe, then the stores, landing gear and cockpit, each on its
 * own texture of `size` texels square with its unique texture coordinates;
 * `weathering` scales the airframe's weathering on it
 */
const AIRFRAME = /^(Fuselage|Tail|Rudder|Kanard.|Slat.|Flap.|Eleron.|Canopy(Front|Rear)|Doors.*|FuelIntake|Hook.*)$/;
const BAKES = [
  { name: 'airframe', label: 'Paint', nodes: AIRFRAME, size: 4096, material: 0, weathering: 1 },
  {
    name: 'stores',
    label: 'Stores',
    nodes: { test: (name) => !AIRFRAME.test(name) },
    size: 2048,
    material: 2,
    weathering: 0.5,
  },
];
/** Texels between the charts, grown over by their own colour */
const BAKE_PADDING = 6;
/** Panels: enclosed by the panel map's lines, at least `minArea` texels of its grid */
const PANELS = { threshold: 0.5, minArea: 40 };
/** Each panel's tone (± share of the paint) and roughness (±) */
const PANEL_TONE = 0.07;
const PANEL_ROUGHNESS = 0.06;
/** Panels of each view numbered apart */
const VIEW_LABELS = { side: 1e5, plan: 2e5, bottom: 3e5 };
/**
 * Seams as drawn by the bake, in metres: `width` wide, darkening the paint by
 * `dark`, sunk `depth`; a row of rivets on one side, `offset` from the seam,
 * every `pitch`, `radius` across, darkening by `dark` and raised `height`.
 * Both a little larger than life, to be seen at the texture's 5 mm a texel
 */
const SEAM = { width: 0.003, dark: 0.6, depth: 0.0006 };
const RIVET = { offset: 0.011, pitch: 0.026, radius: 0.0024, dark: 0.3, height: 0.00035 };
/**
 * Weathering, as shares of the paint: mottling over metres, grime streaks
 * behind the joints (darkest), grime toward the nozzles; the streaks fade over
 * up to `streakLength` m, and slope `streakSlope` m down a metre aft on the sides
 */
const WEATHERING = { mottle: 0.05, streak: 0.09, aft: 0.08, streakLength: 0.5, streakSlope: 0.15 };

/** Whether a face looks down within 45° of the vertical */
const facesDown = (n) => -n[1] >= Math.abs(n[0]);

const { json, primitives } = readGltf(MODEL);
const former = decodePng(readFileSync(FORMER_TEXTURE));

// --- Intake ducts: the faces inside them, found as those that see the airframe
// all round (rays cast over their hemisphere nearly all hit it) ---
const ducts = (() => {
  const inBox = (c, [x0, x1], [y0, y1], [z0, z1]) =>
    Math.abs(c[0]) >= x0 && Math.abs(c[0]) <= x1 && c[1] >= y0 && c[1] <= y1 && c[2] >= z0 && c[2] <= z1;
  const fuselage = primitives.find((p) => p.node === 'Fuselage');
  const { position: P, normal: N, index: I } = fuselage;
  const tri = (t) => [0, 1, 2].map((k) => [P[I[t + k] * 3], P[I[t + k] * 3 + 1], P[I[t + k] * 3 + 2]]);
  const occluders = [];
  const candidates = [];
  for (let t = 0; t < I.length; t += 3) {
    const v = tri(t);
    const c = [0, 1, 2].map((k) => (v[0][k] + v[1][k] + v[2][k]) / 3);
    if (inBox(c, [0.2, 2.0], [0.7, 2.5], [-1.5, 3.6])) occluders.push(v);
    if (inBox(c, [0.6, 1.5], [0.95, 1.95], [-1.0, INTAKE_LIP + 0.1])) candidates.push([t, c]);
  }
  // Cosine-weighted directions about +z, turned onto each face's normal
  const dirs = [];
  for (let i = 0; i < 16; i++) {
    const r = Math.sqrt((i + 0.5) / 16);
    const a = i * 2.39996;
    dirs.push([r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)]);
  }
  const inside = new Set();
  for (const [t, c] of candidates) {
    const n = [0, 1, 2].map((k) => N[I[t] * 3 + k] + N[I[t + 1] * 3 + k] + N[I[t + 2] * 3 + k]);
    const len = Math.hypot(...n);
    const w = n.map((x) => x / len);
    const a = Math.abs(w[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const u = normalize(cross(a, w));
    const b = cross(w, u);
    let hits = 0;
    for (const d of dirs) {
      const dir = [0, 1, 2].map((k) => u[k] * d[0] + b[k] * d[1] + w[k] * d[2]);
      const origin = c.map((x, k) => x + w[k] * 0.01);
      if (occluders.some((v) => rayHits(origin, dir, v, 2.5))) hits++;
    }
    if (hits >= 14) inside.add(t);
  }
  console.log(`intake ducts: ${inside.size} faces of ${candidates.length} near the intakes`);
  return inside;
})();

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalize(v) {
  const l = Math.hypot(...v);
  return v.map((x) => x / l);
}

/** Möller–Trumbore: does the ray meet the triangle within `far`? */
function rayHits(o, d, [a, b, c], far) {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const p = cross(d, e2);
  const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
  if (Math.abs(det) < 1e-9) return false;
  const s = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
  const u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det;
  if (u < 0 || u > 1) return false;
  const q = cross(s, e1);
  const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
  if (v < 0 || u + v > 1) return false;
  const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det;
  return t > 1e-4 && t < far;
}

/** Wheels: centre and radius in the y–z plane (they turn about x) */
const wheels = new Map(
  primitives
    .filter((p) => /Wheel/.test(p.node))
    .map((p) => {
      let y0 = Infinity,
        y1 = -Infinity,
        z0 = Infinity,
        z1 = -Infinity;
      for (let i = 0; i < p.position.length; i += 3) {
        y0 = Math.min(y0, p.position[i + 1]);
        y1 = Math.max(y1, p.position[i + 1]);
        z0 = Math.min(z0, p.position[i + 2]);
        z1 = Math.max(z1, p.position[i + 2]);
      }
      return [p.node, { y: (y0 + y1) / 2, z: (z0 + z1) / 2, r: (y1 - y0) / 2 }];
    }),
);
const onTyre = (c, node) => {
  const w = wheels.get(node);
  return Math.hypot(c[1] - w.y, c[2] - w.z) > 0.62 * w.r;
};

/**
 * What colours a face of a painted part (centre `c`, normal `n`, triangle
 * `t` of its node): the plain paint, the paint darkening down an intake duct,
 * tyre rubber, hub grey, or the former texture (stores, gear legs, cockpit)
 */
function sourceOf(node, c, n, t) {
  if (node === 'Fuselage') return ducts.has(t) ? 'duct' : 'paint';
  if (/^(Slat.|Flap.|Eleron.|Kanard.|Tail|Rudder|FuelTank[LR])$/.test(node)) return 'paint';
  if (/Wheel/.test(node)) return onTyre(c, node) ? 'rubber' : 'hub';
  // Gear doors: their outer skin, flush with the underside
  if (/^DoorsRear/.test(node)) return facesDown(n) && c[2] < 2.0 ? 'paint' : 'former';
  if (/^DoorsFront/.test(node)) return facesDown(n) ? 'paint' : 'former';
  return 'former';
}

// --- Meshes: one a node, the vertices shared by faces of different sources split ---
const meshes = new Map(); // node name → { positions, normals, uvs, sources, indices, material }
for (const prim of primitives) {
  const { position: P, normal: N, index: I } = prim;
  const mesh = { positions: [], normals: [], uvs: [], sources: [], indices: [], material: prim.material };
  meshes.set(prim.node, mesh);
  const vertices = new Map();
  for (let t = 0; t < I.length; t += 3) {
    const ids = [I[t], I[t + 1], I[t + 2]];
    const c = [0, 1, 2].map((k) => (P[ids[0] * 3 + k] + P[ids[1] * 3 + k] + P[ids[2] * 3 + k]) / 3);
    const n = [0, 1, 2].map((k) => N[ids[0] * 3 + k] + N[ids[1] * 3 + k] + N[ids[2] * 3 + k]);
    const source = prim.material === 0 ? sourceOf(prim.node, c, n, t) : 'former';
    for (const i of ids) {
      const key = `${i}:${source}`;
      let v = vertices.get(key);
      if (v === undefined) {
        v = vertices.size;
        vertices.set(key, v);
        mesh.positions.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
        mesh.normals.push(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]);
        mesh.uvs.push(prim.uv ? prim.uv[i * 2] : 0, prim.uv ? prim.uv[i * 2 + 1] : 0);
        mesh.sources.push(source);
      }
      mesh.indices.push(v);
    }
  }
}

// --- The panel map: joints and panels of the upper surfaces, the sides and the underside ---
const panelViews = panelMap(JSON.parse(readFileSync(PANEL_MAP, 'utf8')), PANEL_REACH, PANELS, {
  length: WEATHERING.streakLength,
  slope: WEATHERING.streakSlope,
});
const near = { d: 0, s: 0, end: false, side: 0 };

// --- Bake: each part's own texels; their colour by the face's source; the
// markings; the panel map's joints and rivets, each panel its own tone; the
// weathering of the airframe as a whole ---
const noise = [noise3(11), noise3(23), noise3(37)];
const bakes = [];
for (const group of BAKES) {
  const parts = [...meshes].filter(([name, mesh]) => mesh.material === 0 && group.nodes.test(name));
  const input = parts.map(([name, mesh]) => ({ name, ...mesh }));
  // A first unwrapping tells how large the charts come out; the second fills the texture
  let texelsPerUnit = 200;
  let uv = await unwrap(input, { texelsPerUnit, padding: BAKE_PADDING });
  const room = group.size - 2 * BAKE_PADDING;
  texelsPerUnit *= room / Math.max(uv.width, uv.height);
  // Packing differs from run to run: tighten until the charts fit
  for (;;) {
    uv = await unwrap(input, { texelsPerUnit, padding: BAKE_PADDING });
    if (Math.max(uv.width, uv.height) <= room) break;
    texelsPerUnit *= 0.98;
  }
  console.log(
    `${group.name}: ${parts.length} parts, ${texelsPerUnit.toFixed(0)} texels/m, charts on ${uv.width}×${uv.height}`,
  );
  bakes.push(bakeGroup(group, parts, uv, texelsPerUnit));
}

function bakeGroup(group, parts, uv, texelsPerUnit) {
  const size = group.size;
  const n = size * size;
  const color = new Float32Array(n * 3);
  const rough = new Float32Array(n);
  const height = new Float32Array(n);
  const written = new Uint8Array(n);
  const sample = new Float32Array(4);
  const texel = 1 / texelsPerUnit;
  const panelTone = (label) => (label ? (((label * 2654435761) >>> 0) / 4294967296 - 0.5) * 2 : 0);
  for (const [k, [name, mesh]] of parts.entries()) {
    const out = uv.meshes[k];
    const P = mesh.positions;
    const N = mesh.normals;
    const corner = (i) => {
      const v = out.xref[i];
      return {
        texel: [out.uv[i * 2] * uv.width, out.uv[i * 2 + 1] * uv.height],
        p: [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]],
        n: [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]],
        o: [mesh.uvs[v * 2] * former.width, mesh.uvs[v * 2 + 1] * former.height],
      };
    };
    for (let t = 0; t < out.indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => corner(out.indices[t + j]));
      const source = mesh.sources[out.xref[out.indices[t]]];
      rasterTriangle(a.texel, b.texel, c.texel, size, size, (x, y, w0, w1, w2) => {
        const mix3 = (f) => [0, 1, 2].map((j) => a[f][j] * w0 + b[f][j] * w1 + c[f][j] * w2);
        const p = mix3('p');
        const nrm = normalize(mix3('n'));
        if (source === 'former')
          sampleBilinear(
            former,
            a.o[0] * w0 + b.o[0] * w1 + c.o[0] * w2,
            a.o[1] * w0 + b.o[1] * w1 + c.o[1] * w2,
            sample,
          );
        else if (source === 'rubber') sample.set(RUBBER);
        else if (source === 'hub') sample.set(HUB);
        else {
          // Paint at the intakes' lips, near black past DUCT_DEPTH down the ducts
          const depth = source === 'duct' ? Math.min(1, Math.max(0, (INTAKE_LIP - p[2]) / DUCT_DEPTH)) : 0;
          const k = source === 'duct' ? 0.18 + 0.82 * (1 - depth) ** 1.6 : 1;
          for (let ch = 0; ch < 3; ch++) sample[ch] = PAINT[ch] * k;
        }
        paintMarkings(sample, name, p, nrm);
        // Seams and rivets along the panel map's joints, where one of its views holds for this face
        const view = viewOf(p, nrm);
        let label = 0;
        let streak = 0;
        let line = 0;
        let rivet = 0;
        if (view) {
          const [gx, gy] = toGrid(view, VIEWS[view].point(p));
          const { field, labels, streaks, width, height: rows } = panelViews[view];
          const cell =
            Math.min(rows - 1, Math.max(0, Math.floor(gy))) * width + Math.min(width - 1, Math.max(0, Math.floor(gx)));
          streak = streaks[cell];
          label = labels[cell] ? labels[cell] + VIEW_LABELS[view] : 0;
          if (nearStroke(field, gx, gy, near).d < Infinity) {
            const d = near.d * GRID_METRES;
            line = cover(d, SEAM.width / 2, texel);
            if (!near.end && near.side > 0) {
              const along = (((near.s * GRID_METRES) / RIVET.pitch) % 1) - 0.5;
              const r = Math.hypot(d - RIVET.offset, along * RIVET.pitch);
              rivet =
                Math.min(1, Math.max(0, (RIVET.radius - r) / texel + 0.5)) * Math.min(1, (2 * RIVET.radius) / texel);
            }
          }
        }
        const tone = panelTone(label);
        const w = weathering(p, nrm, group.weathering, streak);
        const shade = (1 + tone * PANEL_TONE + w.shade) * (1 - SEAM.dark * line) * (1 - RIVET.dark * rivet);
        const i = y * size + x;
        for (let ch = 0; ch < 3; ch++) color[i * 3 + ch] = sample[ch] * shade;
        rough[i] = Math.min(0.85, Math.max(0.3, ROUGHNESS + tone * PANEL_ROUGHNESS + w.rough - 0.12 * rivet));
        height[i] = -SEAM.depth * line + RIVET.height * rivet;
        written[i] = 1;
      });
    }
  }
  dilate(written, size, size, BAKE_PADDING + 2, [
    { data: color, stride: 3 },
    { data: rough, stride: 1 },
    { data: height, stride: 1 },
  ]);
  const colorImage = createImage(size, size);
  const ormImage = createImage(size, size);
  for (let i = 0; i < n; i++) {
    colorImage.data.set([color[i * 3], color[i * 3 + 1], color[i * 3 + 2], 255], i * 4);
    ormImage.data.set([255, rough[i] * 255, 0, 255], i * 4);
  }
  const normalImage = { width: size, height: size, data: normalsFromHeight(height, size, size, 1 / texelsPerUnit) };
  // Each part's vertices as the unwrapping split them, with their own texture coordinates
  for (const [k, [name, mesh]] of parts.entries()) {
    const out = uv.meshes[k];
    const positions = [];
    const normalsOut = [];
    const uvs = [];
    for (let i = 0; i < out.xref.length; i++) {
      const v = out.xref[i];
      positions.push(mesh.positions[v * 3], mesh.positions[v * 3 + 1], mesh.positions[v * 3 + 2]);
      normalsOut.push(mesh.normals[v * 3], mesh.normals[v * 3 + 1], mesh.normals[v * 3 + 2]);
      uvs.push((out.uv[i * 2] * uv.width) / size, (out.uv[i * 2 + 1] * uv.height) / size);
    }
    meshes.set(name, {
      positions,
      normals: normalsOut,
      uvs,
      indices: Array.from(out.indices),
      material: group.material,
    });
  }
  return { group, colorImage, ormImage, normalImage };
}

/**
 * Weathering of the airframe at a point (m) of a given normal: broad
 * mottling, the grime streaks of the panel map behind the joints (`streak`,
 * 0 to 1, uneven along their length), and grime gathering toward the
 * nozzles; colour shade and roughness change
 */
function weathering([x, y, z], [, ny], k, streak) {
  const mottle = noise[0](x * 0.9, y * 0.9, z * 0.9) * WEATHERING.mottle;
  const uneven = 0.65 + 0.35 * noise[1](x * 6, y * 6, z * 2.5);
  const grime = streak * uneven * WEATHERING.streak * (0.5 + 0.5 * smoothstep(-0.2, 0.6, ny));
  const aft = smoothstep(-2.5, -6.0, z) * WEATHERING.aft;
  return {
    shade: k * (mottle - grime - aft),
    rough: k * (grime * 1.5 + aft * 1.5),
  };
}

/**
 * The panel map's view whose lines hold for a point of a given normal: the
 * top view for faces looking up, the side view for faces looking sideways
 * (down to some 50° below the horizontal: the lower sides of the nose) where
 * it holds, the bottom view for faces looking down; none for the rest
 */
function viewOf(p, [, ny]) {
  const holds = (view) => VIEWS[view].keep(VIEWS[view].point(p));
  if (ny > 0.5) return holds('plan') ? 'plan' : null;
  if (ny > -0.75 && holds('side')) return 'side';
  return ny < -0.35 && holds('bottom') ? 'bottom' : null;
}
/** Share of a texel `size` wide at `d` from a line's middle that a line `half` wide on either side covers */
function cover(d, half, size) {
  return Math.max(0, Math.min(d + size / 2, half) - Math.max(d - size / 2, -half)) / size;
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

mkdirSync(OUT, { recursive: true });
const images = [];
for (const { group, colorImage, ormImage, normalImage } of bakes) {
  for (const [kind, image] of [
    ['color', colorImage],
    ['orm', ormImage],
    ['normal', normalImage],
  ]) {
    const file = `Rafale_${group.name}_${kind}.png`;
    writeFileSync(`${OUT}/${file}`, encodePng(image));
    images.push(file);
  }
}
writeModel(`${OUT}/Rafale.gltf`, `${OUT}/Rafale.bin`);
console.log(`wrote ${OUT}/Rafale.gltf, Rafale.bin, ${images.join(', ')}`);

function writeModel(gltfPath, binPath) {
  const chunks = [];
  let length = 0;
  const bufferViews = [];
  const accessors = [];
  const add = (array, target, type, componentType, minMax) => {
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
    const pad = (4 - (length % 4)) % 4;
    if (pad) (chunks.push(Buffer.alloc(pad)), (length += pad));
    bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length, target });
    chunks.push(bytes);
    length += bytes.length;
    const n = { SCALAR: 1, VEC2: 2, VEC3: 3 }[type];
    const accessor = { bufferView: bufferViews.length - 1, componentType, count: array.length / n, type };
    if (minMax) {
      accessor.min = [0, 1, 2].map((k) => array.filter((_, i) => i % 3 === k).reduce((a, b) => Math.min(a, b)));
      accessor.max = [0, 1, 2].map((k) => array.filter((_, i) => i % 3 === k).reduce((a, b) => Math.max(a, b)));
    }
    accessors.push(accessor);
    return accessors.length - 1;
  };
  const nodes = [];
  const outMeshes = [];
  const nodeIndex = new Map();
  // Same hierarchy as the source, without its camera
  const kept = json.nodes.map((node, i) => [node, i]).filter(([node]) => node.camera === undefined);
  kept.forEach(([, i], k) => nodeIndex.set(i, k));
  for (const [node] of kept) {
    const out = { name: node.name };
    if (node.matrix) out.matrix = node.matrix;
    if (node.children) out.children = node.children.filter((c) => nodeIndex.has(c)).map((c) => nodeIndex.get(c));
    const mesh = meshes.get(node.name);
    if (node.mesh !== undefined && mesh) {
      out.mesh = outMeshes.length;
      outMeshes.push({
        name: node.name,
        primitives: [
          {
            attributes: {
              POSITION: add(Float32Array.from(mesh.positions), 34962, 'VEC3', 5126, true),
              NORMAL: add(Float32Array.from(mesh.normals), 34962, 'VEC3', 5126),
              TEXCOORD_0: add(Float32Array.from(mesh.uvs), 34962, 'VEC2', 5126),
            },
            indices: add(Uint32Array.from(mesh.indices), 34963, 'SCALAR', 5125),
            material: mesh.material,
          },
        ],
      });
    }
    nodes.push(out);
  }
  const bin = Buffer.concat(chunks);
  writeFileSync(binPath, bin);
  const gltf = {
    asset: { version: '2.0', generator: 'OpenSkyFlight livery build' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes,
    meshes: outMeshes,
    // Material 0 the airframe, 1 the glass, 2 the stores and landing gear: each
    // with its baked colour, roughness and relief (textures 3b to 3b + 2 for bake b)
    materials: [0, null, 1].map((b) =>
      b === null
        ? json.materials[1]
        : {
            name: bakes[b].group.label,
            pbrMetallicRoughness: {
              baseColorTexture: { index: b * 3 },
              metallicRoughnessTexture: { index: b * 3 + 1 },
              metallicFactor: 1,
              roughnessFactor: 1,
            },
            normalTexture: { index: b * 3 + 2 },
          },
    ),
    textures: images.map((_, i) => ({ source: i, sampler: 0 })),
    images: images.map((uri) => ({ uri, mimeType: 'image/png' })),
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
    buffers: [{ uri: 'Rafale.bin', byteLength: bin.length }],
    bufferViews,
    accessors,
  };
  writeFileSync(gltfPath, JSON.stringify(gltf));
}
