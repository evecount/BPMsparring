import { INTENSITIES, PADS } from './config.js';
import { aspectDist } from './coords.js';

export const CALIBRATION_STORAGE_KEY = 'bpmsparring_calibration_v2';

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

export function isDeskLayout(profile, options = {}) {
  const deskMode = options.deskMode || 'auto'; // 'auto' | 'desk' | 'standing'
  if (deskMode === 'desk' || options.seated) return true;
  if (deskMode === 'standing') return false;
  return (profile.shoulderWidth ?? 0.22) >= 0.29;
}

/**
 * Build a non-overlapping 6-pad ring spread clear of the player's face & chest.
 * Automatically switches between wide edge-spread Desk layout (close to laptop)
 * and reach-scaled Standing layout (2m back), and supports real One-Arm mode.
 */
export function buildPadLayout(profile, options = {}) {
  const intensity = INTENSITIES[options.intensity || 'normal'] || INTENSITIES.normal;
  const seated = Boolean(options.seated);
  const oneArm = options.oneArm || 'off'; // 'off' | 'left' | 'right'
  const aspect = Math.max(0.5, options.aspect || 16 / 9);
  const desk = isDeskLayout(profile, options);

  const cx = clamp(profile.shoulderCenter?.x ?? 0.5, 0.28, 0.72);
  const cy = clamp(profile.shoulderCenter?.y ?? (desk ? 0.50 : 0.44), 0.25, 0.62);
  const sw = clamp(profile.shoulderWidth ?? (desk ? 0.34 : 0.22), 0.11, 0.45);
  const effectiveScale = Math.max(sw, (profile.faceWidth || sw * 0.45) * 2.1);

  let rawCoords;
  let radius;

  if (desk) {
    // Desk / close-range layout: spread pads cleanly to frame edges while keeping
    // top/bottom margins comfortably inside viewport.
    const leftEdgeInner = clamp(cx - Math.max(0.28, effectiveScale * 0.82), 0.14, 0.24);
    const leftEdgeOuter = clamp(cx - Math.max(0.35, effectiveScale * 0.96), 0.11, 0.18);
    const rightEdgeInner = clamp(cx + Math.max(0.28, effectiveScale * 0.82), 0.76, 0.86);
    const rightEdgeOuter = clamp(cx + Math.max(0.35, effectiveScale * 0.96), 0.82, 0.89);

    const yHigh = 0.23;
    const yMid = 0.49;
    const yLow = 0.74;

    rawCoords = {
      1: { x: leftEdgeInner, y: yHigh },
      2: { x: rightEdgeInner, y: yHigh },
      3: { x: leftEdgeOuter, y: yMid },
      4: { x: rightEdgeOuter, y: yMid },
      5: { x: leftEdgeInner, y: yLow },
      6: { x: rightEdgeInner, y: yLow },
    };
    radius = clamp(0.064 * intensity.padRadiusScale, 0.046, 0.074);
  } else {
    // Standing 2m layout: reach-scaled (informed by faceWidth) + strict face keep-out zone
    const envScale = intensity.envelopeScale;
    const reachLeft = clamp((profile.reach?.left ?? effectiveScale * 1.32) * envScale, effectiveScale * 0.80, 0.42);
    const reachRight = clamp((profile.reach?.right ?? effectiveScale * 1.32) * envScale, effectiveScale * 0.80, 0.42);
    const reachUp = clamp((profile.reach?.up ?? effectiveScale * 0.85) * envScale, effectiveScale * 0.52, 0.30);
    const reachDown = clamp((profile.reach?.down ?? effectiveScale * 0.76) * envScale, effectiveScale * 0.45, 0.28);

    const faceKeepOut = Math.max(effectiveScale * 0.68, 0.18);
    const sideInnerL = Math.max(faceKeepOut, reachLeft * 0.64);
    const sideOuterL = Math.max(faceKeepOut + 0.08, reachLeft * 0.98);
    const sideInnerR = Math.max(faceKeepOut, reachRight * 0.64);
    const sideOuterR = Math.max(faceKeepOut + 0.08, reachRight * 0.98);

    const yHigh = clamp(cy - reachUp * 0.84, 0.21, 0.40);
    const yMid = clamp(cy + 0.02, 0.32, 0.56);
    const yLow = clamp(cy + reachDown * 0.86, yMid + 0.15, 0.75);

    rawCoords = {
      1: { x: cx - sideInnerL, y: yHigh },
      2: { x: cx + sideInnerR, y: yHigh },
      3: { x: cx - sideOuterL, y: yMid },
      4: { x: cx + sideOuterR, y: yMid },
      5: { x: cx - sideInnerL * 0.96, y: yLow },
      6: { x: cx + sideInnerR * 0.96, y: yLow },
    };
    radius = clamp(effectiveScale * 0.245 * intensity.padRadiusScale, 0.044, 0.076);
  }

  // Clamp coordinates within strict viewport-safe margins first, then enforce aspect-correct non-overlap
  const ids = [1, 2, 3, 4, 5, 6];
  const prelim = {};
  for (const id of ids) {
    const p = rawCoords[id];
    const xMin = radius + 0.035;
    const xMax = 1 - radius - 0.035;
    const yMin = radius * aspect + 0.105;
    const yMax = 1 - radius * aspect - 0.105;
    prelim[id] = {
      x: clamp(p.x, xMin, xMax),
      y: clamp(p.y, Math.min(0.45, yMin), Math.max(0.55, yMax)),
    };
  }

  // Pairwise non-overlap in aspect-corrected width-normalized space (1:1 with drawn pixel circles)
  const minGap = 0.028;
  let minDist = Infinity;
  for (let i = 0; i < ids.length; i += 1) {
    for (let j = i + 1; j < ids.length; j += 1) {
      const a = prelim[ids[i]];
      const b = prelim[ids[j]];
      const d = aspectDist(a.x, a.y, b.x, b.y, aspect);
      if (d < minDist) minDist = d;
    }
  }
  const maxSafeRadius = (minDist - minGap) * 0.5;
  if (maxSafeRadius > 0.028 && radius > maxSafeRadius) {
    radius = maxSafeRadius;
  }

  const pads = {};
  for (const id of ids) {
    const meta = PADS[id];
    const p = prelim[id];
    const disabled =
      (oneArm === 'left' && meta.side !== 'left') ||
      (oneArm === 'right' && meta.side !== 'right');
    const assignedHand = oneArm === 'off' ? meta.hand : oneArm;

    const xMin = radius + 0.035;
    const xMax = 1 - radius - 0.035;
    const yMin = radius * aspect + 0.10;
    const yMax = 1 - radius * aspect - 0.10;

    pads[id] = {
      ...meta,
      expectedHand: assignedHand,
      disabled,
      x: clamp(p.x, xMin, xMax),
      y: clamp(p.y, Math.min(0.45, yMin), Math.max(0.55, yMax)),
      r: radius,
    };
  }

  return pads;
}

