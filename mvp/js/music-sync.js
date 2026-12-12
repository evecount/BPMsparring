/**
 * Local-only live music analyzer & Phase-Locked Loop (PLL) beat grid.
 * Supports: Tab/System Audio (getDisplayMedia), Room Mic (getUserMedia),
 * Local Audio File (<audio> element), and Built-in synthesized beats.
 * Zero recording, zero upload, zero track identification.
 */
function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
}

function foldBpm(rawBpm, minBpm = 68, maxBpm = 160) {
  let bpm = rawBpm;
  if (!Number.isFinite(bpm) || bpm <= 0) return 120;
  while (bpm < minBpm) bpm *= 2;
  while (bpm > maxBpm) bpm /= 2;
  return Math.min(165, Math.max(65, bpm));
}

export class BeatGridPLL {
  constructor(initialBpm = 120) {
    this.bpm = initialBpm;
    this.confidence = 0;
    this.lockState = 'listening'; // 'listening' | 'locking' | 'locked'
    this.nextBeatMs = 0;
    this.lastBeatPulseMs = 0;
    this.beatIndex = 0;
    this.recentOnsets = [];
    this.tapHistory = [];
    this.lastOnsetMs = -Infinity;
  }

  reset(initialBpm = 120, nowMs = performance.now()) {
    this.bpm = Math.min(165, Math.max(65, initialBpm));
    this.confidence = 0;
    this.lockState = 'listening';
    this.beatIndex = 0;
    this.recentOnsets = [];
    this.tapHistory = [];
    this.lastOnsetMs = -Infinity;
    this.lastBeatPulseMs = 0;
    this.nextBeatMs = nowMs + 60000 / this.bpm;
  }

  registerOnset(nowMs) {
    if (nowMs - this.lastOnsetMs < 200) return false;
    this.lastOnsetMs = nowMs;
    this.recentOnsets.push(nowMs);
    if (this.recentOnsets.length > 16) this.recentOnsets.shift();

    if (this.recentOnsets.length >= 4) {
      const candidateBpms = [];
      for (let i = 1; i < this.recentOnsets.length; i += 1) {
        const ioi = this.recentOnsets[i] - this.recentOnsets[i - 1];
        if (ioi >= 220 && ioi <= 1600) {
          candidateBpms.push(foldBpm(60000 / ioi, 68, 160));
        }
      }
      if (candidateBpms.length >= 2) {
        const estBpm = median(candidateBpms);
        const alpha = this.confidence < 0.45 ? 0.24 : 0.14;
        this.bpm = Math.min(165, Math.max(65, this.bpm * (1 - alpha) + estBpm * alpha));

        const spread =
          candidateBpms.reduce((s, b) => s + Math.abs(b - estBpm), 0) / candidateBpms.length;
        this.confidence = Math.max(0, Math.min(1, 1 - spread / 22));
        this.lockState =
          this.confidence >= 0.65 ? 'locked' : this.confidence >= 0.28 ? 'locking' : 'listening';
      }
    } else if (this.recentOnsets.length >= 2) {
      this.lockState = 'locking';
    }

    // Adaptive phase nudge: stronger while locking, smooth for live rubato
    if (this.nextBeatMs > 0) {
      const beatDurMs = 60000 / this.bpm;
      const prevBeatMs = this.nextBeatMs - beatDurMs;
      const errToNext = this.nextBeatMs - nowMs;
      const errToPrev = nowMs - prevBeatMs;
      const pull = this.confidence >= 0.65 ? 0.20 : 0.28;
      if (Math.abs(errToNext) < beatDurMs * 0.40) {
        this.nextBeatMs -= errToNext * pull;
      } else if (Math.abs(errToPrev) < beatDurMs * 0.40) {
        this.nextBeatMs += errToPrev * pull;
      }
    }

    return true;
  }

  tapBeat(nowMs = performance.now()) {
    if (this.tapHistory.length > 0 && nowMs - this.tapHistory[this.tapHistory.length - 1] > 2000) {
      this.tapHistory = [];
    }
    this.tapHistory.push(nowMs);
    if (this.tapHistory.length > 8) this.tapHistory.shift();

    if (this.tapHistory.length >= 2) {
      const iois = [];
      for (let i = 1; i < this.tapHistory.length; i += 1) {
        iois.push(this.tapHistory[i] - this.tapHistory[i - 1]);
      }
      const medIoi = median(iois);
      if (medIoi > 150) {
        this.bpm = foldBpm(60000 / medIoi, 65, 165);
        this.confidence = 0.95;
        this.lockState = 'locked';
      }
    }

    const beatDurMs = 60000 / this.bpm;
    this.lastBeatPulseMs = nowMs;
    this.nextBeatMs = nowMs + beatDurMs;
    return Math.round(this.bpm);
  }

