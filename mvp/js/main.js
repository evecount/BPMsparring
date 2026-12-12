import { AudioEngine } from './audio.js';
import { CalibrationManager } from './calibration.js';
import { RoundDirector } from './choreography.js';
import { BUILD_STAMP, INTENSITIES } from './config.js';
import { ViewportMapper } from './coords.js';
import { HitDetector } from './hit-detection.js';
import { EmojiParticleSystem } from './particles.js';
import { GameRenderer } from './renderer.js';
import { VisionTracker } from './tracker.js';

const SCRIM_ALPHA = {
  bright: 0.15,
  balanced: 0.32,
  dark: 0.5,
};

const el = {
  video: document.getElementById('webcam-video'),
  canvas: document.getElementById('game-canvas'),
  topBar: document.getElementById('top-bar'),
  hudStatus: document.getElementById('hud-status'),
  hudStatusText: document.getElementById('hud-status-text'),
  hudTimer: document.getElementById('hud-timer'),
  btnSwitchWebcam: document.getElementById('btn-switch-webcam'),
  btnOptionsToggle: document.getElementById('btn-options-toggle'),
  btnPause: document.getElementById('btn-pause'),
  btnDebugToggle: document.getElementById('btn-debug-toggle'),
  btnStopCamera: document.getElementById('btn-stop-camera'),

  optionsSidebar: document.getElementById('options-sidebar'),
  btnOptionsClose: document.getElementById('btn-options-close'),
  intensityPills: document.getElementById('intensity-pills'),
  hudBpm: document.getElementById('hud-bpm'),
  btnBpmDown: document.getElementById('btn-bpm-down'),
  btnBpmUp: document.getElementById('btn-bpm-up'),
  btnBeatMode: document.getElementById('btn-beat-mode'),
  btnSfxMute: document.getElementById('btn-sfx-mute'),
  optSeated: document.getElementById('opt-seated'),
  optCalm: document.getElementById('opt-calm'),
  optArmOff: document.getElementById('opt-arm-off'),
  optArmLeft: document.getElementById('opt-arm-left'),
  optArmRight: document.getElementById('opt-arm-right'),
  optDimBright: document.getElementById('opt-dim-bright'),
  optDimBalanced: document.getElementById('opt-dim-balanced'),
  optDimDark: document.getElementById('opt-dim-dark'),
  btnSidebarCalibrate: document.getElementById('btn-sidebar-calibrate'),
  btnSidebarHome: document.getElementById('btn-sidebar-home'),

  readyDock: document.getElementById('ready-dock'),
  btnQuickStart: document.getElementById('btn-quick-start'),
  btnStartCalibrate: document.getElementById('btn-start-calibrate'),
  readyError: document.getElementById('ready-error'),

  calBanner: document.getElementById('cal-banner'),
  calTitle: document.getElementById('cal-title'),
  calSub: document.getElementById('cal-sub'),
  calProgressFill: document.getElementById('cal-progress-fill'),
  btnCalSkip: document.getElementById('btn-cal-skip'),
  btnCalCancel: document.getElementById('btn-cal-cancel'),

  pausePill: document.getElementById('pause-pill'),
  pauseTitle: document.getElementById('pause-title'),
  pauseMsg: document.getElementById('pause-msg'),
  btnResume: document.getElementById('btn-resume'),
  btnEndEarly: document.getElementById('btn-end-early'),

  debugDrawer: document.getElementById('debug-drawer'),
  dbgModePose: document.getElementById('dbg-mode-pose'),
  dbgModeHand: document.getElementById('dbg-mode-hand'),
  dbgModeMouse: document.getElementById('dbg-mode-mouse'),
  dbgRes720: document.getElementById('dbg-res-720'),
  dbgRes480: document.getElementById('dbg-res-480'),
  dbgToggleGrid: document.getElementById('dbg-toggle-grid'),
  dbgToggleTrails: document.getElementById('dbg-toggle-trails'),
  dbgToggleFreePunch: document.getElementById('dbg-toggle-freepunch'),
  dbgResetStats: document.getElementById('dbg-reset-stats'),

  landingScreen: document.getElementById('landing-screen'),
  btnAllowCamera: document.getElementById('btn-allow-camera'),
  btnMouseMode: document.getElementById('btn-mouse-mode'),
  landingError: document.getElementById('landing-error'),
  buildStampText: document.getElementById('build-stamp-text'),

  endScreen: document.getElementById('end-screen'),
  endHits: document.getElementById('end-hits'),
  endStreak: document.getElementById('end-streak'),
  endPerfects: document.getElementById('end-perfects'),
  endMinutes: document.getElementById('end-minutes'),
  endScore: document.getElementById('end-score'),
  btnPlayAgain: document.getElementById('btn-play-again'),
  btnEndRecalibrate: document.getElementById('btn-end-recalibrate'),
  btnEndReady: document.getElementById('btn-end-ready'),
};