/**
 * Compute continuous reach envelope driven by shoulderWidth & faceWidth.
 * Stepping farther from the camera shrinks faceWidth -> widens workout envelope;
 * sitting close enlarges faceWidth -> tightens spread within reachable desk bounds.
 */
export function computeReachEnvelope(profile, options = {}) {
  const intensity = INTENSITIES[options.intensity || 'normal'] || INTENSITIES.normal;
  const aspect = Math.max(0.5, options.aspect || 16 / 9);
  const desk = isDeskLayout(profile, options);

  const cx = clamp(profile.shoulderCenter?.x ?? 0.5, 0.28, 0.72);
  const cy = clamp(profile.shoulderCenter?.y ?? (desk ? 0.50 : 0.44), 0.25, 0.62);
  const sw = clamp(profile.shoulderWidth ?? (desk ? 0.34 : 0.22), 0.11, 0.45);
  const fw = clamp(profile.faceWidth || sw * 0.45, 0.05, 0.26);
  const effectiveScale = Math.max(sw, fw * 2.1);

  // Distance-as-difficulty dial: smaller faceWidth (~0.06 far back) -> up to ~1.25x reach dial;
  // larger faceWidth (~0.18 close desk) -> compact reach dial
  const distanceDial = clamp(0.14 / Math.max(0.06, fw), 0.78, 1.28);

  const padR = desk
    ? clamp(0.064 * intensity.padRadiusScale, 0.046, 0.074)
    : clamp(effectiveScale * 0.245 * intensity.padRadiusScale, 0.044, 0.076);

  const envScale = intensity.envelopeScale * (desk ? 1.0 : distanceDial);
  const reachLeft = clamp((profile.reach?.left ?? effectiveScale * 1.32) * envScale, 0.22, 0.43);
  const reachRight = clamp((profile.reach?.right ?? effectiveScale * 1.32) * envScale, 0.22, 0.43);
  const reachUp = clamp((profile.reach?.up ?? effectiveScale * 0.88) * envScale, 0.18, 0.34);
  const reachDown = clamp((profile.reach?.down ?? effectiveScale * 0.80) * envScale, 0.16, 0.32);

  const xMinSafe = padR + 0.035;
  const xMaxSafe = 1 - padR - 0.035;
  const yMinSafe = Math.min(0.42, padR * aspect + 0.10);
  const yMaxSafe = Math.max(0.58, 1 - padR * aspect - 0.10);

  const minX = clamp(cx - reachLeft, xMinSafe, cx - 0.14);
  const maxX = clamp(cx + reachRight, cx + 0.14, xMaxSafe);
  const minY = clamp(cy - reachUp, yMinSafe, cy - 0.08);
  const maxY = clamp(cy + reachDown, cy + 0.08, yMaxSafe);
  const keepOutR = clamp(Math.max(effectiveScale * 0.62, 0.15), 0.14, 0.25);

  return {
    cx,
    cy,
    minX,
    maxX,
    minY,
    maxY,
    keepOutR,
    padR,
    desk,
    effectiveScale,
    distanceDial,
  };
}

