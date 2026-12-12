import { INTENSITIES, PADS } from './config.js';

export const CALIBRATION_STORAGE_KEY = 'bpmsparring_calibration_v1';

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

/**
 * Pure helper to build a non-overlapping 6-pad ring inside the measured reach envelope.
 * Left pads (1, 3, 5) sit strictly left of center; Right pads (2, 4, 6) sit right of center.
 * Center stays empty for the score/streak readout and to prevent resting-guard false hits.
 */
export function buildPadLayout(profile, options = {}) {
  const intensity = INTENSITIES[options.intensity || 'normal'] || INTENSITIES.normal;
  const seated = Boolean(options.seated);
  const oneArm = options.oneArm || 'off'; // 'off' | 'left' | 'right'

  const cx = clamp(profile.shoulderCenter?.x ?? 0.5, 0.25, 0.75);
  const cy = clamp(profile.shoulderCenter?.y ?? 0.45, 0.25, 0.65);
  const sw = clamp(profile.shoulderWidth ?? 0.22, 0.10, 0.42);

  const envScale = intensity.envelopeScale;
  const reachLeft = clamp((profile.reach?.left ?? sw * 1.15) * envScale, sw * 0.68, 0.40);
  const reachRight = clamp((profile.reach?.right ?? sw * 1.15) * envScale, sw * 0.68, 0.40);
  const reachUp = clamp((profile.reach?.up ?? sw * 0.80) * envScale, sw * 0.45, 0.30);
  const reachDown = seated
    ? clamp((profile.reach?.down ?? sw * 0.42) * envScale * 0.65, sw * 0.24, 0.16)
    : clamp((profile.reach?.down ?? sw * 0.72) * envScale, sw * 0.40, 0.28);

  const armNarrow = oneArm === 'off' ? 1.0 : 0.82;
  const sideInnerL = Math.max(sw * 0.44, reachLeft * 0.52) * armNarrow;
  const sideOuterL = Math.max(sw * 0.78, reachLeft * 0.96) * armNarrow;
  const sideInnerR = Math.max(sw * 0.44, reachRight * 0.52) * armNarrow;
  const sideOuterR = Math.max(sw * 0.78, reachRight * 0.96) * armNarrow;

  const yHigh = clamp(cy - reachUp * 0.85, 0.12, 0.44);
  const yMid = clamp(cy + (seated ? 0.01 : 0.03), 0.26, 0.62);
  const yLow = seated
    ? clamp(cy + reachDown * 0.72, yMid + 0.08, 0.72)
    : clamp(cy + reachDown * 0.92, yMid + 0.11, 0.84);

  const rawCoords = {
    1: { x: cx - sideInnerL, y: yHigh },
    2: { x: cx + sideInnerR, y: yHigh },
    3: { x: cx - sideOuterL, y: yMid },
    4: { x: cx + sideOuterR, y: yMid },
    5: { x: cx - sideInnerL * 0.92, y: yLow },
    6: { x: cx + sideInnerR * 0.92, y: yLow },
  };

  let radius = clamp(sw * 0.255 * intensity.padRadiusScale, 0.042, 0.088);

  // Enforce a clear non-overlapping gap between every pair of pads
  const minGap = 0.024;
  let minDist = Infinity;
  const ids = Object.keys(rawCoords);
  for (let i = 0; i < ids.length; i += 1) {
    for (let j = i + 1; j < ids.length; j += 1) {
      const a = rawCoords[ids[i]];
      const b = rawCoords[ids[j]];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < minDist) minDist = d;
    }
  }
  const maxSafeRadius = (minDist - minGap) * 0.5;
  if (maxSafeRadius > 0.028 && radius > maxSafeRadius) {
    radius = maxSafeRadius;
  }

  const pads = {};
  for (const idStr of ids) {
    const id = Number(idStr);
    const meta = PADS[id];
    const p = rawCoords[idStr];
    const assignedHand = oneArm === 'off' ? meta.hand : oneArm;
    pads[id] = {
      ...meta,
      expectedHand: assignedHand,
      x: clamp(p.x, radius + 0.02, 1 - radius - 0.02),
      y: clamp(p.y, radius + 0.05, 1 - radius - 0.03),
      r: radius,
    };
  }

  return pads;
}