el.buildStampText.textContent = BUILD_STAMP;

const mapper = new ViewportMapper();
const particles = new EmojiParticleSystem(120);
const renderer = new GameRenderer(el.canvas, mapper, particles);
const tracker = new VisionTracker();
const calibration = new CalibrationManager();
const hitDetector = new HitDetector();
const audio = new AudioEngine();
const director = new RoundDirector();

const state = {
  screen: 'landing', // 'landing' | 'ready' | 'calibrating' | 'playing' | 'end'
  intensity: 'normal',
  seated: false,
  oneArm: 'off',
  calmMode: false,
  videoDim: 'balanced', // 'bright' | 'balanced' | 'dark'
  optionsOpen: true,
  freePunchMode: false,
  modelStatus: 'idle', // 'idle' | 'loading' | 'ready' | 'error'
  modelStatusText: 'Ready',
  trackingLostSinceMs: null,
  autoPausedForTracking: false,
  lastLightCheckMs: 0,
  lastBrightness: null,
  debug: {
    enabled: false,
    showGrid: true,
    showTrails: true,
  },
};

function showError(msg) {
  if (!msg) {
    el.landingError.classList.add('hidden');
    el.landingError.textContent = '';
    return;
  }
  el.landingError.textContent = msg;
  el.landingError.classList.remove('hidden');
}

function showReadyError(msg) {
  if (!msg) {
    el.readyError.classList.add('hidden');
    el.readyError.textContent = '';
    return;
  }
  el.readyError.textContent = msg;
  el.readyError.classList.remove('hidden');
}

function setStatusBadge(kind, text) {
  state.modelStatus = kind;
  state.modelStatusText = text;
  el.hudStatusText.textContent = text;
  el.hudStatus.classList.toggle('loading', kind === 'loading');
  el.hudStatus.classList.toggle('warn', kind === 'error');
}

