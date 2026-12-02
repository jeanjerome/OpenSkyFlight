// Materials of the aircraft drawn in code rather than from the model's
// textures: the canopy glass and the engine nozzles.
import { Color } from 'three';
import { MeshPhysicalNodeMaterial } from 'three/webgpu';
import {
  abs,
  atan,
  clamp,
  dot,
  float,
  floor,
  fract,
  hash,
  min,
  mix,
  normalLocal,
  positionLocal,
  sign,
  smoothstep,
  vec2,
  vec3,
} from 'three/tsl';
import { ENGINE_NOZZLES } from '../constants/aircraft.js';

/**
 * Canopy glass: the gold film of the Rafale's canopy, iridescent where it
 * catches the light at a grazing angle, tinted amber and dark enough that the
 * cockpit shows only faintly through it
 */
export const CANOPY = {
  color: 0x26270c,
  opacity: 0.8,
  roughness: 0.04,
  iridescence: 0.35,
  iridescenceIOR: 1.6,
  iridescenceThicknessRange: [280, 360],
  specularColor: 0xe8e08a,
};

export function canopyMaterial(options = {}) {
  const o = { ...CANOPY, ...options };
  return new MeshPhysicalNodeMaterial({
    color: o.color,
    metalness: 0,
    roughness: o.roughness,
    transparent: o.opacity < 1,
    opacity: o.opacity,
    iridescence: o.iridescence,
    iridescenceIOR: o.iridescenceIOR,
    iridescenceThicknessRange: o.iridescenceThicknessRange,
    specularColor: new Color(o.specularColor),
    specularIntensity: 1,
    depthWrite: true,
  });
}

/** The model's glazing */
const GLASS_MESHES = ['GlassFront', 'GlassRear'];

/** Puts the canopy glass on the glazing of `model`; returns its meshes */
export function dressCanopy(model, options) {
  const material = canopyMaterial(options);
  const meshes = GLASS_MESHES.map((name) => model.getObjectByName(name)).filter((mesh) => mesh?.isMesh);
  for (const mesh of meshes) mesh.material = material;
  return meshes;
}

/** Nozzle flaps around each exit, and the pitch of the fasteners around their edges (m) */
const NOZZLE_FLAPS = 12;
const FASTENER_PITCH = 0.045;
/** Where the flaps start (z, m): a bare metal ring joins them to the fuselage */
const NOZZLE_RING_Z = -5.87;
const NOZZLE_RING_WIDTH = 0.07;

/**
 * Engine nozzles: dark, soot-stained metal in flaps with a dark gap between
 * each, every flap framed by fasteners along its edges and across its ends,
 * each flap a slightly different tone, a lighter metal ring where they meet
 * the fuselage. Sets the colour, roughness and metalness of `material`.
 */
export function dressNozzles(material) {
  const [cx, cy, exitZ] = ENGINE_NOZZLES[0].position;
  const radius = ENGINE_NOZZLES[0].radius;
  const p = positionLocal;
  const centre = vec2(sign(p.x).mul(cx), cy);
  const d = p.xy.sub(centre);
  // Around the axis: which flap, and where across it (0 at one edge, 1 at the other)
  const turns = atan(d.y, d.x)
    .div(Math.PI * 2)
    .add(0.5)
    .mul(NOZZLE_FLAPS);
  const flap = floor(turns);
  const across = fract(turns);
  const flapWidth = (radius * Math.PI * 2) / NOZZLE_FLAPS;
  // Along the axis (m from the ring) and as a share of the flaps' length
  const flapStart = NOZZLE_RING_Z - NOZZLE_RING_WIDTH;
  const fromStart = flapStart - exitZ;
  const along = clamp(float(flapStart).sub(p.z).div(fromStart), 0, 1);
  const ring = smoothstep(NOZZLE_RING_Z + 0.01, NOZZLE_RING_Z - 0.01, p.z).mul(
    smoothstep(flapStart - 0.01, flapStart + 0.01, p.z),
  );
  // 0 at the flap's middle, 1 at its edges
  const edge = abs(across.sub(0.5)).mul(2);
  const gap = smoothstep(0.95, 1, edge);
  // Fasteners: a row inside each long edge of a flap, and rows across it near
  // both ends and at a third of its length
  const sideways = abs(edge.sub(0.84)).mul(flapWidth / 2);
  const lengthways = abs(fract(p.z.div(FASTENER_PITCH)).sub(0.5)).mul(FASTENER_PITCH);
  const longRows = vec2(sideways, lengthways).length();
  const metres = along.mul(fromStart);
  const crossRow = min(
    min(abs(metres.sub(0.03)), abs(metres.sub(fromStart - 0.035))),
    abs(metres.sub(fromStart * 0.36)),
  );
  const aroundStep = abs(fract(across.mul(flapWidth / FASTENER_PITCH)).sub(0.5)).mul(FASTENER_PITCH);
  const crossRows = vec2(aroundStep, crossRow)
    .length()
    .max(smoothstep(0.8, 0.84, edge).mul(1));
  // Outer skin only: the faces looking toward the axis are the duct
  const outside = smoothstep(-0.1, 0.2, dot(normalLocal.xy, d.normalize()));
  const onFlap = smoothstep(flapStart + 0.005, flapStart - 0.005, p.z);
  const fastener = smoothstep(0.0065, 0.004, min(longRows, crossRows)).mul(outside).mul(onFlap);
  const tone = hash(flap.add(sign(p.x).mul(37)))
    .sub(0.5)
    .mul(0.3)
    .add(1);
  const soot = mix(float(1), float(0.7), smoothstep(0.4, 1, along));
  // Dark metal with a little brown and blue in it from the heat
  const skin = vec3(0.05, 0.047, 0.046)
    .mul(tone)
    .mul(soot)
    .mul(float(1).sub(gap.mul(0.7)));
  const outer = mix(skin, vec3(0.13, 0.128, 0.125), ring);
  const base = mix(vec3(0.016, 0.015, 0.014), outer, outside);
  material.colorNode = mix(base, vec3(0.16, 0.155, 0.15), fastener);
  material.roughnessNode = mix(
    mix(float(0.8), float(0.5).add(tone.sub(1).mul(0.3)), outside),
    float(0.38),
    fastener.max(ring),
  );
  material.metalnessNode = mix(mix(float(0.2), float(0.55), outside), float(0.9), fastener.max(ring));
  return material;
}
