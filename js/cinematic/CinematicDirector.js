import * as THREE from 'three';
import FlightPath from './FlightPath.js';
import FigurePath from './FigurePath.js';
import BankProfile from './BankProfile.js';
import { isKeyed, sample, shake } from './keyframes.js';
import GearSequence from '../flight/GearSequence.js';
import ChaseCameraController from '../camera/ChaseCameraController.js';
import { ALPHA_MAX } from '../constants/rafale.js';
import { BOOM_DISTANCE, BOOM_HEIGHT } from '../constants/camera.js';

const DEG = Math.PI / 180;

/** Time step of the table of the game's chase view, and how long it runs before the shot to settle (s) */
const GAME_STEP = 1 / 240;
const GAME_WARMUP = 2;

/** Time step of the table of the extra climb (s) */
const CLIMB_STEP = 1 / 120;

/** Step of the integration of a released fixed camera's aim (s) */
const RELEASE_STEP = 1 / 120;

/** Half-span of the differences that give the roll rate and the change of the load (s) */
const RATE_SPAN = 0.05;

/** Roll rate that takes the full roll command of the elevons (rad/s) */
const ROLL_RATE_FULL = 300 * DEG;
/**
 * Time constant of the roll (s): the roll rate follows the elevons with this
 * lag, so the command leads the rate by as much (δ ∝ p + τ·dp/dt). The
 * elevons deflect before the aircraft starts rolling, ease off while it rolls
 * and check it before it stops.
 */
const ROLL_LAG = 0.25;

/** Pitch command per g of load beyond 1 g, and its lead on the change of the load (s) */
const PITCH_PER_G = 0.15;
const PITCH_LEAD = 0.3;

/**
 * Share of the pitch command taken by the canards: twice the flight model's,
 * as following the airflow takes back most of it and they would hardly move
 */
const CANARD_PITCH = 0.8;

/**
 * Plays a cinematic shot: the aircraft flies an imposed path and the camera
 * follows one of several rigs, both computed from the shot's time alone, so
 * that a shot renders the same at any frame rate and can be recorded frame
 * by frame (see scripts/cinematic-record.js).
 *
 * A shot is plain data:
 * - aircraft: { path: [{lat, lon, agl|msl}], speed, maxGradient, smoothing,
 *   minClearance, turnLimit, minLoad, maxLoad, maxBank, rollRate, invert, t0,
 *   core, reheat, gear, roll, pitch, surfaces, alpha } or null (no aircraft).
 *   The path's options and its load limits are FlightPath's; maxBank,
 *   rollRate and invert shape the bank (see BankProfile).
 *   Instead of `path`, `figure` ({start: {lat, lon, msl}, heading, moves})
 *   strings aerobatic figures together from a start (see FigurePath), flown
 *   at `speed` or trading height for speed (`energy`, `minSpeed`): loops,
 *   half loops and rolls pass the vertical, which a path cannot. The chase
 *   and orbit cameras then ride the aircraft's own frame, rolls included.
 *   t0 is the time along the path at the start of the shot; core, reheat and
 *   gear (0 up, 1 down), roll (an extra roll about the flight path, °) and
 *   pitch (an extra climb angle of the flight path, °: the aircraft rises by
 *   it, as in the pull-up before a roll) are keyed values (see keyframes.js)
 *   over the shot's time. surfaces ({pitch, roll, yaw, canard, slat,
 *   airbrake}, each keyed) adds deflections, normalized, to those worked out
 *   from the flight.
 * - camera: { type, fov, roll, shake, ... } with type
 *   - 'chase': attached to the aircraft, at `offset` [right, up, back] (m) in
 *     its frame as it was `lag` seconds before, banking with it by
 *     `bankFollow` (0 to 1), looking at `look` in the same frame;
 *   - 'fixed': standing at `at` ({lat, lon, agl|msl}, or {pathTime, side,
 *     ahead, agl} beside the path), turning to follow the aircraft, `zoom`
 *     keeping it `zoom` of the frame height (fov between zoomMin and zoomMax);
 *     `passAt` shifts the path so the aircraft passes there at that shot time;
 *     from shot time `release` on, it falls behind the aircraft: it keeps
 *     only `follow` (0 by default, a still view) of the aircraft's angular
 *     motion, eased in over `releaseTime` seconds (1 by default), so that the
 *     aircraft slips out of frame and does not come back;
 *   - 'orbit': at `radius` (m) around the aircraft, `azimuth` (° from behind,
 *     clockwise seen from above) and `elevation` (°) in its heading frame;
 *     with `world`, in the level frame of its flight direction even when it
 *     flies figures, away from the vertical (it does not roll with the aircraft);
 *   - 'path': flying its own path (`points`, `speed`) looking at the aircraft
 *     (`look: 'aircraft'`), along its way (`look: 'forward'`, `pitch` and
 *     `yaw` offsets in °) or at a place ({lat, lon, msl});
 *   - 'game': the game's chase view flown with the keys or the gamepad
 *     (ChaseCameraController.updateAttached): on its boom behind and above
 *     the aircraft, turning with it in all three axes a little late.
 *   Every number may be keyed over the shot's time.
 */
