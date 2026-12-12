import { INTENSITIES, ROUND_DURATION_SEC, SCORING, TIMING } from './config.js';

const STANDING_COMBOS = [
  [1, 2],
  [1, 2, 3],
  [2, 1, 4],
  [3, 4],
  [1, 1, 2],
  [2, 3, 2],
  [1, 2, 5, 2],
  [2, 1, 6, 1],
  [5, 6, 3, 4],
  [1, 4, 3, 2],
];

const SEATED_COMBOS = [
  [1, 2],
  [1, 2, 3],
  [2, 1, 4],
  [3, 4],
  [1, 1, 2],
  [2, 3, 2],
  [1, 4, 2, 3],
];

const SWEATY_EXTRAS = [
  [1, 2, 3, 4],
  [1, 6, 3, 2],
  [2, 5, 4, 1],
  [3, 6, 4, 5],
];

const LEFT_ARM_COMBOS = [
  [1, 3],
  [3, 1, 5],
  [1, 5, 3],
  [1, 1, 3],
];

const RIGHT_ARM_COMBOS = [
  [2, 4],
  [4, 2, 6],
  [2, 6, 4],
  [2, 2, 4],
];

const ZIGZAG_COMBOS = [
  [1, 6, 2, 5],
  [1, 4, 2, 3],
  [5, 2, 6, 1],
  [3, 6, 4, 5],
];

const TAICHI_SEQUENCE = [1, 2, 4, 6, 5, 3];

export class RoundDirector {
  constructor() {
    this.intensity = 'normal';
    this.seated = false;
    this.oneArm = 'off';
    this.patternMode = 'random';
    this.reactionOffsetMs = TIMING.REACTION_OFFSET_MS;
    this.durationSec = ROUND_DURATION_SEC;

    this.reset();
  }

  reset(options = {}) {
    this.intensity = options.intensity ?? this.intensity;
    this.seated = options.seated ?? this.seated;
    this.oneArm = options.oneArm ?? this.oneArm;
    this.patternMode = options.patternMode ?? this.patternMode;
    this.reactionOffsetMs =
      typeof options.reactionOffsetMs === 'number'
        ? options.reactionOffsetMs
        : this.reactionOffsetMs;
    this.durationSec =
      typeof options.durationSec === 'number' && options.durationSec > 0
        ? options.durationSec
        : this.durationSec;

    this.active = false;
    this.paused = false;
    this.finished = false;
    this.elapsedSec = 0;
    this.lastFrameMs = 0;
    this.pausedAtMs = 0;

    this.score = 0;
    this.hits = 0;
    this.misses = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.perfectCount = 0;
    this.powerCount = 0;
    this.consecutivePerfects = 0;

    this.activeCues = [];
    this.nextCueId = 1;
    this.comboQueue = [];
    this.lastPadIds = [];
    this.taiChiIndex = 0;
    this.padOverrides = {};
    this.phaseLabel = 'WARM UP';
    this.isRestBar = false;
  }

  start({
    intensity = 'normal',
    seated = false,
    oneArm = 'off',
    patternMode = 'random',
    reactionOffsetMs = TIMING.REACTION_OFFSET_MS,
    durationSec = ROUND_DURATION_SEC,
  } = {}) {
    this.reset({ intensity, seated, oneArm, patternMode, reactionOffsetMs, durationSec });
    this.active = true;
    this.lastFrameMs = performance.now();
  }

  pause(nowMs = performance.now()) {
    if (this.paused) return;
    this.paused = true;
    this.pausedAtMs = nowMs;
  }

  resume(nowMs = performance.now()) {
    if (!this.paused) return;
    const pauseDeltaMs = Math.max(0, nowMs - this.pausedAtMs);
    for (const cue of this.activeCues) {
      if (!cue.resolved) {
        cue.spawnTimeMs += pauseDeltaMs;
        cue.targetTimeMs += pauseDeltaMs;
      }
    }
    this.paused = false;
    this.lastFrameMs = nowMs;
  }