/**
 * Sample a reachable spawn-anywhere pad position inside the player's reach envelope,
 * keeping clear of the center face keep-out circle, viewport edges, and sibling pads.
 */
export function sampleRandomPadPosition(padId, profile, existingPads = {}, options = {}) {
  const aspect = Math.max(0.5, options.aspect || 16 / 9);
  const env = computeReachEnvelope(profile, options);
  const basePad = existingPads[padId];
  const r = basePad?.r ?? env.padR;

  const xMin = r + 0.035;
  const xMax = 1 - r - 0.035;
  const yMin = Math.min(0.45, r * aspect + 0.10);
  const yMax = Math.max(0.55, 1 - r * aspect - 0.10);

  const isOdd = Number(padId) % 2 === 1;
  // Bias slightly toward natural side while allowing rich cross-court spawns
  const spanX = Math.max(0.08, env.maxX - env.minX);
  const spanY = Math.max(0.08, env.maxY - env.minY);

  for (let attempt = 0; attempt < 24; attempt += 1) {
    const sideBias = attempt < 16 ? (isOdd ? 0.15 : 0.85) : 0.5;
    const rx = env.minX + spanX * clamp(sideBias * 0.35 + Math.random() * 0.65, 0, 1);
    const ry = env.minY + spanY * Math.random();
    const x = clamp(rx, xMin, xMax);
    const y = clamp(ry, yMin, yMax);

    if (aspectDist(x, y, env.cx, env.cy, aspect) < env.keepOutR) continue;

    let overlaps = false;
    for (const other of Object.values(existingPads)) {
      if (!other || other.id === padId) continue;
      const minSep = r + (other.r || r) + 0.025;
      if (aspectDist(x, y, other.x, other.y, aspect) < minSep) {
        overlaps = true;
        break;
      }
    }
    if (!overlaps) {
      return { x, y };
    }
  }

  return basePad
    ? { x: clamp(basePad.x, xMin, xMax), y: clamp(basePad.y, yMin, yMax) }
    : { x: clamp(isOdd ? env.minX + 0.06 : env.maxX - 0.06, xMin, xMax), y: clamp(env.cy, yMin, yMax) };
}

/**
 * Gently drift pads along smooth phase-offset Lissajous or Tai Chi figure-8 paths
 * while applying any spawn-anywhere padOverrides and keeping strictly inside viewport margins.
 */