export default class CinematicDirector {
  /**
   * @param {import('../terrain/GeoTerrainManager.js').default} terrain
   */
  constructor(terrain) {
    this.terrain = terrain;
    this.shot = null;
    this.path = null;
    this.cameraPath = null;
    /** Pose of the aircraft for the renderer, null without an aircraft */
    this.aircraft = null;
    /** Camera pose */
    this.camera = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: 60 };
    this._gear = new GearSequence(false);
    this._fixed = null;
    this._t0 = 0;
    this._v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this._fv = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._frame = {
      position: new THREE.Vector3(),
      forward: new THREE.Vector3(),
      up: new THREE.Vector3(),
      right: new THREE.Vector3(),
      level: { forward: new THREE.Vector3(), up: new THREE.Vector3(), right: new THREE.Vector3() },
      bank: 0,
      load: 1,
      speed: 0,
    };
    this._lagFrame = cloneFrame(this._frame);
    this._aheadFrame = cloneFrame(this._frame);
    this._behindFrame = cloneFrame(this._frame);
    this._climb = null;
    this._worldLevel = { forward: new THREE.Vector3(), up: new THREE.Vector3(), right: new THREE.Vector3() };
  }

  /**
   * Prepare a shot: its paths, with the ground elevations they follow
   * (fetched first). The terrain must already be centred on the shot.
   */
  async prepare(shot) {
    this.shot = shot;
    this._fixed = null;
    this.path = null;
    this.cameraPath = null;
    const figure = shot.aircraft?.figure;
    const ground = (this._ground = await this._groundSampler([
      ...(shot.aircraft?.path ?? []),
      ...(figure ? this._figurePlaces(shot.aircraft) : []),
      ...(shot.camera.points ?? []),
      shot.camera.at,
    ]));
    if (figure) {
      this.path = this._figurePath(shot.aircraft, ground);
      this._bank = null;
    } else if (shot.aircraft) {
      const points = shot.aircraft.path.map((p) => this._toWorld(p));
      this.path = new FlightPath(points, ground, shot.aircraft);
      this._bank = new BankProfile(this.path, shot.aircraft);
    }
    if (shot.camera.type === 'path') {
      this.cameraPath = new FlightPath(
        shot.camera.points.map((p) => this._toWorld(p)),
        ground,
        { speed: 50, maxGradient: 0.5, smoothing: 120, minClearance: 5, ...shot.camera },
      );
    }
    this._t0 = shot.aircraft?.t0 ?? 0;
    const at = shot.camera.at;
    if (shot.camera.type === 'fixed') {
      // Beside the path, or at a place
      const position = new THREE.Vector3();
      if (at.pathTime !== undefined) {
        const s = this.path.distanceAt(at.pathTime) + (at.ahead ?? 0);
        const p = this.path.positionAtDistance(s, new THREE.Vector3());
        const q = this.path.positionAtDistance(s + 5, new THREE.Vector3());
        const dir = q.sub(p).setY(0).normalize();
        position.set(p.x - dir.z * (at.side ?? 0), 0, p.z + dir.x * (at.side ?? 0));
      } else {
        const w = this._toWorld(at);
        position.set(w.x, 0, w.z);
      }
      this._fixed = { position, agl: at.agl, msl: at.msl, ground: ground(position.x, position.z) };
      if (shot.camera.passAt !== undefined && this.path) {
        const pass = at.pathTime ?? this.path.closestTime(this._fixedPosition(position.clone()));
        this._t0 = pass - shot.camera.passAt;
      }
    }
    this._climb = this.path && isKeyed(shot.aircraft.pitch) ? this._climbTable(shot) : null;
    this._game = this.path && shot.camera.type === 'game' ? this._gameTable(shot) : null;
    return {
      pathDuration: this.path?.duration ?? null,
      t0: this._t0,
      pathLength: this.path?.length ?? null,
      clearance: this.path ? this._clearance() : null,
      loads: this.path ? { turn: round2(this.path.loads.turn), vertical: this.path.loads.vertical.map(round2) } : null,
    };
  }

  /** Path of the aircraft every `step` seconds: [time, lat, lon, altitude, ground, heading°] */
  profile(step = 1) {
    if (!this.path) return [];
    const rows = [];
    const p = new THREE.Vector3();
    const q = new THREE.Vector3();
    for (let t = 0; t <= this.path.duration; t += step) {
      const s = this.path.distanceAt(t);
      this.path.positionAtDistance(s, p);
      this.path.positionAtDistance(s + 10, q);
      const geo = this.terrain.worldToGeo(p.x, p.z);
      const heading = ((Math.atan2(q.x - p.x, -(q.z - p.z)) * 180) / Math.PI + 360) % 360;
      rows.push([
        t,
        +geo.lat.toFixed(4),
        +geo.lon.toFixed(4),
        Math.round(p.y),
        Math.round(this.path.groundAtDistance(s)),
        Math.round(heading),
      ]);
    }
    return rows;
  }

  /** Lowest height of the aircraft above the ground along the part of the path flown in the shot (m) */
  _clearance() {
    const duration = this.shot.duration ?? 10;
    let lowest = Infinity;
    const p = new THREE.Vector3();
    for (let t = 0; t <= duration; t += 0.1) {
      const s = this.path.distanceAt(this._t0 + t);
      this.path.positionAtDistance(s, p);
      lowest = Math.min(lowest, p.y - this.path.groundAtDistance(s));
    }
    return Math.round(lowest);
  }

  /**
   * Ground under the aircraft and under the camera as drawn and as the
   * elevation tiles give it: a large difference shows a tile drawn without its
   * relief, or an error in the elevation data
   * @returns {{aircraft: number[]|null, camera: number[]}} [drawn, elevation data] (m)
   */
  groundCheck() {
    const pair = (x, z) =>
      [this.terrain.groundHeight(x, z), this._ground ? this._ground(x, z) : null].map((v) =>
        v === null ? null : Math.round(v),
      );
    const a = this.aircraft?.position;
    const c = this.camera.position;
    const result = { aircraft: a ? pair(a.x, a.z) : null, camera: pair(c.x, c.z) };
    // Far below a high camera the terrain is drawn coarse on purpose: compare it only nearby
    if (result.camera[1] !== null && c.y - result.camera[1] > 3000) result.camera = null;
    if (a && result.aircraft[1] !== null && a.distanceTo(c) > 3000) result.aircraft = null;
    return result;
  }

  /** The fixed camera's position, at its height above the ground as drawn once loaded */
  _fixedPosition(target) {
    const f = this._fixed;
    target.copy(f.position);
    if (f.msl !== undefined) target.y = f.msl;
    else {
      const drawn = this.terrain.groundHeight(f.position.x, f.position.z);
      target.y = (drawn ?? f.ground) + (f.agl ?? 2);
    }
    return target;
  }

  /** Freeze the fixed camera's height on the ground as drawn now (call once the tiles have loaded) */
  settle() {
    const f = this._fixed;
    if (!f || f.msl !== undefined) return;
    const drawn = this.terrain.groundHeight(f.position.x, f.position.z);
    if (drawn !== null) {
      f.msl = drawn + (f.agl ?? 2);
    }
  }

  /** The path of an aircraft flying figures (see FigurePath) */
  _figurePath(aircraft, ground) {
    const { start, heading, moves } = aircraft.figure;
    return new FigurePath(this._toWorld(start), heading, moves, ground, aircraft);
  }

  /** Places along a path of figures, every 500 m, for the elevation tiles to fetch */
  _figurePlaces(aircraft) {
    const path = this._figurePath(aircraft, () => 0);
    const places = [];
    const p = new THREE.Vector3();
    for (let s = 0; s <= path.length; s += 500) {
      path.positionAtDistance(s, p);
      places.push(this.terrain.worldToGeo(p.x, p.z));
    }
    return places;
  }

  _toWorld({ lat, lon, agl, msl }) {
    const w = this.terrain.geoToWorld(lat, lon, 0);
    return { x: w.x, z: w.z, agl, msl };
  }

  /**
   * Ground elevation at a world position from the zoom-13 elevation tiles,
   * fetched first around the given places (and the area between them)
   */
  async _groundSampler(places) {
    const geo = await elevationSampler(this.terrain.elevationProvider, places);
    return (wx, wz) => {
      const p = this.terrain.worldToGeo(wx, wz);
      return (p && geo(p.lat, p.lon)) ?? this.terrain.getGroundElevation(wx, wz, 0);
    };
  }

  /**
   * Height gained over the shot's time by the extra climb angle (`pitch`),
   * every CLIMB_STEP from a little before the shot to a little after it
   */
  _climbTable(shot) {
    const keys = shot.aircraft.pitch;
    const from = -6;
    const to = (shot.duration ?? 10) + 6;
    const n = Math.ceil((to - from) / CLIMB_STEP) + 1;
    const rise = (tau) => this.path.speedAt(this._t0 + tau) * Math.tan(sample(keys, tau) * DEG);
    const heights = new Float64Array(n);
    // Zero at the start of the shot, integrated each way from it
    const zero = Math.round(-from / CLIMB_STEP);
    for (let k = zero + 1; k < n; k++) {
      const tau = from + k * CLIMB_STEP;
      heights[k] = heights[k - 1] + ((rise(tau - CLIMB_STEP) + rise(tau)) / 2) * CLIMB_STEP;
    }
    for (let k = zero - 1; k >= 0; k--) {
      const tau = from + k * CLIMB_STEP;
      heights[k] = heights[k + 1] - ((rise(tau) + rise(tau + CLIMB_STEP)) / 2) * CLIMB_STEP;
    }
    return { from, heights };
  }

  /**
   * Orientation of the game's chase view every GAME_STEP over the shot: the
   * game's controller run at a fixed step from GAME_WARMUP seconds before
   * the shot, so that the view is the same whatever the frame rate
   */
  _gameTable(shot) {
    const controller = new ChaseCameraController();
    const view = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
    const state = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
    const frame = cloneFrame(this._frame);
    const from = -GAME_WARMUP;
    const n = Math.ceil(((shot.duration ?? 10) + 1 - from) / GAME_STEP) + 1;
    const quaternions = new Float64Array(4 * n);
    for (let k = 0; k < n; k++) {
      this._aircraftFrame(this._t0 + from + k * GAME_STEP, frame);
      state.position.copy(frame.position);
      this._attitude(frame, state.quaternion);
      controller.updateAttached(state, view, GAME_STEP);
      view.quaternion.toArray(quaternions, 4 * k);
    }
    return { from, quaternions, n };
  }

  /** Orientation of the game's chase view at a shot time */
  _gameView(t, out) {
    const { from, quaternions, n } = this._game;
    const f = Math.max(0, Math.min(n - 1, (t - from) / GAME_STEP));
    const i = Math.min(n - 2, Math.floor(f));
    out.fromArray(quaternions, 4 * i);
    return out.slerp(this._q.fromArray(quaternions, 4 * (i + 1)), f - i);
  }

  /**
   * Attitude of the airframe on a flight frame: the nose above the flight
   * path by the angle of attack, which grows with the load (rad)
   */
  _attitude(frame, out) {
    const alpha = Math.min(14, (this.shot.aircraft.alpha ?? 1.6) * frame.load) * DEG;
    const nose = this._v[0].copy(frame.forward).applyAxisAngle(frame.right, alpha);
    const up = this._v[1].crossVectors(frame.right, nose).normalize();
    const back = this._v[2].copy(nose).negate();
    this._m.makeBasis(frame.right, up, back);
    out.setFromRotationMatrix(this._m);
    return alpha;
  }

  /** Aircraft position at a time along its path, raised by the extra climb */
  _aircraftAt(time, target) {
    this.path.positionAt(time, target);
    const climb = this._climb;
    if (!climb) return target;
    const h = climb.heights;
    const f = Math.max(0, Math.min(h.length - 1, (time - this._t0 - climb.from) / CLIMB_STEP));
    const i = Math.min(h.length - 2, Math.floor(f));
    target.y += h[i] + (h[i + 1] - h[i]) * (f - i);
    return target;
  }

  /**
   * Aircraft frame at a time along its path: flight direction, lift
   * direction (banked as BankProfile works out from the path) and the level
   * frame of its heading
   */
  _aircraftFrame(time, out = this._frame) {
    const [a, b, c] = this._fv;
    const h = 0.05;
    const H = 0.45;
    this._aircraftAt(time, out.position);
    this._aircraftAt(time + h, a);
    this._aircraftAt(time - h, b);
    out.forward.subVectors(a, b).normalize();
    out.speed = a.distanceTo(b) / (2 * h);
    // Acceleration over a longer span, smoother, with gravity, across the flight path
    this._aircraftAt(time + H, a);
    this._aircraftAt(time - H, b);
    c.copy(a)
      .add(b)
      .addScaledVector(out.position, -2)
      .divideScalar(H * H);
    c.y += 9.81;
    c.addScaledVector(out.forward, -c.dot(out.forward));
    const level = out.level;
    level.forward.copy(out.forward);
    level.right.crossVectors(out.forward, THREE.Object3D.DEFAULT_UP).normalize();
    level.up.crossVectors(level.right, out.forward).normalize();
    if (this._bank) {
      const bank = this._bank.at(time);
      out.up.copy(level.up).multiplyScalar(Math.cos(bank)).addScaledVector(level.right, Math.sin(bank));
    } else {
      // Figures carry their own lift direction, and no level frame holds through the vertical:
      // the cameras attached to the aircraft ride its own frame
      this.path.upAt(time, out.up);
      out.up.addScaledVector(out.forward, -out.up.dot(out.forward)).normalize();
      level.right.crossVectors(out.forward, out.up).normalize();
      level.up.copy(out.up);
    }
    // Extra roll about the flight path (aileron rolls)
    const roll = sample(this.shot.aircraft.roll ?? 0, time - this._t0) * (Math.PI / 180);
    if (roll) out.up.applyAxisAngle(out.forward, -roll);
    // Load along the lift: negative while pushing over upright, positive when pulling inverted
    out.load = c.dot(out.up) / 9.81;
    out.right.crossVectors(out.forward, out.up).normalize();
    out.bank = Math.atan2(out.up.dot(level.right), out.up.dot(level.up));
    return out;
  }

  /**
   * Poses at a shot time
   * @param {number} t - s since the start of the shot
   */
  update(t) {
    if (this.path) this._updateAircraft(t);
    else this.aircraft = null;
    this._updateCamera(t);
    return this;
  }

  _updateAircraft(t) {
    const spec = this.shot.aircraft;
    const frame = this._aircraftFrame(this._t0 + t);
    const state = this.aircraft ?? {
      position: new THREE.Vector3(),
      quaternion: new THREE.Quaternion(),
      yaw: 0,
      pitch: 0,
      yawRate: 0,
      pitchRate: 0,
      roll: 0,
      thrust: true,
      engines: { core: 1, reheat: 0, mach: 0.7, running: true },
      model: {
        surfaces: { pitch: 0, roll: 0, yaw: 0, canard: 0, slat: 0, airbrake: 0 },
        gear: this._gear,
        wheels: null,
      },
    };
    state.position.copy(frame.position);
    const alpha = this._attitude(frame, state.quaternion);
    state.yaw = Math.atan2(-frame.forward.x, -frame.forward.z);
    state.pitch = Math.asin(Math.max(-1, Math.min(1, frame.forward.y)));
    state.engines.core = sample(spec.core ?? 0.95, t);
    state.engines.reheat = sample(spec.reheat ?? 0, t);
    state.engines.mach = frame.speed / 330;
    this._gear.position = sample(spec.gear ?? 0, t);
    this._surfaces(t, frame, alpha, state.model.surfaces);
    this.aircraft = state;
  }

  /**
   * Control surfaces as the flight control system would move them for the
   * flight: the elevons roll ahead of the roll rate and pitch ahead of the
   * load, the canards follow the airflow and pitch with the elevons, the
   * slats come down with the angle of attack; plus the shot's own deflections
   */
  _surfaces(t, frame, alpha, s) {
    const h = RATE_SPAN;
    const before = this._aircraftFrame(this._t0 + t - h, this._behindFrame);
    const ahead = this._aircraftFrame(this._t0 + t + h, this._aheadFrame);
    const rateBefore = wrap(frame.bank - before.bank) / h;
    const rateAhead = wrap(ahead.bank - frame.bank) / h;
    const rollRate = (rateBefore + rateAhead) / 2;
    const rollAcceleration = (rateAhead - rateBefore) / h;
    const loadChange = (ahead.load - before.load) / (2 * h);
    s.roll = clamp((rollRate + ROLL_LAG * rollAcceleration) / ROLL_RATE_FULL, -1, 1);
    s.pitch = clamp(PITCH_PER_G * (frame.load - 1 + PITCH_LEAD * loadChange), -1, 1);
    s.canard = clamp(-alpha / ALPHA_MAX + CANARD_PITCH * s.pitch, -1, 1);
    s.slat = clamp((alpha - 0.09) / 0.26, 0, 1);
    s.yaw = 0;
    s.airbrake = 0;
    const extra = this.shot.aircraft.surfaces;
    if (extra) {
      for (const [name, value] of Object.entries(extra)) {
        if (name in s) s[name] = clamp(s[name] + sample(value, t), name === 'slat' || name === 'airbrake' ? 0 : -1, 1);
      }
    }
  }

  /** Point the fixed camera aims at to follow the aircraft at a shot time, `lag` behind it and `lead` ahead */
  _fixedTarget(t, target) {
    const spec = this.shot.camera;
    const lag = spec.lag ?? 0.08;
    const lead = sample(spec.lead ?? 0, t);
    this._aircraftAt(this._t0 + t - lag, target);
    if (lead) {
      const a = this._fv[0];
      this._aircraftAt(this._t0 + t - lag + 0.1, a);
      target.addScaledVector(a.sub(target).normalize(), lead * this.path.speedAt(this._t0 + t));
    }
    return target;
  }

  /**
   * Aim of a released fixed camera: the azimuth and elevation of its target
   * at the release, moved since by the share of each step of the target's
   * own angular motion it keeps. Integrated from the release at every call,
   * so that a shot time reads on its own. `target` (where it would aim
   * following the aircraft) becomes the point aimed at, as far away.
   */
  _releasedAim(t, eye, target) {
    const spec = this.shot.camera;
    const follow = spec.follow ?? 0;
    const span = spec.releaseTime ?? 1;
    const p = this._fv[1];
    const angles = (point) => {
      const dx = point.x - eye.x;
      const dz = point.z - eye.z;
      return [Math.atan2(dx, -dz), Math.atan2(point.y - eye.y, Math.hypot(dx, dz))];
    };
    let [azimuth, elevation] = angles(this._fixedTarget(spec.release, p));
    let aimAzimuth = azimuth;
    let aimElevation = elevation;
    const n = Math.ceil((t - spec.release) / RELEASE_STEP);
    const dt = (t - spec.release) / n;
    for (let i = 1; i <= n; i++) {
      const [az, el] = angles(this._fixedTarget(spec.release + i * dt, p));
      const share = followShare((i - 0.5) * dt, follow, span);
      aimAzimuth += share * wrap(az - azimuth);
      aimElevation += share * (el - elevation);
      azimuth = az;
      elevation = el;
    }
    const distance = target.distanceTo(eye);
    const c = Math.cos(aimElevation);
    return target
      .set(Math.sin(aimAzimuth) * c, Math.sin(aimElevation), -Math.cos(aimAzimuth) * c)
      .multiplyScalar(distance)
      .add(eye);
  }

  _updateCamera(t) {
    const spec = this.shot.camera;
    const cam = this.camera;
    const [a, b, c] = this._v;
    const lookAt = this._v[3];
    let up = THREE.Object3D.DEFAULT_UP;
    const target = this.aircraft?.position;
    switch (spec.type) {
      case 'chase': {
        const lag = sample(spec.lag ?? 0.12, t);
        const frame = this._aircraftFrame(this._t0 + t - lag, this._lagFrame);
        const bankFollow = sample(spec.bankFollow ?? 0.6, t);
        // Level frame turned about the flight path by part of the bank
        const right = a.copy(frame.level.right).applyAxisAngle(frame.forward, -frame.bank * bankFollow);
        const frameUp = b.crossVectors(right, frame.forward).normalize();
        const [ox, oy, oz] = sample(spec.offset ?? [0, 4, 28], t);
        const [lx, ly, lz] = sample(spec.look ?? [0, 0, 0], t);
        const here = this.aircraft.position;
        cam.position
          .copy(here)
          .addScaledVector(right, ox)
          .addScaledVector(frameUp, oy)
          .addScaledVector(frame.forward, -oz);
        lookAt.copy(here).addScaledVector(right, lx).addScaledVector(frameUp, ly).addScaledVector(frame.forward, -lz);
        up = c.copy(frameUp);
        break;
      }
      case 'fixed': {
        this._fixedPosition(cam.position);
        if (this.path) {
          this._fixedTarget(t, lookAt);
          if (spec.release !== undefined && t > spec.release) this._releasedAim(t, cam.position, lookAt);
        } else {
          const w = this._toWorld(spec.look);
          lookAt.set(w.x, w.msl, w.z);
        }
        break;
      }
      case 'orbit': {
        const frame = this._frame;
        const azimuth = sample(spec.azimuth ?? 0, t) * (Math.PI / 180);
        const elevation = sample(spec.elevation ?? 10, t) * (Math.PI / 180);
        const radius = sample(spec.radius ?? 40, t);
        let level = frame.level;
        if (spec.world) {
          // The level frame of the flight direction, whatever the aircraft's own roll
          level = this._worldLevel;
          level.forward.copy(frame.forward);
          level.right.crossVectors(frame.forward, THREE.Object3D.DEFAULT_UP).normalize();
          level.up.crossVectors(level.right, frame.forward).normalize();
        }
        a.copy(level.forward).multiplyScalar(-Math.cos(azimuth)).addScaledVector(level.right, Math.sin(azimuth));
        a.multiplyScalar(Math.cos(elevation)).addScaledVector(level.up, Math.sin(elevation));
        cam.position.copy(target).addScaledVector(a, radius);
        const [lx, ly, lz] = sample(spec.look ?? [0, 0, 0], t);
        lookAt
          .copy(target)
          .addScaledVector(level.right, lx)
          .addScaledVector(level.up, ly)
          .addScaledVector(level.forward, -lz);
        break;
      }
      case 'path': {
        const ct = (spec.t0 ?? 0) + t;
        this.cameraPath.positionAt(ct, cam.position);
        const look = spec.look ?? 'forward';
        if (look === 'aircraft' && target) {
          lookAt.copy(target);
        } else if (look === 'forward') {
          this.cameraPath.positionAt(ct + 0.5, a);
          b.subVectors(a, cam.position).setY(0).normalize();
          const yaw = sample(spec.yaw ?? 0, t) * (Math.PI / 180);
          const pitch = sample(spec.pitch ?? -5, t) * (Math.PI / 180);
          b.applyAxisAngle(THREE.Object3D.DEFAULT_UP, -yaw);
          lookAt
            .copy(cam.position)
            .addScaledVector(b, Math.cos(pitch) * 100)
            .add(c.set(0, Math.sin(pitch) * 100, 0));
        } else {
          const w = this._toWorld(look);
          lookAt.set(w.x, w.msl, w.z);
        }
        break;
      }
      case 'game': {
        // On the boom of the game's view, looking along it
        const view = this._gameView(t, cam.quaternion);
        cam.position.set(0, BOOM_HEIGHT, BOOM_DISTANCE).applyQuaternion(view).add(target);
        lookAt.set(0, 0, -100).applyQuaternion(view).add(cam.position);
        up = c.set(0, 1, 0).applyQuaternion(view);
        break;
      }
      default:
        throw new Error(`Unknown camera type ${spec.type}`);
    }

    // Looking at the point, the view's top towards `up`, then the Dutch angle and the shake
    const forward = a.subVectors(lookAt, cam.position);
    const distance = forward.length();
    forward.normalize();
    const right = b.crossVectors(forward, up).normalize();
    const camUp = c.crossVectors(right, forward).normalize();
    this._m.makeBasis(right, camUp, forward.clone().negate());
    cam.quaternion.setFromRotationMatrix(this._m);
    const amplitude = sample(spec.shake ?? 0, t) * (Math.PI / 180);
    const roll = sample(spec.roll ?? 0, t) * (Math.PI / 180);
    if (amplitude || roll) {
      const e = new THREE.Euler(
        shake(t, 1) * amplitude,
        shake(t, 2) * amplitude,
        roll + shake(t, 3) * amplitude * 0.5,
        'YXZ',
      );
      cam.quaternion.multiply(this._q.setFromEuler(e));
    }

    // Field of view, or the zoom that keeps the aircraft a share of the frame height
    if (spec.zoom !== undefined && target) {
      const share = sample(spec.zoom, t);
      const fov = 2 * Math.atan(15.3 / (2 * distance * share)) * (180 / Math.PI);
      cam.fov = Math.max(spec.zoomMin ?? 2, Math.min(spec.zoomMax ?? 60, fov));
    } else {
      cam.fov = sample(spec.fov ?? 55, t);
    }
  }
}