export function computeDefaultProfile(seated = false, oneArm = 'off') {
  return {
    shoulderCenter: { x: 0.5, y: seated ? 0.46 : 0.44 },
    shoulderWidth: 0.22,
    guardLeft: { x: 0.41, y: 0.48 },
    guardRight: { x: 0.59, y: 0.48 },
    reach: {
      left: 0.26,
      right: 0.26,
      up: 0.19,
      down: seated ? 0.11 : 0.17,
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

    this.stepStartedAt = 0;
    this.steadyMs = 0;
    this.lastStepTickMs = 0;

    // Collected samples during calibration
    this.guardSamples = [];
    this.reachIndex = 0;
    this.reachTargets = [];
    this.reachMetrics = { left: 0.24, right: 0.24, up: 0.18, down: 0.16 };
    this.reachHoldStartMs = 0;

    // Confirm stage: 6 pads, hit each once
    this.confirmPads = null;
    this.confirmIndex = 0;
    this.confirmOrder = [1, 2, 3, 4, 5, 6];
    this.lowLightWarning = false;

    this.liveCenter = { ...this.profile.shoulderCenter };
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
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(CALIBRATION_STORAGE_KEY, JSON.stringify(profile));
      }
    } catch {
      // Ignore storage quota / private mode issues
    }
  }

  hasSavedProfile() {
    return Boolean(this.loadSavedProfile());
  }

  start({ seated = false, oneArm = 'off', intensity = 'normal' } = {}) {
    this.seated = seated;
    this.oneArm = oneArm;
    this.intensity = intensity;
    this.step = 'FRAME';
    this.stepStartedAt = performance.now();
    this.lastStepTickMs = this.stepStartedAt;
    this.steadyMs = 0;
    this.guardSamples = [];
    this.reachIndex = 0;
    this.reachHoldStartMs = 0;
    this.lowLightWarning = false;
    this.confirmIndex = 0;
    this.confirmOrder = seated ? [1, 2, 3, 4] : [1, 2, 3, 4, 5, 6];
  }

  _buildReachDots(center, sw) {
    const dx = clamp(sw * 1.15, 0.16, 0.34);
    const dyUp = clamp(sw * 0.78, 0.10, 0.24);
    const dyDown = this.seated ? clamp(sw * 0.35, 0.05, 0.12) : clamp(sw * 0.68, 0.09, 0.22);

    return [
      { id: 'lh', label: 'Left High', hand: 'left', x: clamp(center.x - dx, 0.08, 0.45), y: clamp(center.y - dyUp, 0.10, 0.45) },
      { id: 'rh', label: 'Right High', hand: 'right', x: clamp(center.x + dx, 0.55, 0.92), y: clamp(center.y - dyUp, 0.10, 0.45) },
      { id: 'll', label: 'Left Low', hand: 'left', x: clamp(center.x - dx * 0.92, 0.08, 0.45), y: clamp(center.y + dyDown, 0.36, 0.85) },
      { id: 'rl', label: 'Right Low', hand: 'right', x: clamp(center.x + dx * 0.92, 0.55, 0.92), y: clamp(center.y + dyDown, 0.36, 0.85) },
    ];
  }

  skipOrAcceptCurrentStep(nowMs = performance.now()) {
    if (this.step === 'FRAME') {
      this._enterGuard(nowMs);
    } else if (this.step === 'GUARD') {
      this._finishGuard(nowMs);
    } else if (this.step === 'REACH') {
      this._recordReachSample(null);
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
    let cy = this.seated ? 0.46 : 0.44;
    let sw = 0.22;
    let guardLeft = { x: 0.41, y: 0.48 };
    let guardRight = { x: 0.59, y: 0.48 };

    if (this.guardSamples.length > 0) {
      const n = this.guardSamples.length;
      cx = this.guardSamples.reduce((s, a) => s + a.cx, 0) / n;
      cy = this.guardSamples.reduce((s, a) => s + a.cy, 0) / n;
      sw = this.guardSamples.reduce((s, a) => s + a.sw, 0) / n;
      const lwCount = this.guardSamples.filter((a) => a.lw).length;
      if (lwCount > 0) {
        guardLeft = {
          x: this.guardSamples.filter((a) => a.lw).reduce((s, a) => s + a.lw.x, 0) / lwCount,
          y: this.guardSamples.filter((a) => a.lw).reduce((s, a) => s + a.lw.y, 0) / lwCount,
        };
      }
      const rwCount = this.guardSamples.filter((a) => a.rw).length;
      if (rwCount > 0) {
        guardRight = {
          x: this.guardSamples.filter((a) => a.rw).reduce((s, a) => s + a.rw.x, 0) / rwCount,
          y: this.guardSamples.filter((a) => a.rw).reduce((s, a) => s + a.rw.y, 0) / rwCount,
        };
      }
    }

    this.profile = {
      ...this.profile,
      shoulderCenter: { x: cx, y: cy },
      shoulderWidth: clamp(sw, 0.11, 0.38),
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
      left: this.profile.shoulderWidth * 1.15,
      right: this.profile.shoulderWidth * 1.15,
      up: this.profile.shoulderWidth * 0.78,
      down: this.seated ? this.profile.shoulderWidth * 0.38 : this.profile.shoulderWidth * 0.68,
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
      this.reachMetrics.left = Math.max(this.reachMetrics.left * 0.4, dx);
    } else {
      this.reachMetrics.right = Math.max(this.reachMetrics.right * 0.4, dx);
    }

    if (dot.id === 'lh' || dot.id === 'rh') {
      this.reachMetrics.up = Math.max(this.reachMetrics.up * 0.5, Math.max(0.08, -dy));
    } else {
      this.reachMetrics.down = Math.max(this.reachMetrics.down * 0.5, Math.max(0.06, dy));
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
      });
      this.confirmIndex = 0;
      this.step = 'CONFIRM';
      this.stepStartedAt = nowMs;
    }
  }

  update(frame, brightness, nowMs = performance.now()) {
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
      const hipsVisible =
        this.seated ||
        (pose &&
          pose.leftHip.visibility >= 0.35 &&
          pose.rightHip.visibility >= 0.35);
      const shouldersOk =
        pose &&
        pose.hasShoulders &&
        pose.shoulderWidth >= 0.10 &&
        pose.shoulderWidth <= 0.38 &&
        pose.nose.visibility >= 0.4;

      if (shouldersOk && hipsVisible) {
        this.steadyMs += dt;
      } else {
        this.steadyMs = Math.max(0, this.steadyMs - dt * 0.5);
      }

      if (this.steadyMs >= 1100) {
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
      if (this.steadyMs >= 1200) {
        this._finishGuard(nowMs);
      }
    } else if (this.step === 'REACH') {
      const dot = this.reachTargets[this.reachIndex];
      if (dot) {
        const wrists = [frame.leftWrist, frame.rightWrist].filter(Boolean);
        let bestWrist = null;
        let bestDist = Infinity;
        for (const w of wrists) {
          const d = Math.hypot(w.x - dot.x, w.y - dot.y);
          if (d < bestDist) {
            bestDist = d;
            bestWrist = w;
          }
        }

        const hitRadius = this.profile.shoulderWidth * 0.42;
        const elapsedOnDot = nowMs - this.reachHoldStartMs;

        if (bestWrist && bestDist <= hitRadius) {
          this._recordReachSample(bestWrist);
          this._advanceReachDot(nowMs);
        } else if (elapsedOnDot >= 3600) {
          // Record comfortable reach achieved after 3.6s even if dot was slightly far
          if (bestWrist) this._recordReachSample(bestWrist);
          this._advanceReachDot(nowMs);
        }
      }
    } else if (this.step === 'CONFIRM') {
      const targetId = this.confirmOrder[this.confirmIndex];
      const pad = this.confirmPads && this.confirmPads[targetId];
      if (pad) {
        const wrists = [frame.leftWrist, frame.rightWrist].filter(Boolean);
        for (const w of wrists) {
          if (Math.hypot(w.x - pad.x, w.y - pad.y) <= pad.r) {
            this.confirmIndex += 1;
            if (this.confirmIndex >= this.confirmOrder.length) {
              this.step = 'DONE';
              this.saveProfile(this.profile);
            }
            return {
              ...this.getUiState(nowMs),
              confirmedPadId: targetId,
            };
          }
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
      prompt = this.seated
        ? 'Sit comfortably so your head and shoulders are in frame.'
        : 'Stand back until your head and hips are in frame.';
      subPrompt = this.lowLightWarning
        ? 'Room looks dim — face a light if tracking flickers.'
        : 'Hold steady for 1 second.';
      progress = clamp(this.steadyMs / 1100, 0, 1);
    } else if (this.step === 'GUARD') {
      prompt = 'Guard up — fists near your chest.';
      subPrompt = 'Measuring your shoulder center and reach scale…';
      progress = clamp(this.steadyMs / 1200, 0, 1);
    } else if (this.step === 'REACH') {
      activeDot = this.reachTargets[this.reachIndex] || null;
      prompt = 'Touch the glowing dot comfortably. Do not stretch.';
      subPrompt = `Dot ${Math.min(this.reachIndex + 1, 4)} of 4 (${activeDot ? activeDot.label : ''})`;
      progress = clamp((nowMs - this.reachHoldStartMs) / 3600, 0, 1);
    } else if (this.step === 'CONFIRM') {
      activeConfirmPadId = this.confirmOrder[this.confirmIndex] || null;
      const pad = this.confirmPads && activeConfirmPadId ? this.confirmPads[activeConfirmPadId] : null;
      prompt = pad
        ? `Punch Pad ${pad.id} (${pad.name}) to confirm!`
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
    };
    return buildPadLayout(prof, {
      intensity: options.intensity ?? this.intensity,
      seated: options.seated ?? this.seated,
      oneArm: options.oneArm ?? this.oneArm,
    });
  }

  updateGentleDrift(pose, allowDrift = true) {
    if (!allowDrift || !pose || !pose.hasShoulders) return false;
    const dx = pose.shoulderCenter.x - this.liveCenter.x;
    const dy = pose.shoulderCenter.y - this.liveCenter.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.005 || dist > 0.25) return false;

    const alpha = 0.008;
    this.liveCenter.x = clamp(this.liveCenter.x + dx * alpha, 0.25, 0.75);
    this.liveCenter.y = clamp(this.liveCenter.y + dy * alpha, 0.25, 0.65);
    return true;
  }

  resetLiveCenter() {
    this.liveCenter = { ...this.profile.shoulderCenter };
  }
}
