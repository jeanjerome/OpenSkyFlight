import { Fn, float, vec3, vec4, dot, max, min, smoothstep, uniform, positionWorld, cameraPosition } from 'three/tsl';
import { SNOW_COLOUR } from '../constants/terrain.js';

/** Radius of the Earth the terrain is lowered by around the camera (three-tile's curvature) */
const EARTH_RADIUS = 6371008.8;

/** Weights of the linear RGB channels in the luminance (Rec. 709) */
const LUMINANCE = vec3(0.2126, 0.7152, 0.0722);

/** Altitude of the tree line at a latitude (m) */
export function treelineAt(latitude) {
  const { at28, perDegree, lowest } = SNOW_COLOUR.treeline;
  return Math.max(lowest, at28 - (Math.abs(latitude) - 28) * perDegree);
}

/**
 * Takes the green cast out of the snow of the satellite imagery, in the
 * colour of the terrain before its lighting (see SNOW_COLOUR): where the
 * green channel stands above the red and the blue, it is brought down toward
 * the larger of the two; where the red stands below both (cyan ice), it is
 * partly raised; on these green or cyan casts only, the missing blue is partly
 * restored; the luminance is kept. Applies above the tree line of the terrain's latitude, and below
 * it to bright, nearly grey surfaces only.
 */
export default class SnowColour {
  constructor() {
    /** Altitude of the tree line around the terrain (m) */
    this.treeline = uniform(treelineAt(45));
    /** 1 corrects the imagery, 0 leaves it as it is */
    this.strength = uniform(1);
    this._nodes = new Map();
  }

  /** @param {number} latitude - of the terrain's centre */
  setLatitude(latitude) {
    this.treeline.value = treelineAt(latitude);
  }

  /** @param {boolean} enabled */
  setEnabled(enabled) {
    this.strength.value = enabled ? 1 : 0;
  }

  /**
   * The imagery node corrected, one node per imagery node so that every tile
   * keeps the same compiled shader
   * @param {Node} imagery - linear colour of the imagery (vec4)
   */
  correct(imagery) {
    let node = this._nodes.get(imagery);
    if (!node) {
      node = this._build(imagery);
      this._nodes.set(imagery, node);
    }
    return node;
  }

  _build(imagery) {
    const { above, luminance, saturation, blue, cyan } = SNOW_COLOUR;
    return Fn(() => {
      const c = imagery.rgb.toVar();
      const r = c.x;
      const g = c.y;
      const b = c.z;
      // True altitude: the terrain is drawn lowered by the curvature around the camera
      const offset = positionWorld.xz.sub(cameraPosition.xz);
      const altitude = positionWorld.y.add(dot(offset, offset).div(2 * EARTH_RADIUS));
      const alpine = smoothstep(this.treeline.add(above[0]), this.treeline.add(above[1]), altitude);
      const y = dot(c, LUMINANCE);
      const largest = max(r, max(g, b));
      const spread = largest.sub(min(r, min(g, b))).div(max(largest, 1e-4));
      const bright = smoothstep(luminance[0], luminance[1], y).mul(
        float(1).sub(smoothstep(saturation[0], saturation[1], spread)),
      );
      const w = max(alpine, bright).mul(this.strength);
      const green = g.sub(w.mul(max(g.sub(max(r, b)), 0)));
      const red = r.add(w.mul(cyan).mul(max(min(green, b).sub(r), 0)));
      // Only on green or cyan casts: warm pale ground (sand, limestone) keeps its colour
      const cast = smoothstep(-0.005, 0.01, g.sub(r));
      const lifted = b.add(w.mul(cast).mul(blue).mul(max(min(red, green).sub(b), 0)));
      const corrected = vec3(red, green, lifted);
      const scale = y.div(max(dot(corrected, LUMINANCE), 1e-5));
      return vec4(min(corrected.mul(scale), 1), imagery.a);
    })();
  }
}
