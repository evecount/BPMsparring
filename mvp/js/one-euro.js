/**
 * One Euro Filter (Casiez et al., 2012) for low-jitter, low-lag 30fps wrist tracking.
 */
function smoothingFactor(te, cutoff) {
  const r = 2 * Math.PI * cutoff * te;
  return r / (r + 1);
}

function exponentialSmoothing(a, x, prev) {
  return a * x + (1 - a) * prev;
}

export class OneEuroFilter {
  constructor(minCutoff = 1.6, beta = 0.08, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = null;
  }

  reset() {
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = null;
  }

  filter(x, timestampMs) {
    if (this.tPrev === null || this.xPrev === null) {
      this.xPrev = x;
      this.dxPrev = 0;
      this.tPrev = timestampMs;
      return { value: x, derivative: 0 };
    }

    const te = Math.max(0.001, (timestampMs - this.tPrev) / 1000);
    const ad = smoothingFactor(te, this.dCutoff);
    const dx = (x - this.xPrev) / te;
    const dxHat = exponentialSmoothing(ad, dx, this.dxPrev);

    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    const a = smoothingFactor(te, cutoff);
    const xHat = exponentialSmoothing(a, x, this.xPrev);

    this.xPrev = xHat;
    this.dxPrev = dxHat;
    this.tPrev = timestampMs;

    return { value: xHat, derivative: dxHat };
  }
}

export class WristFilter {
  constructor(options = {}) {
    const {
      minCutoff = 1.6,
      beta = 0.08,
      dCutoff = 1.0,
      predictMs = 40,
      maxPredictNorm = 0.06,
    } = options;
    this.fx = new OneEuroFilter(minCutoff, beta, dCutoff);
    this.fy = new OneEuroFilter(minCutoff, beta, dCutoff);
    this.predictSec = predictMs / 1000;
    this.maxPredictNorm = maxPredictNorm;
    this.lastState = null;
  }

  reset() {
    this.fx.reset();
    this.fy.reset();
    this.lastState = null;
  }

  update(rawX, rawY, timestampMs) {
    const rx = this.fx.filter(rawX, timestampMs);
    const ry = this.fy.filter(rawY, timestampMs);
    const vx = rx.derivative;
    const vy = ry.derivative;
    const speed = Math.hypot(vx, vy);

    let dxPred = vx * this.predictSec;
    let dyPred = vy * this.predictSec;
    const predLen = Math.hypot(dxPred, dyPred);
    if (predLen > this.maxPredictNorm && predLen > 0) {
      const s = this.maxPredictNorm / predLen;
      dxPred *= s;
      dyPred *= s;
    }

    const state = {
      x: rx.value,
      y: ry.value,
      vx,
      vy,
      speed,
      predX: Math.min(1, Math.max(0, rx.value + dxPred)),
      predY: Math.min(1, Math.max(0, ry.value + dyPred)),
      rawX,
      rawY,
      timestampMs,
    };
    this.lastState = state;
    return state;
  }
}
