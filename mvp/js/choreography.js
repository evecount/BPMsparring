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

export class RoundDirector {
  constructor() {
    this.intensity = 'normal';
    this.seated = false;
    this.oneArm = 'off';
    this.durationSec = ROUND_DURATION_SEC;

    this.reset();
  }

  reset(options = {}) {
    this.intensity = options.intensity ?? this.intensity;
    this.seated = options.seated ?? this.seated;
    this.oneArm = options.oneArm ?? this.oneArm;

    this.active = false;
    this.paused = false;
    this.finished = false;
    this.elapsedSec = 0;
    this.lastFrameMs = 0;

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
    this.phaseLabel = 'WARM UP';
    this.isRestBar = false;
  }

  start({ intensity = 'normal', seated = false, oneArm = 'off' } = {}) {
    this.reset({ intensity, seated, oneArm });
    this.active = true;
    this.lastFrameMs = performance.now();
  }

  pause() {
    this.paused = true;
  }

  resume() {
    this.paused = false;
    this.lastFrameMs = performance.now();
  }

  /**
   * Advances round timer and expires missed cues.
   * Returns expired cues and whether the round just finished.
   */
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
      if (nowMs > cue.targetTimeMs + TIMING.LATE_GRACE_MS + TIMING.LATENCY_OFFSET_MS) {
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

  _pickComboPool() {
    const cfg = INTENSITIES[this.intensity] || INTENSITIES.normal;
    if (this.seated) return SEATED_COMBOS;
    if (cfg.allowFastCombos) return [...STANDING_COMBOS, ...SWEATY_EXTRAS];
    return STANDING_COMBOS;
  }

  _nextPadFromChoreography(barIndex) {
    // Bars 0-1: Warm-up alternates 1 and 2 gently
    if (barIndex < 2) {
      const pad = this.lastPadIds[this.lastPadIds.length - 1] === 1 ? 2 : 1;
      this._pushPadHistory(pad);
      return pad;
    }

    if (this.comboQueue.length === 0) {
      const pool = this._pickComboPool();
      const chosen = pool[Math.floor(Math.random() * pool.length)];
      this.comboQueue = [...chosen];
    }

    let nextPad = this.comboQueue.shift();
    // Rule: never the same pad 3 times in a row
    const len = this.lastPadIds.length;
    if (len >= 2 && this.lastPadIds[len - 1] === nextPad && this.lastPadIds[len - 2] === nextPad) {
      const alternatives = (this.seated ? [1, 2, 3, 4] : [1, 2, 3, 4, 5, 6]).filter(
        (id) => id !== nextPad
      );
      nextPad = alternatives[Math.floor(Math.random() * alternatives.length)];
    }

    this._pushPadHistory(nextPad);
    return nextPad;
  }

  _pushPadHistory(padId) {
    this.lastPadIds.push(padId);
    if (this.lastPadIds.length > 6) this.lastPadIds.shift();
  }

  /**
   * Called on every scheduled beat from AudioEngine.
   * Spawns a cue targeting the NEXT beat (1 beat look-ahead) so the shrinking ring
   * closes cleanly on the beat.
   */
  onBeat({ beatIndex, barIndex, beatInBar, beatTimePerfMs, beatDurationMs }) {
    if (!this.active || this.paused || this.finished) return null;

    const cfg = INTENSITIES[this.intensity] || INTENSITIES.normal;
    const cycleBar = barIndex % 10;
    const isWarmup = barIndex < 2;
    const isRest = !isWarmup && (cycleBar === 8 || cycleBar === 9);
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

    const everyBeats = isWarmup ? Math.max(2, cfg.cueEveryBeats) : cfg.cueEveryBeats;
    if (beatIndex % everyBeats !== 0) {
      return null;
    }

    // Target 1 beat ahead of this scheduled beat so telegraph ring closes right on beat
    const targetTimeMs = beatTimePerfMs + beatDurationMs;
    if (remainingSec * 1000 < beatDurationMs * 1.4) {
      return null;
    }

    const padId = this._nextPadFromChoreography(barIndex);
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
