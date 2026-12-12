import { SCORING, TIMING } from './config.js';

/**
 * Exact line-segment vs circle intersection test so fast 30fps punches never
 * tunnel cleanly across a pad between frames.
 */
export function segmentIntersectsCircle(x1, y1, x2, y2, cx, cy, r) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-10) {
    return Math.hypot(x2 - cx, y2 - cy) <= r;
  }
  const t = Math.max(0, Math.min(1, ((cx - x1) * dx + (cy - y1) * dy) / lenSq));
  const closestX = x1 + t * dx;
  const closestY = y1 + t * dy;
  return Math.hypot(closestX - cx, closestY - cy) <= r;
}

export function pointInCircle(x, y, cx, cy, r) {
  return Math.hypot(x - cx, y - cy) <= r;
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
   * Evaluate hits for both wrists against either active cues or free-punch pads.
   */
  detectHits({
    frame,
    pads,
    activeCues = [],
    shoulderCenter = { x: 0.5, y: 0.45 },
    shoulderWidth = 0.22,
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
            if (!this._isArmed(hand, pad.id)) continue;

            const swept = segmentIntersectsCircle(
              prev.x,
              prev.y,
              wrist.x,
              wrist.y,
              pad.x,
              pad.y,
              pad.r
            );
            if (!swept) continue;

            const ptHit = pointInCircle(wrist.x, wrist.y, pad.x, pad.y, pad.r);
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
            if (!pad || !this._isArmed(hand, pad.id)) continue;

            const swept = segmentIntersectsCircle(
              prev.x,
              prev.y,
              wrist.x,
              wrist.y,
              pad.x,
              pad.y,
              pad.r
            );
            if (!swept) continue;

            const ptHit = pointInCircle(wrist.x, wrist.y, pad.x, pad.y, pad.r);
            this.stats.sweptHits += 1;
            if (ptHit) this.stats.pointHits += 1;
            else this.stats.tunnelCatches += 1;

            this._setArmed(hand, pad.id, false);
            cue.resolved = true;

            const deltaMs = nowMs - cue.targetTimeMs - TIMING.LATENCY_OFFSET_MS;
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

      // Update re-arm hysteresis AFTER hit checks so an exit stroke leaving a pad
      // does not immediately trigger on the same frame it clears 1.6x radius.
      const returnedToGuard =
        Math.hypot(wrist.x - shoulderCenter.x, wrist.y - shoulderCenter.y) <=
        shoulderWidth * 0.46;

      for (const padIdStr of Object.keys(pads)) {
        const pad = pads[padIdStr];
        if (!this._isArmed(hand, pad.id)) {
          const dist = Math.hypot(wrist.x - pad.x, wrist.y - pad.y);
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