export function applyPadDrift(
  pads,
  nowMs,
  enabled,
  aspect = 16 / 9,
  patternMode = 'random',
  padOverrides = null
) {
  if (!pads) return pads;
  const shouldDrift = Boolean(enabled) || patternMode === 'taichi';
  if (!shouldDrift && (!padOverrides || Object.keys(padOverrides).length === 0)) {
    return pads;
  }

  const t = nowMs / 1000;
  const drifted = {};
  for (const idStr of Object.keys(pads)) {
    const pad = pads[idStr];
    const id = pad.id;
    const ov = padOverrides && padOverrides[idStr];
    const baseX = ov && typeof ov.x === 'number' ? ov.x : pad.x;
    const baseY = ov && typeof ov.y === 'number' ? ov.y : pad.y;

    let dx = 0;
    let dy = 0;
    if (patternMode === 'taichi') {
      const phase = id * 1.15;
      dx = 0.085 * Math.sin(t * 0.42 + phase);
      dy = 0.095 * Math.sin(t * 0.21 + phase) * Math.cos(t * 0.21 + phase);
    } else if (enabled) {
      dx = 0.032 * Math.sin(t * 0.55 + id * 1.3);
      dy = 0.038 * Math.cos(t * 0.48 + id * 1.9);
    }

    const xMin = pad.r + 0.035;
    const xMax = 1 - pad.r - 0.035;
    const yMin = pad.r * aspect + 0.10;
    const yMax = 1 - pad.r * aspect - 0.10;

    drifted[idStr] = {
      ...pad,
      x: clamp(baseX + dx, xMin, xMax),
      y: clamp(baseY + dy, Math.min(0.45, yMin), Math.max(0.55, yMax)),
    };
  }
  return drifted;
}

export function computeDefaultProfile(seated = false, oneArm = 'off') {
  return {
    shoulderCenter: { x: 0.5, y: seated ? 0.54 : 0.44 },
    shoulderWidth: seated ? 0.33 : 0.22,
    guardLeft: { x: 0.41, y: 0.5 },
    guardRight: { x: 0.59, y: 0.5 },
    reach: {
      left: 0.30,
      right: 0.30,
      up: 0.22,
      down: seated ? 0.16 : 0.20,
    },
    seated,
    oneArm,
    source: 'default',
    updatedAt: Date.now(),
  };
}

export class CalibrationManager {
  constructor() {
    this.profile = this.loadSavedProfile() || computeDefaultProfile(false, 'off');
    this.step = 'IDLE'; // 'FRAME' | 'GUARD' | 'REACH' | 'CONFIRM' | 'DONE' | 'IDLE'
    this.seated = false;
    this.oneArm = 'off';
    this.intensity = 'normal';
    this.deskMode = 'auto';
    this.aspect = 16 / 9;

    this.stepStartedAt = 0;
    this.steadyMs = 0;
    this.lastStepTickMs = 0;

    this.guardSamples = [];
    this.reachIndex = 0;
    this.reachTargets = [];
    this.reachMetrics = { left: 0.28, right: 0.28, up: 0.20, down: 0.18 };
    this.reachHoldStartMs = 0;

    this.confirmPads = null;
    this.confirmIndex = 0;
    this.confirmOrder = [1, 2, 3, 4, 5, 6];
    this.confirmPadStartMs = 0;
    this.lowLightWarning = false;

    this.liveCenter = { ...this.profile.shoulderCenter };
    this.liveShoulderWidth = this.profile.shoulderWidth;
    this.liveFaceWidth = this.profile.faceWidth || this.profile.shoulderWidth * 0.45;
  }

  loadSavedProfile() {
    try {
      if (typeof localStorage === 'undefined') return null;
      const raw = localStorage.getItem(CALIBRATION_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.shoulderCenter || !parsed.shoulderWidth) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  saveProfile(profile) {
    this.profile = profile;
    this.liveCenter = { ...profile.shoulderCenter };
    this.liveShoulderWidth = profile.shoulderWidth;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(CALIBRATION_STORAGE_KEY, JSON.stringify(profile));
      }
    } catch {
      // Ignore storage quota / private mode issues
    }
  }

  start({
    seated = false,
    oneArm = 'off',
    intensity = 'normal',
    deskMode = 'auto',
    aspect = 16 / 9,
  } = {}) {
    this.seated = seated;
    this.oneArm = oneArm;
    this.intensity = intensity;
    this.deskMode = deskMode;
    this.aspect = aspect;

    this.step = 'FRAME';
    this.stepStartedAt = performance.now();
    this.lastStepTickMs = this.stepStartedAt;
    this.steadyMs = 0;
    this.guardSamples = [];
    this.reachIndex = 0;
    this.reachHoldStartMs = 0;
    this.lowLightWarning = false;
    this.confirmIndex = 0;
    this.confirmOrder =
      oneArm === 'left'
        ? [1, 3, 5]
        : oneArm === 'right'
          ? [2, 4, 6]
          : [1, 2, 3, 4, 5, 6];
  }

