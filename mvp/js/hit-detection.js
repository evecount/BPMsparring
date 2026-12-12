import { PLAY_MODES, SCORING, TIMING } from './config.js';
import { aspectDist } from './coords.js';

/**
 * Aspect-corrected line-segment vs circle intersection test.
 * Evaluates distance in width-normalized space (dx, dy / aspect) so hit circles
 * match the exact drawn pixel circles 1:1 on 16:9, 4:3, or any aspect ratio.
 */
export function segmentIntersectsCircle(x1, y1, x2, y2, cx, cy, r, aspect = 16 / 9) {
  const safeAspect = Math.max(0.2, aspect || 16 / 9);
  const dx = x2 - x1;
  const dy = (y2 - y1) / safeAspect;
  const px = cx - x1;
  const py = (cy - y1) / safeAspect;
  const lenSq = dx * dx + dy * dy;

  if (lenSq <= 1e-10) {
    return Math.hypot(px, py) <= r;
  }
  const t = Math.max(0, Math.min(1, (px * dx + py * dy) / lenSq));
  const closestX = x1 + t * dx;
  const closestY = y1 + t * (y2 - y1);
  return aspectDist(closestX, closestY, cx, cy, safeAspect) <= r;
}

export function pointInCircle(x, y, cx, cy, r, aspect = 16 / 9) {
  return aspectDist(x, y, cx, cy, aspect) <= r;
}

/**
 * Classify recent fist trail geometry as a crisp outward 'dart', a lateral/curling 'sweep',
 * or 'neutral'. Used in Sparring mode to reject lazy wave-cat sweeps while accepting
 * real extend-retract punches (and left permissive in Flow / Tai Chi).
 */
export function analyzeTrailGeometry(trail, shoulderCenter = { x: 0.5, y: 0.45 }, pad, aspect = 16 / 9) {
  if (!Array.isArray(trail) || trail.length < 3 || !pad) {
    return { classification: 'dart', straightness: 1, radialAlignment: 1, pathLen: 0 };
  }
  const safeAspect = Math.max(0.2, aspect || 16 / 9);
  const latestT = trail[trail.length - 1]?.t;
  let recent = trail.slice(-8);
  if (typeof latestT === 'number') {
    const windowPts = recent.filter((pt) => typeof pt.t !== 'number' || latestT - pt.t <= 260);
    if (windowPts.length >= 3) recent = windowPts;
  }

  let pathLen = 0;
  for (let i = 1; i < recent.length; i += 1) {
    pathLen += aspectDist(recent[i - 1].x, recent[i - 1].y, recent[i].x, recent[i].y, safeAspect);
  }
  const first = recent[0];
  const last = recent[recent.length - 1];
  const displacement = aspectDist(first.x, first.y, last.x, last.y, safeAspect);
  const straightness = pathLen > 1e-4 ? Math.min(1, displacement / pathLen) : 1;

  const ox = pad.x - shoulderCenter.x;
  const oy = (pad.y - shoulderCenter.y) / safeAspect;
  const oLen = Math.hypot(ox, oy);

  const mx = last.x - first.x;
  const my = (last.y - first.y) / safeAspect;
  const mLen = Math.hypot(mx, my);

  let radialAlignment = 1;
  if (oLen > 1e-4 && mLen > 1e-4) {
    radialAlignment = (mx * ox + my * oy) / (mLen * oLen);
  } else if (mLen <= 1e-4 && pathLen >= 0.08) {
    radialAlignment = 0;
  }

  let classification = 'neutral';
  if (straightness >= 0.62 && radialAlignment >= 0.30) {
    classification = 'dart';
  } else if (recent.length >= 4 && pathLen >= 0.14 && (radialAlignment < 0.05 || straightness < 0.45)) {
    classification = 'sweep';
  }

  return { classification, straightness, radialAlignment, pathLen };
}