function formatTime(secLeft) {
  const s = Math.max(0, Math.ceil(secLeft));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function syncUiVisibility() {
  const inArena =
    state.screen === 'ready' ||
    state.screen === 'calibrating' ||
    state.screen === 'playing';

  el.landingScreen.classList.toggle('hidden', state.screen !== 'landing');
  el.endScreen.classList.toggle('hidden', state.screen !== 'end');
  el.topBar.classList.toggle('hidden', !inArena);
  el.readyDock.classList.toggle('hidden', state.screen !== 'ready');
  el.calBanner.classList.toggle('hidden', state.screen !== 'calibrating');
  el.optionsSidebar.classList.toggle('hidden', !inArena || !state.optionsOpen);
  el.debugDrawer.classList.toggle('hidden', !inArena || !state.debug.enabled);

  el.hudTimer.classList.toggle('hidden', state.screen !== 'playing');
  el.btnPause.classList.toggle('hidden', state.screen !== 'playing');
  el.btnSwitchWebcam.classList.toggle('hidden', !inArena || tracker.mode !== 'mouse');

  const isPaused = state.screen === 'playing' && director.paused;
  el.pausePill.classList.toggle('hidden', !isPaused);

  el.btnOptionsToggle.classList.toggle('active', state.optionsOpen);
  el.btnDebugToggle.classList.toggle('active', state.debug.enabled);
  el.btnPause.textContent = director.paused ? 'Resume' : 'Pause';
  el.hudBpm.textContent = `${audio.bpm} BPM`;

  // Debug controls state
  el.dbgModePose.classList.toggle('active', tracker.mode === 'pose');
  el.dbgModeHand.classList.toggle('active', tracker.mode === 'hand');
  el.dbgModeMouse.classList.toggle('active', tracker.mode === 'mouse');
  el.dbgRes720.classList.toggle('active', tracker.requestedResolution.width === 1280);
  el.dbgRes480.classList.toggle('active', tracker.requestedResolution.width === 640);
  el.dbgToggleGrid.classList.toggle('active', state.debug.showGrid);
  el.dbgToggleGrid.textContent = `Grid: ${state.debug.showGrid ? 'On' : 'Off'}`;
  el.dbgToggleTrails.classList.toggle('active', state.debug.showTrails);
  el.dbgToggleTrails.textContent = `Trails: ${state.debug.showTrails ? 'On' : 'Off'}`;
  el.dbgToggleFreePunch.classList.toggle('active', state.freePunchMode);
  el.dbgToggleFreePunch.textContent = `10-Punch Free Test: ${state.freePunchMode ? 'On' : 'Off'}`;
}

function readSidebarOptions() {
  state.seated = el.optSeated.checked;
  state.calmMode = el.optCalm.checked;
}

function loadModelInBackground(mode) {
  if (mode === 'mouse') {
    setStatusBadge('ready', 'Mouse Test Mode');
    return;
  }
  const label = mode === 'pose' ? 'Pose Lite' : 'HandLandmarker';
  setStatusBadge('loading', `Loading ${label}…`);
  tracker
    .ensureModel(mode)
    .then(() => {
      if (tracker.mode === mode) {
        setStatusBadge('ready', `${label} Ready (${tracker.activeDelegate})`);
      }
    })
    .catch(() => {
      if (tracker.mode === mode) {
        setStatusBadge('error', `${label} failed to load — check network or switch to Mouse`);
      }
    });
}

async function ensureCameraAndTracker(mode = 'pose') {
  showError('');
  showReadyError('');
  if (mode !== 'mouse') {
    if (!tracker.stream) {
      await tracker.startCamera(el.video, tracker.requestedResolution);
    }
    tracker.mode = mode;
    tracker.metrics.mode = mode;
    tracker.leftFilter.reset();
    tracker.rightFilter.reset();
    loadModelInBackground(mode);
  } else {
    tracker.mode = 'mouse';
    tracker.metrics.mode = 'mouse';
    tracker.leftFilter.reset();
    tracker.rightFilter.reset();
    setStatusBadge('ready', 'Mouse Test Mode');
  }
}

async function startCalibrationWithCamera() {
  showReadyError('');
  if (tracker.mode === 'mouse' || !tracker.stream) {
    try {
      await ensureCameraAndTracker('pose');
      syncUiVisibility();
    } catch (err) {
      if (state.screen === 'end') {
        enterReadyStage();
      }
      setStatusBadge('error', 'Camera unavailable');
      showReadyError(tracker.cameraError || err.message);
      return;
    }
  }
  enterCalibration();
}

function startBeatScheduler(bpm) {
  audio.startBeats(bpm, (beatInfo) => {
    const cue = director.onBeat(beatInfo);
    audio.setRestBar(director.isRestBar);
    if (cue && !state.calmMode) {
      const pads = calibration.getActivePads({
        intensity: state.intensity,
        seated: state.seated,
        oneArm: state.oneArm,
      });
      const pad = pads[cue.padId];
      if (pad) {
        const c = mapper.normToCanvas(pad.x, pad.y);
        particles.clearNearPad(c.x, c.y, mapper.normLenToPx(pad.r));
      }
    }
  });
}

function beginRound() {
  readSidebarOptions();
  particles.initSprites();
  particles.clearAll();
  hitDetector.reset();
  calibration.resetLiveCenter();
  state.trackingLostSinceMs = null;
  state.autoPausedForTracking = false;
  state.optionsOpen = false; // Clear playfield for round

  director.start({
    intensity: state.intensity,
    seated: state.seated,
    oneArm: state.oneArm,
  });

  state.screen = 'playing';
  const cfg = INTENSITIES[state.intensity] || INTENSITIES.normal;
  startBeatScheduler(audio.bpm || cfg.defaultBpm);
  syncUiVisibility();
}

function enterCalibration() {
  audio.stopBeats();
  director.active = false;
  state.optionsOpen = false;
  calibration.start({
    seated: state.seated,
    oneArm: state.oneArm,
    intensity: state.intensity,
  });
  state.screen = 'calibrating';
  syncUiVisibility();
}

function enterReadyStage() {
  audio.stopBeats();
  director.active = false;
  hitDetector.reset();
  state.screen = 'ready';
  state.optionsOpen = true;
  syncUiVisibility();
}

function finishRound() {
  audio.stopBeats();
  director.active = false;
  const sum = director.getSummary();
  el.endHits.textContent = String(sum.hits);
  el.endStreak.textContent = String(sum.bestStreak);
  el.endPerfects.textContent = String(sum.perfectCount);
  el.endMinutes.textContent = sum.minutesMoved.toFixed(1);
  el.endScore.textContent = sum.score.toLocaleString();
  state.screen = 'end';
  syncUiVisibility();
}

function goHome() {
  audio.stopBeats();
  director.active = false;
  tracker.stopCamera();
  particles.clearAll();
  state.screen = 'landing';
  syncUiVisibility();
}

// First window: Allow Facing Camera to Start Game
el.btnAllowCamera.addEventListener('click', async () => {
  showError('');
  audio.init();
  particles.initSprites();
  try {
    el.btnAllowCamera.disabled = true;
    el.btnAllowCamera.textContent = 'Requesting Camera…';
    await tracker.startCamera(el.video, tracker.requestedResolution);
    tracker.mode = 'pose';
    tracker.metrics.mode = 'pose';
    hitDetector.reset();
    state.screen = 'ready';
    state.optionsOpen = true;
    loadModelInBackground('pose');
    syncUiVisibility();
  } catch (err) {
    showError(tracker.cameraError || err.message);
  } finally {
    el.btnAllowCamera.disabled = false;
    el.btnAllowCamera.textContent = 'Allow Facing Camera to Start Game';
  }
});

// Quiet fallback: Mouse Test Mode enters the same Ready Stage with sidebars
el.btnMouseMode.addEventListener('click', async () => {
  showError('');
  audio.init();
  particles.initSprites();
  tracker.stopCamera();
  await tracker.setMode('mouse');
  setStatusBadge('ready', 'Mouse Test Mode');
  hitDetector.reset();
  state.screen = 'ready';
  state.optionsOpen = true;
  syncUiVisibility();
});

// Ready Dock buttons
el.btnQuickStart.addEventListener('click', beginRound);
el.btnStartCalibrate.addEventListener('click', startCalibrationWithCamera);
el.btnSwitchWebcam.addEventListener('click', async () => {
  try {
    await ensureCameraAndTracker('pose');
    syncUiVisibility();
  } catch (err) {
    setStatusBadge('error', 'Camera unavailable');
    showReadyError(tracker.cameraError || err.message);
  }
});

// Left Options Sidebar bindings
el.btnOptionsToggle.addEventListener('click', () => {
  state.optionsOpen = !state.optionsOpen;
  syncUiVisibility();
});
el.btnOptionsClose.addEventListener('click', () => {
  state.optionsOpen = false;
  syncUiVisibility();
});

el.intensityPills.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-intensity]');
  if (!btn) return;
  state.intensity = btn.dataset.intensity;
  for (const b of el.intensityPills.querySelectorAll('button')) {
    b.classList.toggle('active', b === btn);
  }
  const cfg = INTENSITIES[state.intensity] || INTENSITIES.normal;
  audio.setBpm(cfg.defaultBpm);
  el.hudBpm.textContent = `${audio.bpm} BPM`;
});