  _buildReachDots(center, sw) {
    const desk = sw >= 0.29 || this.seated || this.deskMode === 'desk';
    const dx = desk ? clamp(sw * 1.05, 0.28, 0.38) : clamp(sw * 1.25, 0.20, 0.36);
    const dyUp = desk ? 0.24 : clamp(sw * 0.85, 0.14, 0.26);
    const dyDown = desk ? 0.22 : clamp(sw * 0.75, 0.12, 0.24);

    const dots = [
      { id: 'lh', label: 'Left High', hand: 'left', x: clamp(center.x - dx, 0.10, 0.36), y: clamp(center.y - dyUp, 0.14, 0.42) },
      { id: 'rh', label: 'Right High', hand: 'right', x: clamp(center.x + dx, 0.64, 0.90), y: clamp(center.y - dyUp, 0.14, 0.42) },
      { id: 'll', label: 'Left Low', hand: 'left', x: clamp(center.x - dx * 0.95, 0.10, 0.36), y: clamp(center.y + dyDown, 0.46, 0.82) },
      { id: 'rl', label: 'Right Low', hand: 'right', x: clamp(center.x + dx * 0.95, 0.64, 0.90), y: clamp(center.y + dyDown, 0.46, 0.82) },
    ];
    if (this.oneArm === 'left') return dots.filter((d) => d.hand === 'left');
    if (this.oneArm === 'right') return dots.filter((d) => d.hand === 'right');
    return dots;
  }

  skipOrAcceptCurrentStep(nowMs = performance.now()) {
    if (this.step === 'FRAME') {
      this._enterGuard(nowMs);
    } else if (this.step === 'GUARD') {
      this._finishGuard(nowMs);
    } else if (this.step === 'REACH') {
      this._advanceReachDot(nowMs);
    } else if (this.step === 'CONFIRM') {
      this.step = 'DONE';
      this.saveProfile(this.profile);
    }
  }

  _enterGuard(nowMs) {
    this.step = 'GUARD';
    this.stepStartedAt = nowMs;
    this.steadyMs = 0;
    this.guardSamples = [];
  }

  _finishGuard(nowMs) {
    let cx = 0.5;
    let cy = this.seated ? 0.54 : 0.45;
    let sw = 0.24;
    let guardLeft = { x: 0.41, y: 0.5 };
    let guardRight = { x: 0.59, y: 0.5 };

    if (this.guardSamples.length > 0) {
      const n = this.guardSamples.length;
      cx = this.guardSamples.reduce((s, a) => s + a.cx, 0) / n;
      cy = this.guardSamples.reduce((s, a) => s + a.cy, 0) / n;
      sw = this.guardSamples.reduce((s, a) => s + a.sw, 0) / n;
      const lwList = this.guardSamples.filter((a) => a.lw);
      if (lwList.length > 0) {
        guardLeft = {
          x: lwList.reduce((s, a) => s + a.lw.x, 0) / lwList.length,
          y: lwList.reduce((s, a) => s + a.lw.y, 0) / lwList.length,
        };
      }
      const rwList = this.guardSamples.filter((a) => a.rw);
      if (rwList.length > 0) {
        guardRight = {
          x: rwList.reduce((s, a) => s + a.rw.x, 0) / rwList.length,
          y: rwList.reduce((s, a) => s + a.rw.y, 0) / rwList.length,
        };
      }
    }

    this.profile = {
      ...this.profile,
      shoulderCenter: { x: cx, y: cy },
      shoulderWidth: clamp(sw, 0.11, 0.44),
      guardLeft,
      guardRight,
      seated: this.seated,
      oneArm: this.oneArm,
      source: 'calibrated',
    };

    this.reachTargets = this._buildReachDots(this.profile.shoulderCenter, this.profile.shoulderWidth);
    this.reachIndex = 0;
    this.reachHoldStartMs = nowMs;
    this.reachMetrics = {
      left: this.profile.shoulderWidth * 1.25,
      right: this.profile.shoulderWidth * 1.25,
      up: this.profile.shoulderWidth * 0.85,
      down: this.profile.shoulderWidth * 0.75,
    };
    this.step = 'REACH';
    this.stepStartedAt = nowMs;
  }