/** Zoom level of the elevation tiles the paths follow */
const ELEVATION_ZOOM = 13;

/** Fractional tile coordinates of a place at ELEVATION_ZOOM */
function tileOf(lat, lon) {
  const n = 2 ** ELEVATION_ZOOM;
  const r = (lat * Math.PI) / 180;
  return [((lon + 180) / 360) * n, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n];
}

/**
 * Ground elevation at a place (m, null where no tile loaded), from the
 * elevation tiles fetched first over the area around the given places
 * @param {import('../geo/ElevationProvider.js').default} provider
 * @param {{lat: number, lon: number}[]} places
 */
export async function elevationSampler(provider, places) {
  const valid = places.filter((p) => p && p.lat !== undefined);
  if (valid.length) {
    const xy = valid.map((p) => tileOf(p.lat, p.lon));
    const x0 = Math.floor(Math.min(...xy.map((v) => v[0]))) - 1;
    const x1 = Math.floor(Math.max(...xy.map((v) => v[0]))) + 1;
    const y0 = Math.floor(Math.min(...xy.map((v) => v[1]))) - 1;
    const y1 = Math.floor(Math.max(...xy.map((v) => v[1]))) + 1;
    const jobs = [];
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) jobs.push(provider.fetchHeightmap(x, y, ELEVATION_ZOOM).catch(() => null));
    }
    await Promise.all(jobs);
  }
  return (lat, lon) => {
    const [fx, fy] = tileOf(lat, lon);
    const tx = Math.floor(fx);
    const ty = Math.floor(fy);
    const map = provider._cache.get(`${ELEVATION_ZOOM}/${tx}/${ty}`);
    if (!map) return null;
    const px = Math.min((fx - tx) * 255, 254);
    const py = Math.min((fy - ty) * 255, 254);
    const ix = Math.floor(px);
    const iy = Math.floor(py);
    const ax = px - ix;
    const ay = py - iy;
    const h = (i, j) => map[(iy + j) * 256 + ix + i];
    return h(0, 0) * (1 - ax) * (1 - ay) + h(1, 0) * ax * (1 - ay) + h(0, 1) * (1 - ax) * ay + h(1, 1) * ax * ay;
  };
}

/**
 * Share of the aircraft's angular motion a released camera keeps, `s`
 * seconds after its release: from 1 down to `follow` over `span` (smoothstep)
 */
export function followShare(s, follow, span) {
  const x = Math.min(1, Math.max(0, s / span));
  return 1 - (1 - follow) * x * x * (3 - 2 * x);
}

function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function wrap(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function cloneFrame(frame) {
  return {
    position: frame.position.clone(),
    forward: frame.forward.clone(),
    up: frame.up.clone(),
    right: frame.right.clone(),
    level: { forward: frame.level.forward.clone(), up: frame.level.up.clone(), right: frame.level.right.clone() },
    bank: 0,
    load: 1,
    speed: 0,
  };
}