  tick(nowMs = performance.now()) {
    if (!this.active || this.paused || this.finished) {
      this.lastFrameMs = nowMs;
      return { expiredCues: [], justFinished: false };
    }

    const dtSec = Math.max(0, Math.min(0.25, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    this.elapsedSec += dtSec;

    const expiredCues = [];
    for (let i = this.activeCues.length - 1; i >= 0; i -= 1) {
      const cue = this.activeCues[i];
      if (cue.resolved) {
        this.activeCues.splice(i, 1);
        continue;
      }
      if (nowMs > cue.targetTimeMs + this.reactionOffsetMs + TIMING.LATE_GRACE_MS) {
        cue.resolved = true;
        this.activeCues.splice(i, 1);
        this.misses += 1;
        this.streak = 0;
        this.consecutivePerfects = 0;
        expiredCues.push(cue);
      }
    }

    let justFinished = false;
    if (this.elapsedSec >= this.durationSec) {
      this.elapsedSec = this.durationSec;
      this.active = false;
      this.finished = true;
      justFinished = true;
    }

    return { expiredCues, justFinished };
  }

  _allowedPads() {
    if (this.oneArm === 'left') return [1, 3, 5];
    if (this.oneArm === 'right') return [2, 4, 6];
    if (this.seated) return [1, 2, 3, 4];
    return [1, 2, 3, 4, 5, 6];
  }

  _pickComboPool() {
    if (this.oneArm === 'left') return LEFT_ARM_COMBOS;
    if (this.oneArm === 'right') return RIGHT_ARM_COMBOS;
    if (this.patternMode === 'zigzag') return ZIGZAG_COMBOS;
    const cfg = INTENSITIES[this.intensity] || INTENSITIES.normal;
    if (this.seated) return SEATED_COMBOS;
    if (cfg.allowFastCombos) return [...STANDING_COMBOS, ...SWEATY_EXTRAS];
    return STANDING_COMBOS;
  }

  _nextPadFromChoreography(barIndex) {
    const allowed = this._allowedPads();

    if (this.patternMode === 'taichi') {
      const seq = TAICHI_SEQUENCE.filter((id) => allowed.includes(id));
      const pool = seq.length ? seq : allowed;
      const pad = pool[this.taiChiIndex % pool.length];
      this.taiChiIndex += 1;
      this._pushPadHistory(pad);
      return pad;
    }

    if (this.patternMode === 'random') {
      const len = this.lastPadIds.length;
      const lastTwoSame = len >= 2 && this.lastPadIds[len - 1] === this.lastPadIds[len - 2];
      const candidates = lastTwoSame
        ? allowed.filter((id) => id !== this.lastPadIds[len - 1])
        : allowed;
      const pool = candidates.length ? candidates : allowed;
      const pad = pool[Math.floor(Math.random() * pool.length)];
      this._pushPadHistory(pad);
      return pad;
    }

    // Bars 0-1: Warm-up alternates first two allowed pads gently
    if (barIndex < 2) {
      const first = allowed[0];
      const second = allowed[1] ?? allowed[0];
      const pad = this.lastPadIds[this.lastPadIds.length - 1] === first ? second : first;
      this._pushPadHistory(pad);
      return pad;
    }

    if (this.comboQueue.length === 0) {
      const pool = this._pickComboPool();
      const chosen = pool[Math.floor(Math.random() * pool.length)];
      this.comboQueue = [...chosen].filter((id) => allowed.includes(id));
      if (this.comboQueue.length === 0) this.comboQueue = [allowed[0]];
    }

    let nextPad = this.comboQueue.shift();
    const len = this.lastPadIds.length;
    if (len >= 2 && this.lastPadIds[len - 1] === nextPad && this.lastPadIds[len - 2] === nextPad) {
      const alternatives = allowed.filter((id) => id !== nextPad);
      if (alternatives.length > 0) {
        nextPad = alternatives[Math.floor(Math.random() * alternatives.length)];
      }
    }

    this._pushPadHistory(nextPad);
    return nextPad;
  }

  _pushPadHistory(padId) {
    this.lastPadIds.push(padId);
    if (this.lastPadIds.length > 6) this.lastPadIds.shift();
  }

  onBeat({
    beatIndex,
    barIndex,
    beatInBar,
    beatTimePerfMs,
    beatDurationMs,
    isQuiet = false,
    positionSampler = null,
  }) {
    if (!this.active || this.paused || this.finished) return null;

    const cfg = INTENSITIES[this.intensity] || INTENSITIES.normal;
    const cycleBar = barIndex % 10;
    const isWarmup = barIndex < 2;
    const isRest = isQuiet || (!isWarmup && (cycleBar === 8 || cycleBar === 9));
    const remainingSec = Math.max(0, this.durationSec - this.elapsedSec);

    this.isRestBar = isRest;
    if (isWarmup) this.phaseLabel = 'WARM UP';
    else if (isRest) this.phaseLabel = 'BREATHE';
    else if (remainingSec <= 30) this.phaseLabel = 'FINAL 30s!';
    else this.phaseLabel = '';

    if (isRest) {
      this.comboQueue = [];
      return null;
    }

    const baseEvery =
      this.patternMode === 'taichi' ? Math.max(4, cfg.cueEveryBeats) : cfg.cueEveryBeats;
    const everyBeats = isWarmup ? Math.max(2, baseEvery) : baseEvery;
    if (beatIndex % everyBeats !== 0) {
      return null;
    }

    const targetTimeMs = beatTimePerfMs + beatDurationMs;
    if (remainingSec * 1000 < beatDurationMs * 1.4) {
      return null;
    }

    const padId = this._nextPadFromChoreography(barIndex);
    if (this.patternMode === 'random' && typeof positionSampler === 'function') {
      const pos = positionSampler(padId);
      if (pos && typeof pos.x === 'number' && typeof pos.y === 'number') {
        this.padOverrides[padId] = { x: pos.x, y: pos.y };
      }
    } else if (this.patternMode !== 'random') {
      delete this.padOverrides[padId];
    }

    const cue = {
      id: this.nextCueId++,
      padId,
      spawnTimeMs: beatTimePerfMs,
      targetTimeMs,
      beatDurationMs,
      resolved: false,
      barIndex,
      beatInBar,
    };

    this.activeCues.push(cue);
    return cue;
  }

  applyHit(hit) {
    this.hits += 1;
    this.streak += 1;
    if (this.streak > this.bestStreak) this.bestStreak = this.streak;

    if (hit.grade === 'PERFECT') {
      this.perfectCount += 1;
      this.consecutivePerfects += 1;
    } else {
      this.consecutivePerfects = 0;
    }
    if (hit.isPower) {
      this.powerCount += 1;
    }

    const streakMult = Math.min(
      SCORING.MAX_STREAK_MULT,
      1 + Math.floor(this.streak / SCORING.STREAK_STEP)
    );
    const handMult = hit.offHand ? SCORING.OFF_HAND_MULT : 1;
    const rawPts = hit.basePoints + (hit.isPower ? SCORING.POWER_BONUS : 0);
    const points = Math.round(rawPts * streakMult * handMult);
    this.score += points;

    const hit10Streak = this.streak > 0 && this.streak % 10 === 0;
    const hit5Perfects =
      this.consecutivePerfects > 0 && this.consecutivePerfects % 5 === 0;
    const milestone = hit10Streak || hit5Perfects;

    return {
      points,
      streakMult,
      milestone,
      milestoneLabel: hit10Streak
        ? `${this.streak} STREAK!`
        : hit5Perfects
          ? '5x PERFECT!'
          : '',
    };
  }

  getSummary() {
    return {
      score: this.score,
      hits: this.hits,
      misses: this.misses,
      bestStreak: this.bestStreak,
      perfectCount: this.perfectCount,
      powerCount: this.powerCount,
      minutesMoved: Number((this.elapsedSec / 60).toFixed(1)),
    };
  }
}
