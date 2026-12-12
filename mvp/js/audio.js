import { PADS } from './config.js';

/**
 * Web Audio lookahead beat scheduler + synthesized built-in drums & thock SFX.
 * Zero external audio files and zero setInterval drift.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.beatGain = null;
    this.sfxGain = null;
    this.noiseBuffer = null;

    this.bpm = 120;
    this.beatMode = 'groove'; // 'groove' | 'metronome' | 'mute'
    this.sfxMuted = false;

    this.isRunning = false;
    this.isRestBar = false;
    this.schedulerTimer = null;
    this.nextBeatAudioTime = 0;
    this.beatIndex = 0;
    this.lookaheadSec = 0.12;
    this.scheduleIntervalMs = 25;

    this.onBeatCallback = null;
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.9;
      this.masterGain.connect(this.ctx.destination);

      this.beatGain = this.ctx.createGain();
      this.beatGain.gain.value = 0.65;
      this.beatGain.connect(this.masterGain);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.85;
      this.sfxGain.connect(this.masterGain);

      this.noiseBuffer = this._createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  _createNoiseBuffer() {
    const length = Math.floor(this.ctx.sampleRate * 0.25);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  setBpm(bpm) {
    this.bpm = Math.min(155, Math.max(85, Math.round(bpm)));
  }

  setBeatMode(mode) {
    this.beatMode = mode;
  }

  setSfxMuted(muted) {
    this.sfxMuted = Boolean(muted);
  }

  setRestBar(isRest) {
    this.isRestBar = Boolean(isRest);
  }

  startBeats(bpm, onBeat, { resumeBeatIndex = 0 } = {}) {
    this.init();
    this.stopBeats();
    this.setBpm(bpm);
    this.onBeatCallback = onBeat || null;
    this.beatIndex = resumeBeatIndex;
    this.isRunning = true;
    this.nextBeatAudioTime = this.ctx.currentTime + 0.08;
    this.schedulerTimer = setInterval(() => this._scheduleLoop(), this.scheduleIntervalMs);
    this._scheduleLoop();
  }

  stopBeats() {
    this.isRunning = false;
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  _audioTimeToPerfMs(audioTime) {
    const deltaMs = (audioTime - this.ctx.currentTime) * 1000;
    return performance.now() + deltaMs;
  }

  _scheduleLoop() {
    if (!this.isRunning || !this.ctx) return;

    while (this.nextBeatAudioTime < this.ctx.currentTime + this.lookaheadSec) {
      const beatTime = this.nextBeatAudioTime;
      const beatIdx = this.beatIndex;
      const barIndex = Math.floor(beatIdx / 4);
      const beatInBar = beatIdx % 4;
      const beatDurSec = 60 / this.bpm;

      if (this.beatMode === 'metronome') {
        this._scheduleMetronome(beatTime, beatInBar === 0);
      } else if (this.beatMode === 'groove') {
        this._scheduleGrooveBeat(beatTime, beatInBar, beatDurSec);
      }

      if (this.onBeatCallback) {
        this.onBeatCallback({
          beatIndex: beatIdx,
          barIndex,
          beatInBar,
          beatTimeAudio: beatTime,
          beatTimePerfMs: this._audioTimeToPerfMs(beatTime),
          beatDurationMs: beatDurSec * 1000,
        });
      }

      this.nextBeatAudioTime += beatDurSec;
      this.beatIndex += 1;
    }
  }

  _scheduleMetronome(time, isDownbeat) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isDownbeat ? 1180 : 820, time);
    osc.frequency.exponentialRampToValueAtTime(isDownbeat ? 720 : 520, time + 0.045);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(isDownbeat ? 0.42 : 0.26, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.065);

    osc.connect(gain);
    gain.connect(this.beatGain);
    osc.start(time);
    osc.stop(time + 0.07);
  }

  _scheduleGrooveBeat(time, beatInBar, beatDurSec) {
    const restMult = this.isRestBar ? 0.35 : 1.0;

    // Kick on every beat (four-on-the-floor keeps pulse unmistakable)
    this._triggerKick(time, (beatInBar === 0 ? 0.85 : 0.68) * restMult);

    // Snare/clap on 2 & 4
    if (!this.isRestBar && (beatInBar === 1 || beatInBar === 3)) {
      this._triggerSnare(time, 0.55);
    }

    // Crisp off-beat hi-hat
    this._triggerHat(time, 0.14 * restMult);
    this._triggerHat(time + beatDurSec * 0.5, 0.24 * restMult);

    // Warm pulse bass
    if (!this.isRestBar) {
      const bassFreqs = [55, 55, 65.41, 73.42]; // A1, A1, C2, D2
      this._triggerBass(time, bassFreqs[beatInBar], beatDurSec * 0.65);
    }
  }

  _triggerKick(time, level) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(142, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.09);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.22);

    osc.connect(gain);
    gain.connect(this.beatGain);
    osc.start(time);
    osc.stop(time + 0.24);
  }

  _triggerSnare(time, level) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1850, time);
    filter.Q.setValueAtTime(0.9, time);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.beatGain);
    src.start(time);
    src.stop(time + 0.15);
  }

  _triggerHat(time, level) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(7200, time);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.beatGain);
    src.start(time);
    src.stop(time + 0.05);
  }

  _triggerBass(time, freq, durSec) {
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(320, time);
    filter.frequency.exponentialRampToValueAtTime(110, time + durSec);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.22, time + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + durSec);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.beatGain);
    osc.start(time);
    osc.stop(time + durSec + 0.02);
  }

  /**
   * Immediate tactile thock SFX (<75ms envelope) pitched by pad and brightened for PERFECT/POWER.
   */
  playThock(padId, grade = 'HIT', isPower = false) {
    if (this.sfxMuted) return;
    this.init();
    const now = this.ctx.currentTime;
    const pad = PADS[padId] || PADS[1];
    const isPerfect = grade === 'PERFECT';
    const loudness = isPerfect ? (isPower ? 1.0 : 0.9) : 0.72;

    // Low pad thump
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pad.thockHz * (isPerfect ? 1.15 : 1.0), now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.075);

    oscGain.gain.setValueAtTime(0.0001, now);
    oscGain.gain.linearRampToValueAtTime(0.58 * loudness, now + 0.004);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);

    osc.connect(oscGain);
    oscGain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.09);

    // Filtered leather snap
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isPerfect ? 2100 : 1350, now);
    filter.Q.setValueAtTime(1.2, now);

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.0001, now);
    nGain.gain.linearRampToValueAtTime(0.45 * loudness, now + 0.002);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.065);

    if (isPerfect) {
      const ping = this.ctx.createOscillator();
      const pGain = this.ctx.createGain();
      ping.type = 'sine';
      ping.frequency.setValueAtTime(isPower ? 1046.5 : 880, now);
      pGain.gain.setValueAtTime(0.0001, now);
      pGain.gain.linearRampToValueAtTime(0.14, now + 0.004);
      pGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
      ping.connect(pGain);
      pGain.connect(this.sfxGain);
      ping.start(now);
      ping.stop(now + 0.10);
    }
  }

  playMilestone() {
    if (this.sfxMuted) return;
    this.init();
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const t = now + i * 0.055;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.18, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.21);
    });
  }
}