export class HitDetector {
  constructor() {
    this.prevPos = { left: null, right: null };
    this.armed = new Map(); // key `${hand}:${padId}` -> boolean
    this.lastHitMs = { left: -Infinity, right: -Infinity };
    this.needsRetract = { left: false, right: false };
    this.lastHitPad = { left: null, right: null };
    this.stats = {
      sweptHits: 0,
      pointHits: 0,
      tunnelCatches: 0,
      rejectedWaveCat: 0,
      dartHits: 0,
      sweepHits: 0,
      rejectedSweeps: 0,
      lastTrailClass: 'none',
      lastTimingGrade: '',
      lastDeltaMs: 0,
      lastRejectReason: 'NONE',
      nearestPadDist: null,
    };
  }

  reset() {
    this.prevPos.left = null;
    this.prevPos.right = null;
    this.armed.clear();
    this.lastHitMs = { left: -Infinity, right: -Infinity };
    this.needsRetract = { left: false, right: false };
    this.lastHitPad = { left: null, right: null };
    this.stats.lastRejectReason = 'NONE';
    this.stats.nearestPadDist = null;
  }

  resetTunnelStats() {
    this.stats.sweptHits = 0;
    this.stats.pointHits = 0;
    this.stats.tunnelCatches = 0;
    this.stats.rejectedWaveCat = 0;
    this.stats.dartHits = 0;
    this.stats.sweepHits = 0;
    this.stats.rejectedSweeps = 0;
    this.stats.lastTrailClass = 'none';
    this.stats.lastTimingGrade = '';
    this.stats.lastDeltaMs = 0;
    this.stats.lastRejectReason = 'NONE';
    this.stats.nearestPadDist = null;
  }

  _isArmed(hand, padId) {
    const key = `${hand}:${padId}`;
    if (!this.armed.has(key)) return true;
    return this.armed.get(key);
  }

  _setArmed(hand, padId, val) {
    this.armed.set(`${hand}:${padId}`, val);
  }

  _outwardApproachSw(wrist, prev, pad, shoulderCenter, shoulderWidth, aspect) {
    const safeAspect = Math.max(0.2, aspect || 16 / 9);
    const sw = Math.max(0.08, shoulderWidth);

    // Outward punch vector from torso/guard center toward the target pad
    let ox = pad.x - shoulderCenter.x;
    let oy = (pad.y - shoulderCenter.y) / safeAspect;
    let oLen = Math.hypot(ox, oy);
    if (oLen < 0.04) {
      ox = pad.x - prev.x;
      oy = (pad.y - prev.y) / safeAspect;
      oLen = Math.hypot(ox, oy);
    }
    if (oLen < 1e-6) return wrist.speed / sw;
    ox /= oLen;
    oy /= oLen;

    const dtSec = prev.t && wrist.timestampMs ? Math.max(0.016, (wrist.timestampMs - prev.t) / 1000) : 0.033;
    const vx = typeof wrist.vx === 'number' ? wrist.vx : (wrist.x - prev.x) / dtSec;
    const vy = typeof wrist.vy === 'number' ? wrist.vy : (wrist.y - prev.y) / dtSec;

    return (vx * ox + (vy / safeAspect) * oy) / sw;
  }