el.optSeated.addEventListener('change', readSidebarOptions);
el.optCalm.addEventListener('change', readSidebarOptions);

function setOneArm(arm) {
  state.oneArm = arm;
  el.optArmOff.classList.toggle('active', arm === 'off');
  el.optArmLeft.classList.toggle('active', arm === 'left');
  el.optArmRight.classList.toggle('active', arm === 'right');
}
el.optArmOff.addEventListener('click', () => setOneArm('off'));
el.optArmLeft.addEventListener('click', () => setOneArm('left'));
el.optArmRight.addEventListener('click', () => setOneArm('right'));

function setVideoDim(dim) {
  state.videoDim = dim;
  el.optDimBright.classList.toggle('active', dim === 'bright');
  el.optDimBalanced.classList.toggle('active', dim === 'balanced');
  el.optDimDark.classList.toggle('active', dim === 'dark');
}
el.optDimBright.addEventListener('click', () => setVideoDim('bright'));
el.optDimBalanced.addEventListener('click', () => setVideoDim('balanced'));
el.optDimDark.addEventListener('click', () => setVideoDim('dark'));

el.btnSidebarCalibrate.addEventListener('click', startCalibrationWithCamera);
el.btnSidebarHome.addEventListener('click', goHome);

el.btnBpmDown.addEventListener('click', () => {
  audio.setBpm(audio.bpm - 4);
  el.hudBpm.textContent = `${audio.bpm} BPM`;
});
el.btnBpmUp.addEventListener('click', () => {
  audio.setBpm(audio.bpm + 4);
  el.hudBpm.textContent = `${audio.bpm} BPM`;
});