  step(nowMs, isQuiet, onBeat) {
    if (this.nextBeatMs <= 0) {
      this.nextBeatMs = nowMs + 60000 / this.bpm;
    }

    const beatDurMs = 60000 / this.bpm;
    while (nowMs - this.nextBeatMs > beatDurMs * 1.5) {
      this.nextBeatMs += beatDurMs;
      this.beatIndex += 1;
    }

    if (nowMs >= this.nextBeatMs - 100) {
      const beatTimePerfMs = this.nextBeatMs;
      const idx = this.beatIndex;
      this.lastBeatPulseMs = nowMs;
      this.nextBeatMs += beatDurMs;
      this.beatIndex += 1;

      if (onBeat) {
        onBeat({
          beatIndex: idx,
          barIndex: Math.floor(idx / 4),
          beatInBar: idx % 4,
          beatTimePerfMs,
          beatDurationMs: beatDurMs,
          isQuiet,
        });
      }
    }
  }
}

export class MusicSyncEngine {
  constructor() {
    this.source = 'builtin'; // 'builtin' | 'tab' | 'mic' | 'file'
    this.ctx = null;
    this.analyser = null;
    this.sourceNode = null;
    this.stream = null;
    this.fileAudioEl = null;
    this.fileObjectUrl = null;

    this.pll = new BeatGridPLL(120);
    this.freqBins = null;
    this.timeBins = null;
    this.prevSpectrum = null;
    this.fluxHistory = [];
    this.silentSinceMs = null;
    this.silenceWarning = false;
    this.isQuiet = false;
    this.lastRms = 0;
    this.error = '';
    this.fileName = '';
  }