  _recordReachSample(wrist) {
    const dot = this.reachTargets[this.reachIndex];
    if (!dot || !wrist) return;
    const cx = this.profile.shoulderCenter.x;
    const cy = this.profile.shoulderCenter.y;
    const dx = Math.abs(wrist.x - cx);
    const dy = wrist.y - cy;

    if (dot.hand === 'left') {
      this.reachMetrics.left = Math.max(this.reachMetrics.left * 0.45, dx);
    } else {
      this.reachMetrics.right = Math.max(this.reachMetrics.right * 0.45, dx);
    }

    if (dot.id === 'lh' || dot.id === 'rh') {
      this.reachMetrics.up = Math.max(this.reachMetrics.up * 0.5, Math.max(0.10, -dy));
    } else {
      this.reachMetrics.down = Math.max(this.reachMetrics.down * 0.5, Math.max(0.08, dy));
    }
  }

  _advanceReachDot(nowMs) {
    this.reachIndex += 1;
    this.reachHoldStartMs = nowMs;
    if (this.reachIndex >= this.reachTargets.length) {
      this.profile = {
        ...this.profile,
        reach: { ...this.reachMetrics },
        updatedAt: Date.now(),
      };
      this.saveProfile(this.profile);
      this.confirmPads = buildPadLayout(this.profile, {
        intensity: this.intensity,
        seated: this.seated,
        oneArm: this.oneArm,
        deskMode: this.deskMode,
        aspect: this.aspect,
      });
      this.confirmIndex = 0;
      this.confirmPadStartMs = nowMs;
      this.step = 'CONFIRM';
      this.stepStartedAt = nowMs;
    }
  }

  _namedWrist(frame, hand) {
    if (this.oneArm === 'left') return frame.leftWrist;
    if (this.oneArm === 'right') return frame.rightWrist;
    return hand === 'left' ? frame.leftWrist : frame.rightWrist;
  }

  update(frame, brightness, nowMs = performance.now(), aspect = this.aspect) {
    this.aspect = aspect;
    const dt = Math.max(0, Math.min(100, nowMs - this.lastStepTickMs));
    this.lastStepTickMs = nowMs;
    if (typeof brightness === 'number') {
      this.lowLightWarning = brightness < 45;
    }

    if (this.step === 'IDLE' || this.step === 'DONE') {
      return this.getUiState(nowMs);
    }

    const pose = frame.pose;

    if (this.step === 'FRAME') {
      const shouldersOk =
        pose &&
        pose.hasShoulders &&
        pose.shoulderWidth >= 0.10 &&
        pose.shoulderWidth <= 0.45 &&
        pose.nose.visibility >= 0.4;

      if (shouldersOk) {
        this.steadyMs += dt;
      } else {
        this.steadyMs = Math.max(0, this.steadyMs - dt * 0.5);
      }

      if (this.steadyMs >= 1000) {
        this._enterGuard(nowMs);
      }
    } else if (this.step === 'GUARD') {
      if (pose && pose.hasShoulders) {
        this.guardSamples.push({
          cx: pose.shoulderCenter.x,
          cy: pose.shoulderCenter.y,
          sw: pose.shoulderWidth,
          lw: frame.leftWrist ? { x: frame.leftWrist.x, y: frame.leftWrist.y } : null,
          rw: frame.rightWrist ? { x: frame.rightWrist.x, y: frame.rightWrist.y } : null,
        });
        this.steadyMs += dt;
      }
      if (this.steadyMs >= 1100) {
        this._finishGuard(nowMs);
      }
    } else if (this.step === 'REACH') {
      const dot = this.reachTargets[this.reachIndex];
      if (dot) {
        const wrist = this._namedWrist(frame, dot.hand);
        const hitRadius = Math.max(0.08, this.profile.shoulderWidth * 0.36);
        const elapsedOnDot = nowMs - this.reachHoldStartMs;

        if (wrist && aspectDist(wrist.x, wrist.y, dot.x, dot.y, this.aspect) <= hitRadius) {
          this._recordReachSample(wrist);
          this._advanceReachDot(nowMs);
        } else if (elapsedOnDot >= 3600) {
          if (wrist) this._recordReachSample(wrist);
          this._advanceReachDot(nowMs);
        }
      }
    } else if (this.step === 'CONFIRM') {
      const targetId = this.confirmOrder[this.confirmIndex];
      const pad = this.confirmPads && this.confirmPads[targetId];
      if (pad) {
        const wrist = this._namedWrist(frame, pad.expectedHand);
        const hitPad =
          wrist && aspectDist(wrist.x, wrist.y, pad.x, pad.y, this.aspect) <= pad.r;
        const timedOut = nowMs - this.confirmPadStartMs >= 5000;

        if (hitPad || timedOut) {
          this.confirmIndex += 1;
          this.confirmPadStartMs = nowMs;
          if (this.confirmIndex >= this.confirmOrder.length) {
            this.step = 'DONE';
            this.saveProfile(this.profile);
          }
          return {
            ...this.getUiState(nowMs),
            confirmedPadId: hitPad ? targetId : null,
          };
        }
      }
    }

    return this.getUiState(nowMs);
  }