el.btnBeatMode.addEventListener('click', () => {
  const order = ['groove', 'metronome', 'mute'];
  const next = order[(order.indexOf(audio.beatMode) + 1) % order.length];
  audio.setBeatMode(next);
  const label = next === 'groove' ? 'Groove' : next === 'metronome' ? 'Metronome' : 'Mute';
  el.btnBeatMode.textContent = `Beat: ${label}`;
});

el.btnSfxMute.addEventListener('click', () => {
  audio.setSfxMuted(!audio.sfxMuted);
  el.btnSfxMute.textContent = `SFX: ${audio.sfxMuted ? 'Muted' : 'On'}`;
});

// Calibration controls
el.btnCalSkip.addEventListener('click', () => {
  calibration.skipOrAcceptCurrentStep(performance.now());
  if (calibration.step === 'DONE') {
    beginRound();
  }
});
el.btnCalCancel.addEventListener('click', enterReadyStage);

// Top HUD controls
el.btnPause.addEventListener('click', () => {
  if (state.screen !== 'playing') return;
  if (director.paused) {
    director.resume();
    startBeatScheduler(audio.bpm);
  } else {
    director.pause();
    audio.stopBeats();
  }
  syncUiVisibility();
});

el.btnResume.addEventListener('click', () => {
  if (state.screen !== 'playing') return;
  state.autoPausedForTracking = false;
  state.trackingLostSinceMs = null;
  director.resume();
  startBeatScheduler(audio.bpm);
  syncUiVisibility();
});

el.btnEndEarly.addEventListener('click', finishRound);

el.btnDebugToggle.addEventListener('click', () => {
  state.debug.enabled = !state.debug.enabled;
  syncUiVisibility();
});

el.btnStopCamera.addEventListener('click', goHome);

// Debug Drawer A/B controls
el.dbgModePose.addEventListener('click', async () => {
  try {
    await ensureCameraAndTracker('pose');
    syncUiVisibility();
  } catch (err) {
    console.error(err);
  }
});

el.dbgModeHand.addEventListener('click', async () => {
  try {
    await ensureCameraAndTracker('hand');
    syncUiVisibility();
  } catch (err) {
    console.error(err);
  }
});

el.dbgModeMouse.addEventListener('click', async () => {
  tracker.stopCamera();
  await tracker.setMode('mouse');
  setStatusBadge('ready', 'Mouse Test Mode');
  syncUiVisibility();
});

el.dbgRes720.addEventListener('click', async () => {
  await tracker.setResolution(1280, 720).catch(() => {});
  syncUiVisibility();
});

el.dbgRes480.addEventListener('click', async () => {
  await tracker.setResolution(640, 480).catch(() => {});
  syncUiVisibility();
});

el.dbgToggleGrid.addEventListener('click', () => {
  state.debug.showGrid = !state.debug.showGrid;
  syncUiVisibility();
});

el.dbgToggleTrails.addEventListener('click', () => {
  state.debug.showTrails = !state.debug.showTrails;
  syncUiVisibility();
});

el.dbgToggleFreePunch.addEventListener('click', () => {
  state.freePunchMode = !state.freePunchMode;
  syncUiVisibility();
});

el.dbgResetStats.addEventListener('click', () => {
  hitDetector.resetTunnelStats();
});

