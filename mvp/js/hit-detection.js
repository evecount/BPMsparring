import { SCORING, TIMING } from './config.js';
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

export class HitDetector {
  constructor() {
    this.prevPos = { left: null, right: null };
    this.armed = new Map(); // key `${hand}:${padId}` -> boolean
    this.stats = {
      sweptHits: 0,
      pointHits: 0,
      tunnelCatches: 0,
    };
  }

  reset() {
    this.prevPos.left = null;
    this.prevPos.right = null;
    this.armed.clear();
  }

  resetTunnelStats() {
    this.stats.sweptHits = 0;
    this.stats.pointHits = 0;
    this.stats.tunnelCatches = 0;
  }

  _isArmed(hand, padId) {
    const key = `${hand}:${padId}`;
    if (!this.armed.has(key)) return true;
    return this.armed.get(key);
  }

  _setArmed(hand, padId, val) {
    this.armed.set(`${hand}:${padId}`, val);
  }

  /**
   * Evaluate hits for both fists against either active cues or free-punch pads.
   */
  detectHits({
    frame,
    pads,
    activeCues = [],
    shoulderCenter = { x: 0.5, y: 0.45 },
    shoulderWidth = 0.22,
    aspect = 16 / 9,
    freePunchMode = false,
    nowMs = performance.now(),
  }) {
    const hits = [];
    const hands = [
      { hand: 'left', wrist: frame.leftWrist },
      { hand: 'right', wrist: frame.rightWrist },
    ];
    const isMouse = frame.mode === 'mouse';
    const minSpeedSw = isMouse ? 0 : 0.15;
    const powerSpeedSw = 2.2;

    for (const { hand, wrist } of hands) {
      if (!wrist) {
        this.prevPos[hand] = null;
        continue;
      }

      const prev = this.prevPos[hand] || { x: wrist.x, y: wrist.y };
      const speedSw = wrist.speed / Math.max(0.08, shoulderWidth);

      if (speedSw >= minSpeedSw) {
        if (freePunchMode) {
          for (const padIdStr of Object.keys(pads)) {
            const pad = pads[padIdStr];
            if (pad.disabled || !this._isArmed(hand, pad.id)) continue;

            const swept = segmentIntersectsCircle(
              prev.x,
              prev.y,
              wrist.x,
              wrist.y,
              pad.x,
              pad.y,
              pad.r,
              aspect
            );
            if (!swept) continue;

            const ptHit = pointInCircle(wrist.x, wrist.y, pad.x, pad.y, pad.r, aspect);
            this.stats.sweptHits += 1;
            if (ptHit) this.stats.pointHits += 1;
            else this.stats.tunnelCatches += 1;

            this._setArmed(hand, pad.id, false);
            const isPower = speedSw >= powerSpeedSw;
            const offHand = pad.expectedHand !== hand;
            hits.push({
              padId: pad.id,
              hand,
              offHand,
              grade: 'PERFECT',
              basePoints: SCORING.PERFECT,
              isPower,
              speedSw,
              deltaMs: 0,
              sweptOnly: !ptHit,
              cueId: null,
            });
          }
        } else {
          for (const cue of activeCues) {
            if (cue.resolved) continue;
            const pad = pads[cue.padId];
            if (!pad || pad.disabled || !this._isArmed(hand, pad.id)) continue;

            // Enforce earliest hit window so players cannot score immediately at cue spawn (~500ms early)
            const deltaMs = nowMs - cue.targetTimeMs - TIMING.LATENCY_OFFSET_MS;
            if (deltaMs < -TIMING.EARLY_OPEN_MS) continue;

            const swept = segmentIntersectsCircle(
              prev.x,
              prev.y,
              wrist.x,
              wrist.y,
              pad.x,
              pad.y,
              pad.r,
              aspect
            );
            if (!swept) continue;

            const ptHit = pointInCircle(wrist.x, wrist.y, pad.x, pad.y, pad.r, aspect);
            this.stats.sweptHits += 1;
            if (ptHit) this.stats.pointHits += 1;
            else this.stats.tunnelCatches += 1;

            this._setArmed(hand, pad.id, false);
            cue.resolved = true;

            const absDelta = Math.abs(deltaMs);
            let grade = 'HIT';
            let basePoints = SCORING.HIT;
            if (absDelta <= TIMING.PERFECT_MS) {
              grade = 'PERFECT';
              basePoints = SCORING.PERFECT;
            } else if (absDelta <= TIMING.GOOD_MS) {
              grade = 'GOOD';
              basePoints = SCORING.GOOD;
            }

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
              sweptOnly: !ptHit,
              cueId: cue.id,
            });
          }
        }
      }

      // Re-arm hysteresis AFTER collision checks so exit strokes do not double-trigger
      const returnedToGuard =
        aspectDist(wrist.x, wrist.y, shoulderCenter.x, shoulderCenter.y, aspect) <=
        shoulderWidth * 0.46;

      for (const padIdStr of Object.keys(pads)) {
        const pad = pads[padIdStr];
        if (!this._isArmed(hand, pad.id)) {
          const dist = aspectDist(wrist.x, wrist.y, pad.x, pad.y, aspect);
          if (dist >= pad.r * 1.6 || returnedToGuard) {
            this._setArmed(hand, pad.id, true);
          }
        }
      }

      this.prevPos[hand] = { x: wrist.x, y: wrist.y };
    }

    return hits;
  }
}