  /**
   * Evaluate hits for both fists against either active cues or free-punch pads.
   * Sparring mode enforces outward strike velocity, guard retraction, and hand cooldown
   * to block the wave-cat exploit; Flow/Gentle mode allows easy elder-care waves.
   */
  detectHits({
    frame,
    pads,
    activeCues = [],
    shoulderCenter = { x: 0.5, y: 0.45 },
    shoulderWidth = 0.22,
    aspect = 16 / 9,
    playMode = 'sparring',
    patternMode = 'random',
    reactionOffsetMs = TIMING.REACTION_OFFSET_MS,
    freePunchMode = false,
    enforcePlayMode = false,
    nowMs = performance.now(),
  }) {
    const hits = [];
    const hands = [
      { hand: 'left', wrist: frame.leftWrist },
      { hand: 'right', wrist: frame.rightWrist },
    ];
    const isMouse = frame.mode === 'mouse';
    const isTaiChi = patternMode === 'taichi';
    const modeCfg = isTaiChi ? PLAY_MODES.flow : PLAY_MODES[playMode] || PLAY_MODES.sparring;
    const strictSparring =
      !isMouse && modeCfg.id === 'sparring' && (!freePunchMode || enforcePlayMode);

    const minSpeedSw = isMouse
      ? 0
      : freePunchMode && !enforcePlayMode
        ? PLAY_MODES.flow.minSpeedSw
        : modeCfg.minSpeedSw;
    const powerSpeedSw = 2.2;

    let minDistObs = Infinity;
    for (const { hand, wrist } of hands) {
      if (!wrist) {
        this.prevPos[hand] = null;
        continue;
      }

      const prev = this.prevPos[hand] || { x: wrist.x, y: wrist.y, t: nowMs };
      const sw = Math.max(0.08, shoulderWidth);
      const speedSw = wrist.speed / sw;

      const candidatePads = freePunchMode
        ? Object.values(pads || {}).filter((p) => p && !p.disabled)
        : activeCues
            .filter((c) => !c.resolved && pads && pads[c.padId])
            .map((c) => pads[c.padId]);
      for (const cp of candidatePads) {
        const d = aspectDist(wrist.x, wrist.y, cp.x, cp.y, aspect);
        if (d < minDistObs) minDistObs = d;
      }

      // Clear needsRetract cleanly via chamber, pullback, or 450ms safety timeout so Sparring never soft-locks
      const distFromGuard = aspectDist(wrist.x, wrist.y, shoulderCenter.x, shoulderCenter.y, aspect);
      const returnedToChamber = distFromGuard <= sw * 1.05;
      if (this.needsRetract[hand]) {
        const lastPad = this.lastHitPad[hand];
        const pulledFarBack =
          lastPad &&
          aspectDist(wrist.x, wrist.y, lastPad.x, lastPad.y, aspect) >= lastPad.r * 1.5;
        const retractTimedOut = nowMs - this.lastHitMs[hand] >= 450;
        if (returnedToChamber || pulledFarBack || retractTimedOut) {
          this.needsRetract[hand] = false;
        }
      }

      const tryScorePad = (pad, cue = null) => {
        if (!pad || pad.disabled) return false;
        if (!this._isArmed(hand, pad.id)) {
          this.stats.lastRejectReason = 'NOT_ARMED';
          return false;
        }

        if (cue && nowMs < cue.targetTimeMs - TIMING.EARLY_OPEN_MS) {
          this.stats.lastRejectReason = 'TOO_EARLY';
          return false;
        }

        const hitR = pad.r * 1.10;
        const swept = segmentIntersectsCircle(
          prev.x,
          prev.y,
          wrist.x,
          wrist.y,
          pad.x,
          pad.y,
          hitR,
          aspect
        );
        if (!swept) {
          return false;
        }

        const trailGeom = analyzeTrailGeometry(
          frame.trails?.[hand],
          shoulderCenter,
          pad,
          aspect
        );

        if (strictSparring) {
          if (nowMs - this.lastHitMs[hand] < modeCfg.handCooldownMs) {
            this.stats.rejectedWaveCat += 1;
            this.stats.lastRejectReason = 'COOLDOWN';
            return false;
          }
          if (modeCfg.requireGuardRetract && this.needsRetract[hand]) {
            this.stats.rejectedWaveCat += 1;
            this.stats.lastRejectReason = 'NEEDS_RETRACT';
            return false;
          }
          const approachSw = this._outwardApproachSw(
            wrist,
            prev,
            pad,
            shoulderCenter,
            sw,
            aspect
          );
          if (approachSw < modeCfg.minApproachSw) {
            this.stats.rejectedWaveCat += 1;
            this.stats.lastRejectReason = 'LOW_APPROACH';
            return false;
          }
          if (trailGeom.classification === 'sweep') {
            this.stats.rejectedSweeps += 1;
            this.stats.rejectedWaveCat += 1;
            this.stats.lastTrailClass = 'sweep';
            this.stats.lastRejectReason = 'SWEEP_TRAIL';
            return false;
          }
        }

        const ptHit = pointInCircle(wrist.x, wrist.y, pad.x, pad.y, hitR, aspect);
        this.stats.sweptHits += 1;
        if (ptHit) this.stats.pointHits += 1;
        else this.stats.tunnelCatches += 1;
        if (trailGeom.classification === 'dart') this.stats.dartHits += 1;
        else if (trailGeom.classification === 'sweep') this.stats.sweepHits += 1;
        this.stats.lastTrailClass = trailGeom.classification;
        this.stats.lastRejectReason = 'NONE';

        this._setArmed(hand, pad.id, false);
        this.lastHitMs[hand] = nowMs;
        if (strictSparring && modeCfg.requireGuardRetract) {
          this.needsRetract[hand] = true;
          this.lastHitPad[hand] = { x: pad.x, y: pad.y, r: pad.r };
        }

        let grade = 'PERFECT';
        let basePoints = SCORING.PERFECT;
        let deltaMs = 0;
        if (cue) {
          cue.resolved = true;
          const idealHitMs = cue.targetTimeMs + reactionOffsetMs;
          deltaMs = nowMs - idealHitMs;
          const absDelta = Math.abs(deltaMs);
          if (absDelta <= TIMING.PERFECT_MS) {
            grade = 'PERFECT';
            basePoints = SCORING.PERFECT;
          } else if (absDelta <= TIMING.GOOD_MS) {
            grade = 'GOOD';
            basePoints = SCORING.GOOD;
          } else if (deltaMs > TIMING.GOOD_MS) {
            grade = 'LATE';
            basePoints = SCORING.LATE ?? SCORING.HIT;
          } else {
            grade = 'EARLY';
            basePoints = SCORING.EARLY ?? SCORING.HIT;
          }
        }
        this.stats.lastTimingGrade = grade;
        this.stats.lastDeltaMs = Math.round(deltaMs);

        const isPower = speedSw >= powerSpeedSw;
        const offHand = pad.expectedHand !== hand;

        hits.push({
          padId: pad.id,
          hand,
          offHand,
          grade,
          basePoints,
          isPower,
          speedSw,
          deltaMs,
          trailClass: trailGeom.classification,
          straightness: trailGeom.straightness,
          sweptOnly: !ptHit,
          cueId: cue ? cue.id : null,
        });
        return true;
      };

      if (speedSw >= minSpeedSw) {
        if (freePunchMode) {
          for (const padIdStr of Object.keys(pads)) {
            tryScorePad(pads[padIdStr], null);
          }
        } else {
          for (const cue of activeCues) {
            if (cue.resolved) continue;
            tryScorePad(pads[cue.padId], cue);
          }
        }
      } else {
        // Record if fist touched a target zone below speed threshold
        for (const pad of candidatePads) {
          if (
            this._isArmed(hand, pad.id) &&
            segmentIntersectsCircle(prev.x, prev.y, wrist.x, wrist.y, pad.x, pad.y, pad.r * 1.10, aspect)
          ) {
            this.stats.lastRejectReason = 'TOO_SLOW';
            if (strictSparring && speedSw >= PLAY_MODES.flow.minSpeedSw) {
              this.stats.rejectedWaveCat += 1;
            }
          }
        }
      }

      // Re-arm hysteresis AFTER collision checks so exit strokes do not double-trigger
      const returnedToGuard = distFromGuard <= sw * 0.46;
      for (const padIdStr of Object.keys(pads)) {
        const pad = pads[padIdStr];
        if (!this._isArmed(hand, pad.id)) {
          const dist = aspectDist(wrist.x, wrist.y, pad.x, pad.y, aspect);
          if (dist >= pad.r * 1.6 || returnedToGuard) {
            this._setArmed(hand, pad.id, true);
          }
        }
      }

      this.prevPos[hand] = { x: wrist.x, y: wrist.y, t: nowMs };
    }

    if (Number.isFinite(minDistObs)) {
      this.stats.nearestPadDist = Number(minDistObs.toFixed(3));
    }

    return hits;
  }
}