// End card actions
el.btnPlayAgain.addEventListener('click', beginRound);
el.btnEndRecalibrate.addEventListener('click', startCalibrationWithCamera);
el.btnEndReady.addEventListener('click', enterReadyStage);

// Keyboard shortcuts: D = Debug sidebar, O = Options sidebar
window.addEventListener('keydown', (e) => {
  if (state.screen === 'landing' || state.screen === 'end') return;
  if (e.key === 'd' || e.key === 'D') {
    state.debug.enabled = !state.debug.enabled;
    syncUiVisibility();
  } else if (e.key === 'o' || e.key === 'O') {
    state.optionsOpen = !state.optionsOpen;
    syncUiVisibility();
  }
});

// Mouse Test Mode pointer tracking
el.canvas.addEventListener('pointermove', (e) => {
  if (tracker.mode !== 'mouse') return;
  const rect = el.canvas.getBoundingClientRect();
  const px = e.clientX - rect.left;
  const py = e.clientY - rect.top;
  const norm = mapper.canvasToNorm(px, py);
  tracker.setMouseNorm(norm.x, norm.y, e.shiftKey);
});

el.canvas.addEventListener('pointerdown', (e) => {
  if (tracker.mode !== 'mouse') return;
  audio.init();
  const rect = el.canvas.getBoundingClientRect();
  const px = e.clientX - rect.left;
  const py = e.clientY - rect.top;
  const norm = mapper.canvasToNorm(px, py);
  tracker.setMouseNorm(norm.x, norm.y, e.shiftKey);
});

el.canvas.addEventListener('pointerleave', () => {
  if (tracker.mode === 'mouse') {
    tracker.clearMouse();
  }
});

function handleHits(hits, pads, nowMs, isFreePreview = false) {
  for (const hit of hits) {
    const pad = pads[hit.padId];
    if (!pad) continue;

    const c = mapper.normToCanvas(pad.x, pad.y);
    const padPxR = mapper.normLenToPx(pad.r);

    audio.playThock(pad.id, hit.grade, hit.isPower);
    renderer.triggerPadImpact(pad.id, pad.color, nowMs);

    if (!isFreePreview && state.screen === 'playing' && !state.freePunchMode) {
      const outcome = director.applyHit(hit);
      const sub = hit.isPower ? 'POWER +20' : hit.offHand ? 'OFF-HAND' : '';
      renderer.triggerPopup(c.x, c.y - padPxR * 0.5, hit.grade, pad.color, sub, nowMs);

      if (!state.calmMode) {
        particles.spawnHitBurst(
          c.x,
          c.y,
          padPxR,
          pad.emojis,
          hit.isPower,
          tracker.metrics.autoDegrade
        );
        if (outcome.milestone) {
          const centerPx = mapper.normToCanvas(
            calibration.liveCenter.x,
            calibration.liveCenter.y
          );
          particles.spawnMilestoneExplosion(
            centerPx.x,
            centerPx.y,
            padPxR,
            tracker.metrics.autoDegrade
          );
          renderer.triggerMilestoneShake(nowMs);
          renderer.triggerPopup(
            centerPx.x,
            centerPx.y - 68,
            outcome.milestoneLabel,
            '#facc15',
            '',
            nowMs
          );
          audio.playMilestone();
        }
      }
    } else {
      // Ready-stage live preview or Debug Free-Punch mode
      const label = hit.sweptOnly ? 'SWEPT!' : pad.short;
      renderer.triggerPopup(
        c.x,
        c.y - padPxR * 0.4,
        label,
        pad.color,
        hit.isPower ? 'POWER' : '',
        nowMs
      );
      if (!state.calmMode) {
        particles.spawnHitBurst(
          c.x,
          c.y,
          padPxR,
          pad.emojis,
          hit.isPower,
          tracker.metrics.autoDegrade
        );
      }
    }
  }
}