  getUiState(nowMs = performance.now()) {
    let prompt = '';
    let subPrompt = '';
    let progress = 0;
    let activeDot = null;
    let activeConfirmPadId = null;

    if (this.step === 'FRAME') {
      prompt = 'Face your camera with shoulders in frame.';
      subPrompt = this.lowLightWarning
        ? 'Room looks dim — face a light if tracking flickers.'
        : 'Works sitting at your desk or standing 2 m back — hold 1 second.';
      progress = clamp(this.steadyMs / 1000, 0, 1);
    } else if (this.step === 'GUARD') {
      prompt = 'Guard up — fists near chest level.';
      subPrompt = 'Measuring your shoulder center and reach scale…';
      progress = clamp(this.steadyMs / 1100, 0, 1);
    } else if (this.step === 'REACH') {
      activeDot = this.reachTargets[this.reachIndex] || null;
      prompt = activeDot
        ? `Touch "${activeDot.label}" with your ${activeDot.hand.toUpperCase()} fist.`
        : 'Measuring reach…';
      subPrompt = `Dot ${Math.min(this.reachIndex + 1, this.reachTargets.length)} of ${this.reachTargets.length} (auto-advances in 3.6s)`;
      progress = clamp((nowMs - this.reachHoldStartMs) / 3600, 0, 1);
    } else if (this.step === 'CONFIRM') {
      activeConfirmPadId = this.confirmOrder[this.confirmIndex] || null;
      const pad = this.confirmPads && activeConfirmPadId ? this.confirmPads[activeConfirmPadId] : null;
      prompt = pad
        ? `Punch Pad ${pad.id} (${pad.name}) with your ${pad.expectedHand.toUpperCase()} fist!`
        : 'Calibration complete!';
      subPrompt = `Pad ${Math.min(this.confirmIndex + 1, this.confirmOrder.length)} of ${this.confirmOrder.length}`;
      progress = this.confirmIndex / this.confirmOrder.length;
    }

    return {
      step: this.step,
      prompt,
      subPrompt,
      progress,
      activeDot,
      activeConfirmPadId,
      confirmPads: this.confirmPads,
      lowLightWarning: this.lowLightWarning,
    };
  }

  getActivePads(options = {}) {
    const prof = {
      ...this.profile,
      shoulderCenter: this.liveCenter,
      shoulderWidth: this.liveShoulderWidth,
      faceWidth: this.liveFaceWidth,
    };
    return buildPadLayout(prof, {
      intensity: options.intensity ?? this.intensity,
      seated: options.seated ?? this.seated,
      oneArm: options.oneArm ?? this.oneArm,
      deskMode: options.deskMode ?? this.deskMode,
      aspect: options.aspect ?? this.aspect,
    });
  }

  updateLiveFraming(pose, allowDrift = true) {
    if (!allowDrift || !pose || !pose.hasShoulders) return false;
    const dx = pose.shoulderCenter.x - this.liveCenter.x;
    const dy = pose.shoulderCenter.y - this.liveCenter.y;
    const dSw = pose.shoulderWidth - this.liveShoulderWidth;
    const dFw = (pose.faceWidth || pose.shoulderWidth * 0.45) - this.liveFaceWidth;
    const alpha = 0.04;
    this.liveCenter.x = clamp(this.liveCenter.x + dx * alpha, 0.28, 0.72);
    this.liveCenter.y = clamp(this.liveCenter.y + dy * alpha, 0.25, 0.62);
    this.liveShoulderWidth = clamp(this.liveShoulderWidth + dSw * alpha, 0.11, 0.44);
    this.liveFaceWidth = clamp(this.liveFaceWidth + dFw * alpha, 0.05, 0.26);
    return true;
  }

  resetLiveCenter() {
    this.liveCenter = { ...this.profile.shoulderCenter };
    this.liveShoulderWidth = this.profile.shoulderWidth;
    this.liveFaceWidth = this.profile.faceWidth || this.profile.shoulderWidth * 0.45;
  }
}