  _ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    if (!this.analyser) {
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.2;
      this.freqBins = new Uint8Array(this.analyser.frequencyBinCount);
      this.timeBins = new Uint8Array(this.analyser.fftSize);
      this.prevSpectrum = new Float32Array(65);
    }
  }

  stop() {
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignore
      }
      this.sourceNode = null;
    }
    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        // Ignore
      }
    }
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }
    if (this.fileAudioEl) {
      this.fileAudioEl.pause();
      this.fileAudioEl.src = '';
      this.fileAudioEl = null;
    }
    if (this.fileObjectUrl) {
      URL.revokeObjectURL(this.fileObjectUrl);
      this.fileObjectUrl = null;
    }
    this.source = 'builtin';
    this.silenceWarning = false;
    this.silentSinceMs = null;
    this.isQuiet = false;
    this.fileName = '';
    this.fluxHistory = [];
  }

  async startTabAudio() {
    this.stop();
    this.error = '';
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      this.error = 'Tab/System audio capture requires Chrome or Edge on desktop.';
      throw new Error(this.error);
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      // Immediately drop the video track — we only inspect local audio beats
      for (const vt of stream.getVideoTracks()) {
        vt.stop();
        stream.removeTrack(vt);
      }

      const audioTracks = stream.getAudioTracks();
      if (!audioTracks.length) {
        for (const t of stream.getTracks()) t.stop();
        this.error = 'No audio shared — pick your music tab and tick "Share tab audio".';
        throw new Error(this.error);
      }

      this._ensureContext();
      this.stream = stream;
      this.sourceNode = this.ctx.createMediaStreamSource(stream);
      this.sourceNode.connect(this.analyser);
      // Intentionally NOT connected to ctx.destination to avoid double audio echo

      this.source = 'tab';
      this.pll.reset(120, performance.now());
      this.silentSinceMs = performance.now();
      audioTracks[0].addEventListener('ended', () => {
        if (this.source === 'tab') {
          this.silenceWarning = true;
          this.error = 'Tab audio sharing stopped.';
        }
      });
    } catch (err) {
      if (!this.error) {
        this.error =
          err && err.name === 'NotAllowedError'
            ? 'Audio share cancelled. Pick your music tab and tick "Share tab audio".'
            : `Could not capture tab audio: ${err?.message || err}`;
      }
      throw err;
    }
  }

  async startMicAudio() {
    this.stop();
    this.error = '';
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.error = 'Microphone API unavailable in this browser.';
      throw new Error(this.error);
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        video: false,
      });

      this._ensureContext();
      this.stream = stream;
      this.sourceNode = this.ctx.createMediaStreamSource(stream);
      this.sourceNode.connect(this.analyser);

      this.source = 'mic';
      this.pll.reset(120, performance.now());
      this.silentSinceMs = performance.now();
    } catch (err) {
      this.error =
        err && err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Allow mic access or use Built-in Beat.'
          : `Could not start Room Mic: ${err?.message || err}`;
      throw err;
    }
  }

  async startFileAudio(file) {
    this.stop();
    this.error = '';
    if (!file) throw new Error('No audio file selected');

    try {
      this._ensureContext();
      this.fileObjectUrl = URL.createObjectURL(file);
      const audioEl = new Audio();
      audioEl.src = this.fileObjectUrl;
      audioEl.loop = true;
      audioEl.crossOrigin = 'anonymous';

      this.fileAudioEl = audioEl;
      this.sourceNode = this.ctx.createMediaElementSource(audioEl);
      this.sourceNode.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      await audioEl.play();

      this.source = 'file';
      this.fileName = file.name;
      this.pll.reset(120, performance.now());
      this.silentSinceMs = performance.now();
    } catch (err) {
      this.stop();
      this.error = `Could not play audio file: ${err?.message || err}`;
      throw err;
    }
  }

  tapBeat(nowMs = performance.now()) {
    return this.pll.tapBeat(nowMs);
  }

  getBpm() {
    return Math.round(this.pll.bpm);
  }

  setBpm(bpm) {
    this.pll.bpm = Math.min(165, Math.max(65, bpm));
  }

  getLockStatus() {
    return {
      source: this.source,
      bpm: this.getBpm(),
      confidence: Number(this.pll.confidence.toFixed(2)),
      lockState: this.source === 'builtin' ? 'builtin' : this.pll.lockState,
      lastBeatPulseMs: this.pll.lastBeatPulseMs,
      rms: Number((this.lastRms || 0).toFixed(4)),
      silenceWarning: this.silenceWarning,
    };
  }

  update(nowMs = performance.now(), onBeat = null) {
    if (this.source === 'builtin' || !this.analyser) return;

    this.analyser.getByteFrequencyData(this.freqBins);
    this.analyser.getByteTimeDomainData(this.timeBins);

    let sumSq = 0;
    for (let i = 0; i < this.timeBins.length; i += 1) {
      const v = (this.timeBins[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / this.timeBins.length);
    this.lastRms = rms;

    if (rms < 0.004) {
      if (this.silentSinceMs === null) this.silentSinceMs = nowMs;
      if (nowMs - this.silentSinceMs > 5000) this.silenceWarning = true;
    } else {
      this.silentSinceMs = null;
      this.silenceWarning = false;
    }
    this.isQuiet = rms < 0.008;

    // 3-band weighted spectral flux (bass 1..7, mid 8..28, high-mid 29..64)
    // captures jazz/classical/acoustic transients as well as kick drums.
    let weightedFlux = 0;
    let bandEnergy = 0;
    for (let b = 1; b <= 64; b += 1) {
      const val = this.freqBins[b] / 255;
      bandEnergy += val;
      const diff = val - this.prevSpectrum[b];
      if (diff > 0) {
        const w = b <= 7 ? 1.3 : b <= 28 ? 1.0 : 0.65;
        weightedFlux += diff * w;
      }
      this.prevSpectrum[b] = val;
    }
    const normFlux = weightedFlux / Math.max(0.18, bandEnergy / 64 + 0.12);

    this.fluxHistory.push(normFlux);
    if (this.fluxHistory.length > 40) this.fluxHistory.shift();

    if (this.fluxHistory.length >= 10) {
      const mean = this.fluxHistory.reduce((a, b) => a + b, 0) / this.fluxHistory.length;
      const variance =
        this.fluxHistory.reduce((a, b) => a + (b - mean) * (b - mean), 0) / this.fluxHistory.length;
      const threshold = mean + 1.35 * Math.sqrt(variance) + 0.05;
      if (normFlux > threshold) {
        this.pll.registerOnset(nowMs);
      }
    }

    this.pll.step(nowMs, this.isQuiet, onBeat);
  }
}