function mainLoop(nowMs) {
  requestAnimationFrame(mainLoop);

  const frame = tracker.step(nowMs);
  const autoDegrade = tracker.metrics.autoDegrade;
  let calUi = null;

  if (state.screen === 'calibrating') {
    if (nowMs - state.lastLightCheckMs > 1200) {
      state.lastLightCheckMs = nowMs;
      state.lastBrightness = tracker.sampleFrameBrightness();
    }
    calUi = calibration.update(frame, state.lastBrightness, nowMs);
    el.calTitle.textContent = calUi.prompt;
    el.calSub.textContent = calUi.subPrompt;
    el.calProgressFill.style.width = `${Math.round(calUi.progress * 100)}%`;

    if (calUi.confirmedPadId && calUi.confirmPads) {
      const pad = calUi.confirmPads[calUi.confirmedPadId];
      audio.playThock(pad.id, 'PERFECT', false);
      renderer.triggerPadImpact(pad.id, pad.color, nowMs);
    }

    if (calibration.step === 'DONE') {
      beginRound();
    }
  }

  const pads = calibration.getActivePads({
    intensity: state.intensity,
    seated: state.seated,
    oneArm: state.oneArm,
  });

  if (state.screen === 'ready') {
    // Allow live test-punching pads right away while browsing Options
    const hits = hitDetector.detectHits({
      frame,
      pads,
      activeCues: [],
      shoulderCenter: calibration.liveCenter,
      shoulderWidth: calibration.profile.shoulderWidth,
      freePunchMode: true,
      nowMs,
    });
    handleHits(hits, pads, nowMs, true);
  } else if (state.screen === 'playing') {
    // Pause gracefully if webcam tracking drops for >1.2s (never in Mouse mode or while model still loading)
    if (tracker.mode !== 'mouse' && state.modelStatus === 'ready') {
      if (!frame.hasTracking) {
        if (state.trackingLostSinceMs === null) {
          state.trackingLostSinceMs = nowMs;
        } else if (!director.paused && nowMs - state.trackingLostSinceMs > 1200) {
          state.autoPausedForTracking = true;
          director.pause();
          audio.stopBeats();
          el.pauseTitle.textContent = 'Step Back Into Frame';
          el.pauseMsg.textContent = 'We lost sight of you for a moment. Stand in view to continue.';
          syncUiVisibility();
        }
      } else {
        state.trackingLostSinceMs = null;
        if (state.autoPausedForTracking && director.paused) {
          state.autoPausedForTracking = false;
          director.resume();
          startBeatScheduler(audio.bpm);
          syncUiVisibility();
        }
      }
    }

    // Gentle shoulder center re-anchor only between active cues
    if (frame.pose && director.activeCues.length === 0) {
      calibration.updateGentleDrift(frame.pose, true);
    }

    const { justFinished } = director.tick(nowMs);
    el.hudTimer.textContent = formatTime(director.durationSec - director.elapsedSec);

    if (!director.paused) {
      const hits = hitDetector.detectHits({
        frame,
        pads,
        activeCues: director.activeCues,
        shoulderCenter: calibration.liveCenter,
        shoulderWidth: calibration.profile.shoulderWidth,
        freePunchMode: state.freePunchMode,
        nowMs,
      });
      handleHits(hits, pads, nowMs, false);
    }

    if (justFinished) {
      if (!state.calmMode) {
        const centerPx = mapper.normToCanvas(calibration.liveCenter.x, calibration.liveCenter.y);
        particles.spawnMilestoneExplosion(centerPx.x, centerPx.y, 75, autoDegrade);
        audio.playMilestone();
      }
      finishRound();
    }
  }

  const leftInset = state.optionsOpen ? 296 : 0;
  const rightInset = state.debug.enabled ? window.innerWidth - 356 : 0;

  renderer.render({
    video: el.video,
    frame,
    pads,
    activeCues: state.screen === 'playing' ? director.activeCues : [],
    directorState: state.screen === 'playing' ? director : null,
    calibrationUi: calUi,
    shoulderCenter: calibration.liveCenter,
    calmMode: state.calmMode,
    autoDegrade,
    videoScrimAlpha: SCRIM_ALPHA[state.videoDim] ?? SCRIM_ALPHA.balanced,
    debug: state.debug.enabled
      ? {
          enabled: true,
          showGrid: state.debug.showGrid,
          showTrails: state.debug.showTrails,
          metrics: tracker.metrics,
          leftInset,
          rightInset,
        }
      : null,
    hitStats: hitDetector.stats,
    nowMs,
  });
}

syncUiVisibility();
requestAnimationFrame(mainLoop);
