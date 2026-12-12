import { AudioEngine } from './audio.js';
import {
  CalibrationManager,
  applyPadDrift,
  isDeskLayout,
  sampleRandomPadPosition,
} from './calibration.js';
import { RoundDirector } from './choreography.js';
import {
  BUILD_STAMP,
  INTENSITIES,
  PATTERN_MODES,
  PLAY_MODES,
  ROUND_DURATIONS,
  ROUND_DURATION_SEC,
  TIMING,
} from './config.js';
import { ViewportMapper } from './coords.js';
import { HitDetector } from './hit-detection.js';
import { MusicSyncEngine } from './music-sync.js';
import { EmojiParticleSystem } from './particles.js';
import { GameRenderer } from './renderer.js';
import { VisionTracker } from './tracker.js';

const SETTINGS_STORAGE_KEY = 'bpmsparring_settings_v1';

const SCRIM_ALPHA = {
  bright: 0.14,
  balanced: 0.28,
  dark: 0.48,
};

const el = {
  video: document.getElementById('webcam-video'),
  canvas: document.getElementById('game-canvas'),
  roundProgressWrap: document.getElementById('round-progress-wrap'),
  roundProgressFill: document.getElementById('round-progress-fill'),
  topBar: document.getElementById('top-bar'),
  hudStatus: document.getElementById('hud-status'),
  hudStatusText: document.getElementById('hud-status-text'),
  hudTimer: document.getElementById('hud-timer'),
  btnResetSession: document.getElementById('btn-reset-session'),
  btnOptionsToggle: document.getElementById('btn-options-toggle'),
  btnRailToggle: document.getElementById('btn-rail-toggle'),
  btnPause: document.getElementById('btn-pause'),

  optionsSidebar: document.getElementById('options-sidebar'),
  btnOptionsClose: document.getElementById('btn-options-close'),
  settingsLockBadge: document.getElementById('settings-lock-badge'),
  settingsFieldset: document.getElementById('settings-fieldset'),
  btnLockStart: document.getElementById('btn-lock-start'),
  btnLockResume: document.getElementById('btn-lock-resume'),
  btnUnlockSettings: document.getElementById('btn-unlock-settings'),
  btnRestartRound: document.getElementById('btn-restart-round'),
  optModeSparring: document.getElementById('opt-mode-sparring'),
  optModeFlow: document.getElementById('opt-mode-flow'),
  playModeHint: document.getElementById('playmode-hint'),
  optDrift: document.getElementById('opt-drift'),
  optInvisible: document.getElementById('opt-invisible'),
  optBoxingLabels: document.getElementById('opt-boxing-labels'),
  patternPills: document.getElementById('pattern-pills'),
  optReactionOffset: document.getElementById('opt-reaction-offset'),
  hudReactionOffset: document.getElementById('hud-reaction-offset'),
  optMusicTab: document.getElementById('opt-music-tab'),
  optMusicMic: document.getElementById('opt-music-mic'),
  optMusicFile: document.getElementById('opt-music-file'),
  optMusicBuiltin: document.getElementById('opt-music-builtin'),
  musicFileInput: document.getElementById('music-file-input'),
  btnTapBeat: document.getElementById('btn-tap-beat'),
  musicStatusLine: document.getElementById('music-status-line'),
  durationPills: document.getElementById('duration-pills'),
  intensityPills: document.getElementById('intensity-pills'),
  hudBpm: document.getElementById('hud-bpm'),
  btnBpmDown: document.getElementById('btn-bpm-down'),
  btnBpmUp: document.getElementById('btn-bpm-up'),
  btnBeatMode: document.getElementById('btn-beat-mode'),
  btnSfxMute: document.getElementById('btn-sfx-mute'),
  optDeskAuto: document.getElementById('opt-desk-auto'),
  optDeskDesk: document.getElementById('opt-desk-desk'),
  optDeskStand: document.getElementById('opt-desk-stand'),
  optCalm: document.getElementById('opt-calm'),
  optArmOff: document.getElementById('opt-arm-off'),
  optArmLeft: document.getElementById('opt-arm-left'),
  optArmRight: document.getElementById('opt-arm-right'),
  optDimBright: document.getElementById('opt-dim-bright'),
  optDimBalanced: document.getElementById('opt-dim-balanced'),
  optDimDark: document.getElementById('opt-dim-dark'),
  btnSidebarCalibrate: document.getElementById('btn-sidebar-calibrate'),
  btnExportSession: document.getElementById('btn-export-session'),
  btnDebugToggle: document.getElementById('btn-debug-toggle'),
  btnStopCamera: document.getElementById('btn-stop-camera'),

  liveRail: document.getElementById('live-rail'),
  btnRailClose: document.getElementById('btn-rail-close'),
  railLockState: document.getElementById('rail-lock-state'),
  railBeatLed: document.getElementById('rail-beat-led'),
  railBpm: document.getElementById('rail-bpm'),
  railMusicSource: document.getElementById('rail-music-source'),
  btnRailTap: document.getElementById('btn-rail-tap'),
  railReaction: document.getElementById('rail-reaction'),
  railScore: document.getElementById('rail-score'),
  railHits: document.getElementById('rail-hits'),
  railStreak: document.getElementById('rail-streak'),
  railAccuracy: document.getElementById('rail-accuracy'),
  railCoachText: document.getElementById('rail-coach-text'),
  railDartCount: document.getElementById('rail-dart-count'),
  railSweepCount: document.getElementById('rail-sweep-count'),
  btnRailExport: document.getElementById('btn-rail-export'),
  btnRailDebug: document.getElementById('btn-rail-debug'),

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
  btnDebugClose: document.getElementById('btn-debug-close'),
  dbgModePose: document.getElementById('dbg-mode-pose'),
  dbgModeHand: document.getElementById('dbg-mode-hand'),
  dbgModeMouse: document.getElementById('dbg-mode-mouse'),
  dbgRes720: document.getElementById('dbg-res-720'),
  dbgRes480: document.getElementById('dbg-res-480'),
  dbgToggleGrid: document.getElementById('dbg-toggle-grid'),
  dbgToggleTrails: document.getElementById('dbg-toggle-trails'),
  dbgToggleFreePunch: document.getElementById('dbg-toggle-freepunch'),
  dbgResetStats: document.getElementById('dbg-reset-stats'),
  debugError: document.getElementById('debug-error'),

  landingScreen: document.getElementById('landing-screen'),
  btnQuickGo: document.getElementById('btn-quick-go'),
  btnAllowCamera: document.getElementById('btn-allow-camera'),
  landingError: document.getElementById('landing-error'),
  buildStampText: document.getElementById('build-stamp-text'),

  endScreen: document.getElementById('end-screen'),
  endHits: document.getElementById('end-hits'),
  endStreak: document.getElementById('end-streak'),
  endPerfects: document.getElementById('end-perfects'),
  endMinutes: document.getElementById('end-minutes'),
  endScore: document.getElementById('end-score'),
  endAccuracy: document.getElementById('end-accuracy'),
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
const musicSync = new MusicSyncEngine();
const director = new RoundDirector();

const state = {
  screen: 'landing', // 'landing' | 'ready' | 'calibrating' | 'playing' | 'end'
  playMode: 'sparring', // 'sparring' | 'flow'
  patternMode: 'random', // 'random' | 'zigzag' | 'boxing' | 'taichi'
  reactionOffsetMs: TIMING.REACTION_OFFSET_MS,
  driftPads: true,
  invisiblePads: false,
  showBoxingLabels: false,
  preferredMusicSource: 'builtin',
  settingsLocked: false,
  roundDurationSec: ROUND_DURATION_SEC,
  intensity: 'normal',
  deskMode: 'auto', // 'auto' | 'desk' | 'standing'
  oneArm: 'off',
  calmMode: false,
  videoDim: 'balanced',
  optionsOpen: typeof window !== 'undefined' ? window.innerWidth >= 1180 : true,
  railOpen: typeof window !== 'undefined' ? window.innerWidth >= 1180 : true,
  coachMessage: 'Warm up on any pad, then press Lock Settings & Start Round.',
  freePunchMode: false,
  modelStatus: 'idle', // 'idle' | 'loading' | 'ready' | 'error'
  modelStatusText: 'Ready',
  trackingLostSinceMs: null,
  autoPausedForTracking: false,
  lastLightCheckMs: 0,
  lastBrightness: null,
  lastPointerActivityMs: performance.now(),
  debug: {
    enabled: false, // Closed by default
    showGrid: true,
    showTrails: true,
  },
};

function loadSavedSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return;
    const s = JSON.parse(raw);
    if (s.playMode && PLAY_MODES[s.playMode]) state.playMode = s.playMode;
    if (s.patternMode && PATTERN_MODES[s.patternMode]) state.patternMode = s.patternMode;
    if (typeof s.reactionOffsetMs === 'number') {
      state.reactionOffsetMs = Math.min(500, Math.max(0, s.reactionOffsetMs));
    }
    if (typeof s.driftPads === 'boolean') state.driftPads = s.driftPads;
    if (typeof s.invisiblePads === 'boolean') state.invisiblePads = s.invisiblePads;
    if (typeof s.showBoxingLabels === 'boolean') state.showBoxingLabels = s.showBoxingLabels;
    if (['builtin', 'mic', 'tab', 'file'].includes(s.preferredMusicSource)) {
      state.preferredMusicSource = s.preferredMusicSource;
    }
    if (typeof s.roundDurationSec === 'number' && ROUND_DURATIONS.includes(s.roundDurationSec)) {
      state.roundDurationSec = s.roundDurationSec;
    }
    if (s.intensity && INTENSITIES[s.intensity]) state.intensity = s.intensity;
    if (['auto', 'desk', 'standing'].includes(s.deskMode)) state.deskMode = s.deskMode;
    if (['off', 'left', 'right'].includes(s.oneArm)) state.oneArm = s.oneArm;
    if (typeof s.calmMode === 'boolean') state.calmMode = s.calmMode;
    if (SCRIM_ALPHA[s.videoDim] !== undefined) state.videoDim = s.videoDim;
    if (typeof s.bpm === 'number') audio.setBpm(s.bpm);
    if (['groove', 'metronome', 'mute'].includes(s.beatMode)) audio.setBeatMode(s.beatMode);
    if (typeof s.sfxMuted === 'boolean') audio.setSfxMuted(s.sfxMuted);
  } catch {
    // Ignore storage issues
  }
}

function saveSettings() {
  try {
    localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({
        playMode: state.playMode,
        patternMode: state.patternMode,
        reactionOffsetMs: state.reactionOffsetMs,
        driftPads: state.driftPads,
        invisiblePads: state.invisiblePads,
        showBoxingLabels: state.showBoxingLabels,
        preferredMusicSource: state.preferredMusicSource,
        roundDurationSec: state.roundDurationSec,
        intensity: state.intensity,
        deskMode: state.deskMode,
        oneArm: state.oneArm,
        calmMode: state.calmMode,
        videoDim: state.videoDim,
        bpm: audio.bpm,
        beatMode: audio.beatMode,
        sfxMuted: audio.sfxMuted,
      })
    );
  } catch {
    // Ignore storage issues
  }
}

function applySavedSettingsToControls() {
  for (const b of el.durationPills.querySelectorAll('button[data-duration]')) {
    b.classList.toggle('active', Number(b.dataset.duration) === state.roundDurationSec);
  }
  const durStr = formatTime(state.roundDurationSec);
  el.btnLockStart.textContent = `Lock Settings & Start Round (${durStr})`;
  el.btnQuickStart.textContent = `Lock Settings & Start Round (${durStr})`;
  for (const b of el.intensityPills.querySelectorAll('button')) {
    b.classList.toggle('active', b.dataset.intensity === state.intensity);
  }
  for (const b of el.patternPills.querySelectorAll('button[data-pattern]')) {
    b.classList.toggle('active', b.dataset.pattern === state.patternMode);
  }
  el.optModeSparring.classList.toggle('active', state.playMode === 'sparring');
  el.optModeFlow.classList.toggle('active', state.playMode === 'flow');
  el.optDrift.checked = state.driftPads;
  el.optInvisible.checked = state.invisiblePads;
  el.optBoxingLabels.checked = state.showBoxingLabels;
  el.optReactionOffset.value = String(state.reactionOffsetMs);
  el.hudReactionOffset.textContent = `${state.reactionOffsetMs} ms`;
  el.playModeHint.textContent =
    state.playMode === 'sparring'
      ? 'Sparring requires crisp dart punches (blocks sweeps); Flow allows gentle waves.'
      : 'Flow / Gentle: forgiving wave detection for easy elder-care & warm-up movement.';
  el.optCalm.checked = state.calmMode;
  el.optDeskAuto.classList.toggle('active', state.deskMode === 'auto');
  el.optDeskDesk.classList.toggle('active', state.deskMode === 'desk');
  el.optDeskStand.classList.toggle('active', state.deskMode === 'standing');
  el.optArmOff.classList.toggle('active', state.oneArm === 'off');
  el.optArmLeft.classList.toggle('active', state.oneArm === 'left');
  el.optArmRight.classList.toggle('active', state.oneArm === 'right');
  el.optDimBright.classList.toggle('active', state.videoDim === 'bright');
  el.optDimBalanced.classList.toggle('active', state.videoDim === 'balanced');
  el.optDimDark.classList.toggle('active', state.videoDim === 'dark');
  const beatLabel =
    audio.beatMode === 'groove' ? 'Groove' : audio.beatMode === 'metronome' ? 'Metronome' : 'Mute';
  el.btnBeatMode.textContent = `Beat: ${beatLabel}`;
  el.btnSfxMute.textContent = `SFX: ${audio.sfxMuted ? 'Muted' : 'On'}`;
  el.hudBpm.textContent = `${audio.bpm} BPM`;
}

function showBanner(elTarget, msg) {
  if (!msg) {
    elTarget.classList.add('hidden');
    elTarget.textContent = '';
    return;
  }
  elTarget.textContent = msg;
  elTarget.classList.remove('hidden');
}

function clearAllErrors() {
  showBanner(el.landingError, '');
  showBanner(el.readyError, '');
  showBanner(el.debugError, '');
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

function effectiveSeated() {
  if (state.deskMode === 'desk') return true;
  if (state.deskMode === 'standing') return false;
  return isDeskLayout(
    { shoulderWidth: calibration.liveShoulderWidth },
    { deskMode: 'auto' }
  );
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
  el.liveRail.classList.toggle('hidden', !inArena || !state.railOpen || state.debug.enabled);
  el.debugDrawer.classList.toggle('hidden', !inArena || !state.debug.enabled);

  const lockedNow = state.screen === 'playing' && state.settingsLocked;
  el.settingsFieldset.disabled = lockedNow;
  el.settingsLockBadge.textContent = lockedNow ? 'Locked' : 'Editing';
  el.settingsLockBadge.classList.toggle('locked', lockedNow);
  el.btnLockStart.classList.toggle('hidden', state.screen !== 'ready');
  el.btnUnlockSettings.classList.toggle('hidden', !(state.screen === 'playing' && state.settingsLocked));
  el.btnLockResume.classList.toggle('hidden', !(state.screen === 'playing' && !state.settingsLocked));
  el.btnRestartRound.classList.toggle('hidden', state.screen !== 'playing');

  el.hudTimer.classList.toggle('hidden', state.screen !== 'playing');
  el.roundProgressWrap.classList.toggle('hidden', state.screen !== 'playing');
  el.btnPause.classList.toggle('hidden', state.screen !== 'playing');

  const isPaused = state.screen === 'playing' && director.paused;
  el.pausePill.classList.toggle('hidden', !isPaused || !state.settingsLocked);

  el.btnOptionsToggle.classList.toggle('active', state.optionsOpen);
  el.btnRailToggle.classList.toggle('active', state.railOpen && !state.debug.enabled);
  el.btnDebugToggle.classList.toggle('active', state.debug.enabled);
  el.btnPause.textContent = director.paused ? 'Resume' : 'Pause';

  const musicSrc = musicSync.source;
  const activeBpm = musicSrc === 'builtin' ? audio.bpm : musicSync.getBpm();
  el.hudBpm.textContent = `${activeBpm} BPM`;

  el.optMusicTab.classList.toggle('active', musicSrc === 'tab');
  el.optMusicMic.classList.toggle('active', musicSrc === 'mic');
  el.optMusicFile.classList.toggle('active', musicSrc === 'file');
  el.optMusicBuiltin.classList.toggle('active', musicSrc === 'builtin');
  el.btnTapBeat.classList.toggle('hidden', musicSrc === 'builtin');
  el.btnSfxMute.textContent = `SFX: ${audio.sfxMuted ? 'Muted' : 'On'}`;

  el.dbgModePose.classList.toggle('active', tracker.mode === 'pose');
  el.dbgModeHand.classList.toggle('active', tracker.mode === 'hand');
  el.dbgModeMouse.classList.toggle('active', tracker.mode === 'mouse');
  el.dbgRes720.classList.toggle('active', tracker.requestedResolution.width === 1280);
  el.dbgRes480.classList.toggle('active', tracker.requestedResolution.width === 640);
  el.dbgToggleGrid.classList.toggle('active', state.debug.showGrid);
  el.dbgToggleGrid.textContent = `Grid + Hit Circle: ${state.debug.showGrid ? 'On' : 'Off'}`;
  el.dbgToggleTrails.classList.toggle('active', state.debug.showTrails);
  el.dbgToggleTrails.textContent = `Trails: ${state.debug.showTrails ? 'On' : 'Off'}`;
  el.dbgToggleFreePunch.classList.toggle('active', state.freePunchMode);
  el.dbgToggleFreePunch.textContent = `10-Punch Free Test: ${state.freePunchMode ? 'On' : 'Off'}`;
}

/**
 * Transactional camera + tracker mode switch.
 * Never mutates tracker.mode until the stream & model succeed; reverts cleanly on error.
 */
async function switchTrackerMode(targetMode) {
  clearAllErrors();
  const prevMode = tracker.mode;

  if (targetMode === 'mouse') {
    tracker.stopCamera();
    await tracker.setMode('mouse');
    setStatusBadge('ready', 'Mouse Test Mode');
    syncUiVisibility();
    return true;
  }

  const label = targetMode === 'pose' ? 'Pose Lite' : 'HandLandmarker';
  setStatusBadge('loading', `Loading ${label}…`);

  try {
    if (!tracker.hasLiveStream()) {
      await tracker.startCamera(el.video, tracker.requestedResolution);
    }
    await tracker.setMode(targetMode);
    setStatusBadge('ready', `${label} Ready (${tracker.activeDelegate})`);
    syncUiVisibility();
    return true;
  } catch (err) {
    // Revert cleanly if previous mode was valid, otherwise stay honest
    tracker.mode = prevMode;
    tracker.metrics.mode = prevMode;
    const msg = tracker.cameraError || tracker.modelError || err.message || 'Camera/model error';
    setStatusBadge(
      prevMode === 'mouse' ? 'ready' : 'error',
      prevMode === 'mouse' ? 'Mouse Test Mode (cam failed)' : `${label} unavailable`
    );
    showBanner(el.readyError, msg);
    showBanner(el.debugError, msg);
    syncUiVisibility();
    return false;
  }
}

const sessionLog = [];
function logSessionEvent(type, data = {}) {
  sessionLog.push({
    tMs: Math.round(performance.now()),
    iso: new Date().toISOString(),
    type,
    ...data,
  });
  if (sessionLog.length > 1500) sessionLog.shift();
}

function handleScheduledBeat(beatInfo) {
  const basePads = calibration.getActivePads({
    intensity: state.intensity,
    seated: effectiveSeated(),
    oneArm: state.oneArm,
    deskMode: state.deskMode,
    aspect: mapper.aspect,
  });
  const profileSnapshot = {
    ...calibration.profile,
    shoulderCenter: calibration.liveCenter,
    shoulderWidth: calibration.liveShoulderWidth,
    faceWidth: calibration.liveFaceWidth,
  };
  const mergedForSample = { ...basePads };
  for (const [k, pos] of Object.entries(director.padOverrides || {})) {
    if (mergedForSample[k]) mergedForSample[k] = { ...mergedForSample[k], ...pos };
  }

  const cue = director.onBeat({
    ...beatInfo,
    positionSampler: (padId) =>
      sampleRandomPadPosition(padId, profileSnapshot, mergedForSample, {
        intensity: state.intensity,
        seated: effectiveSeated(),
        oneArm: state.oneArm,
        deskMode: state.deskMode,
        aspect: mapper.aspect,
      }),
  });
  audio.setRestBar(director.isRestBar);
  if (cue) {
    const ov = director.padOverrides[cue.padId];
    const pad = ov ? { ...basePads[cue.padId], ...ov } : basePads[cue.padId];
    logSessionEvent('cue_spawn', {
      cueId: cue.id,
      padId: cue.padId,
      targetTimeMs: Math.round(cue.targetTimeMs),
      patternMode: state.patternMode,
      x: pad ? Number(pad.x.toFixed(3)) : null,
      y: pad ? Number(pad.y.toFixed(3)) : null,
    });
    if (!state.calmMode && pad) {
      const c = mapper.normToCanvas(pad.x, pad.y);
      particles.clearNearPad(c.x, c.y, mapper.normLenToPx(pad.r));
    }
  }
}

function startBeatScheduler(bpm, resumeBeatIndex = 0) {
  if (musicSync.source !== 'builtin') return;
  audio.startBeats(bpm, handleScheduledBeat, { resumeBeatIndex });
}

function beginRound() {
  sessionLog.length = 0;
  particles.initSprites();
  particles.clearAll();
  hitDetector.reset();
  calibration.resetLiveCenter();
  state.trackingLostSinceMs = null;
  state.autoPausedForTracking = false;
  state.settingsLocked = true;
  if (window.innerWidth < 1180) {
    state.optionsOpen = false;
  }
  state.coachMessage =
    state.patternMode === 'taichi'
      ? 'Flow through each target smoothly with your breath.'
      : 'Snap out on cue (+' + state.reactionOffsetMs + 'ms reaction grace) -> return to guard.';
  state.lastPointerActivityMs = performance.now();

  director.start({
    intensity: state.intensity,
    seated: effectiveSeated(),
    oneArm: state.oneArm,
    patternMode: state.patternMode,
    reactionOffsetMs: state.reactionOffsetMs,
    durationSec: state.roundDurationSec,
  });
  el.roundProgressFill.style.width = '0%';
  logSessionEvent('round_start', {
    playMode: state.playMode,
    patternMode: state.patternMode,
    reactionOffsetMs: state.reactionOffsetMs,
    roundDurationSec: state.roundDurationSec,
    intensity: state.intensity,
    musicSource: musicSync.source,
    driftPads: state.driftPads,
    invisiblePads: state.invisiblePads,
    showBoxingLabels: state.showBoxingLabels,
  });

  state.screen = 'playing';
  const cfg = INTENSITIES[state.intensity] || INTENSITIES.normal;
  startBeatScheduler(audio.bpm || cfg.defaultBpm, 0);
  syncUiVisibility();
}

async function lockSettingsAndStart() {
  clearAllErrors();
  if (state.preferredMusicSource === 'mic' && musicSync.source !== 'mic') {
    await selectMusicSource('mic');
  }
  beginRound();
}

function unlockSettingsForEditing() {
  state.settingsLocked = false;
  state.optionsOpen = true;
  if (state.screen === 'playing' && !director.paused) {
    director.pause(performance.now());
    audio.stopBeats();
  }
  state.coachMessage = 'Settings unlocked (round paused). Adjust and click Lock & Resume Round.';
  syncUiVisibility();
}

function lockAndResumeRound() {
  if (state.screen !== 'playing') {
    lockSettingsAndStart();
    return;
  }
  const now = performance.now();
  state.settingsLocked = true;
  director.intensity = state.intensity;
  director.seated = effectiveSeated();
  director.oneArm = state.oneArm;
  director.patternMode = state.patternMode;
  director.reactionOffsetMs = state.reactionOffsetMs;
  director.resume(now);
  startBeatScheduler(audio.bpm, audio.beatIndex);
  state.coachMessage = 'Settings locked — round resumed!';
  syncUiVisibility();
}

async function startCalibrationWithCamera() {
  clearAllErrors();
  if (tracker.mode === 'mouse' || !tracker.hasLiveStream()) {
    const ok = await switchTrackerMode('pose');
    if (!ok) return;
  }
  audio.stopBeats();
  director.active = false;
  state.optionsOpen = false;
  calibration.start({
    seated: state.deskMode === 'desk',
    oneArm: state.oneArm,
    intensity: state.intensity,
    deskMode: state.deskMode,
    aspect: mapper.aspect,
  });
  state.screen = 'calibrating';
  syncUiVisibility();
}

function enterReadyStage() {
  audio.stopBeats();
  director.active = false;
  hitDetector.reset();
  state.settingsLocked = false;
  state.screen = 'ready';
  syncUiVisibility();
}

function resetSessionInstant() {
  audio.stopBeats();
  director.reset({
    intensity: state.intensity,
    seated: effectiveSeated(),
    oneArm: state.oneArm,
    patternMode: state.patternMode,
    reactionOffsetMs: state.reactionOffsetMs,
    durationSec: state.roundDurationSec,
  });
  hitDetector.reset();
  particles.clearAll();
  calibration.resetLiveCenter();
  state.trackingLostSinceMs = null;
  state.autoPausedForTracking = false;
  state.settingsLocked = false;
  el.roundProgressFill.style.width = '0%';
  el.hudTimer.textContent = formatTime(state.roundDurationSec);
  state.coachMessage = 'Session reset! Warm up or click Lock Settings & Start Round.';
  el.topBar.classList.remove('faded');
  if (state.screen !== 'landing') {
    state.screen = 'ready';
  }
  syncUiVisibility();
}

function finishRound() {
  audio.stopBeats();
  director.active = false;
  el.topBar.classList.remove('faded');
  const sum = director.getSummary();
  const total = sum.hits + sum.misses;
  const accPct = total > 0 ? Math.round((sum.hits / total) * 100) : 100;
  el.endHits.textContent = String(sum.hits);
  el.endStreak.textContent = String(sum.bestStreak);
  el.endPerfects.textContent = String(sum.perfectCount);
  el.endMinutes.textContent = sum.minutesMoved.toFixed(1);
  el.endScore.textContent = sum.score.toLocaleString();
  el.endAccuracy.textContent = `${accPct}%`;
  logSessionEvent('round_end', { ...sum, accuracyPct: accPct });
  state.screen = 'end';
  syncUiVisibility();
}

function goHome() {
  audio.stopBeats();
  musicSync.stop();
  director.active = false;
  tracker.stopCamera();
  particles.clearAll();
  state.optionsOpen = false;
  state.debug.enabled = false;
  el.topBar.classList.remove('faded');
  state.screen = 'landing';
  syncUiVisibility();
}

async function launchWithCamera({ quickStart = false } = {}) {
  clearAllErrors();
  audio.init();
  particles.initSprites();
  const prevGoText = el.btnQuickGo.textContent;
  const prevAllowText = el.btnAllowCamera.textContent;
  try {
    el.btnQuickGo.disabled = true;
    el.btnAllowCamera.disabled = true;
    if (quickStart) el.btnQuickGo.textContent = 'Starting Quick Round…';
    else el.btnAllowCamera.textContent = 'Starting Camera…';

    await tracker.startCamera(el.video, tracker.requestedResolution);
    hitDetector.reset();

    if (quickStart) {
      musicSync.stop();
      audio.setBpm(120);
      audio.setSfxMuted(false);
      state.playMode = 'flow';
      state.patternMode = 'random';
      state.invisiblePads = false;
      state.roundDurationSec = 90;
      state.intensity = 'normal';
      state.optionsOpen = false;
      state.railOpen = false;
      state.debug.enabled = false;
      applySavedSettingsToControls();
      saveSettings();
      setStatusBadge('loading', 'Loading Pose Lite…');
      beginRound();
      state.optionsOpen = false;
      state.railOpen = false;
      syncUiVisibility();
    } else {
      state.screen = 'ready';
      state.settingsLocked = false;
      state.optionsOpen = window.innerWidth >= 1180;
      state.railOpen = window.innerWidth >= 1180;
      state.debug.enabled = false;
      setStatusBadge('loading', 'Loading Pose Lite…');
      syncUiVisibility();
    }

    tracker
      .setMode('pose')
      .then(() => {
        if (state.screen !== 'landing') {
          setStatusBadge('ready', `Pose Lite Ready (${tracker.activeDelegate})`);
        }
      })
      .catch((err) => {
        const msg = tracker.modelError || err.message || 'Vision model failed to load';
        setStatusBadge('error', 'Model failed — check network');
        showBanner(el.readyError, msg);
      });
  } catch (err) {
    showBanner(el.landingError, tracker.cameraError || err.message);
  } finally {
    el.btnQuickGo.disabled = false;
    el.btnAllowCamera.disabled = false;
    el.btnQuickGo.textContent = prevGoText;
    el.btnAllowCamera.textContent = prevAllowText;
  }
}

el.btnQuickGo.addEventListener('click', () => launchWithCamera({ quickStart: true }));
el.btnAllowCamera.addEventListener('click', () => launchWithCamera({ quickStart: false }));
el.btnResetSession.addEventListener('click', resetSessionInstant);

// Ready & Sidebar Lock/Start controls
el.btnQuickStart.addEventListener('click', lockSettingsAndStart);
el.btnLockStart.addEventListener('click', lockSettingsAndStart);
el.btnUnlockSettings.addEventListener('click', unlockSettingsForEditing);
el.btnLockResume.addEventListener('click', lockAndResumeRound);
el.btnRestartRound.addEventListener('click', lockSettingsAndStart);
el.btnStartCalibrate.addEventListener('click', startCalibrationWithCamera);

// Settings drawer & Right Live Rail toggles
el.btnOptionsToggle.addEventListener('click', () => {
  if (state.screen === 'playing' && state.settingsLocked && !state.optionsOpen) {
    unlockSettingsForEditing();
    return;
  }
  state.optionsOpen = !state.optionsOpen;
  state.lastPointerActivityMs = performance.now();
  syncUiVisibility();
});
el.btnOptionsClose.addEventListener('click', () => {
  state.optionsOpen = false;
  syncUiVisibility();
});
el.btnRailToggle.addEventListener('click', () => {
  state.railOpen = !state.railOpen;
  syncUiVisibility();
});
el.btnRailClose.addEventListener('click', () => {
  state.railOpen = false;
  syncUiVisibility();
});
el.btnRailTap.addEventListener('click', () => el.btnTapBeat.click());
el.btnRailExport.addEventListener('click', () => el.btnExportSession.click());
el.btnRailDebug.addEventListener('click', () => {
  state.debug.enabled = !state.debug.enabled;
  syncUiVisibility();
});

function setPlayMode(mode) {
  state.playMode = PLAY_MODES[mode] ? mode : 'sparring';
  el.optModeSparring.classList.toggle('active', state.playMode === 'sparring');
  el.optModeFlow.classList.toggle('active', state.playMode === 'flow');
  el.optDrift.checked = state.driftPads;
  el.optInvisible.checked = state.invisiblePads;
  el.optBoxingLabels.checked = state.showBoxingLabels;
  el.playModeHint.textContent =
    state.playMode === 'sparring'
      ? 'Sparring requires crisp dart punches (blocks sweeps); Flow allows gentle waves.'
      : 'Flow / Gentle: forgiving wave detection for easy elder-care & warm-up movement.';
  hitDetector.reset();
  saveSettings();
}
el.optModeSparring.addEventListener('click', () => setPlayMode('sparring'));
el.optModeFlow.addEventListener('click', () => setPlayMode('flow'));
el.optDrift.addEventListener('change', () => {
  state.driftPads = el.optDrift.checked;
  saveSettings();
});
el.optInvisible.addEventListener('change', () => {
  state.invisiblePads = el.optInvisible.checked;
  saveSettings();
});
el.optBoxingLabels.addEventListener('change', () => {
  state.showBoxingLabels = el.optBoxingLabels.checked;
  saveSettings();
});
el.patternPills.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-pattern]');
  if (!btn || !PATTERN_MODES[btn.dataset.pattern]) return;
  state.patternMode = btn.dataset.pattern;
  for (const b of el.patternPills.querySelectorAll('button[data-pattern]')) {
    b.classList.toggle('active', b === btn);
  }
  saveSettings();
});
el.optReactionOffset.addEventListener('input', () => {
  state.reactionOffsetMs = Number(el.optReactionOffset.value) || 0;
  el.hudReactionOffset.textContent = `${state.reactionOffsetMs} ms`;
  saveSettings();
});

function updateMusicStatusLine() {
  if (musicSync.error) {
    el.musicStatusLine.textContent = musicSync.error;
    el.musicStatusLine.style.color = '#fca5a5';
    return;
  }
  el.musicStatusLine.style.color = 'var(--muted)';
  if (musicSync.source === 'builtin') {
    el.musicStatusLine.textContent =
      'Using built-in beat. Pick My Music (Tab) or Room Mic to box to your own music.';
  } else if (musicSync.silenceWarning) {
    el.musicStatusLine.style.color = '#fde047';
    el.musicStatusLine.textContent =
      'Not hearing anything yet — check music playback or tap "Tap Beat".';
  } else {
    const srcName =
      musicSync.source === 'tab'
        ? 'Tab Audio'
        : musicSync.source === 'mic'
          ? 'Room Mic'
          : musicSync.fileName || 'Audio File';
    el.musicStatusLine.textContent = `${srcName} live • ${musicSync.getBpm()} BPM (SFX auto-muted so your music leads).`;
  }
}

async function selectMusicSource(src, file = null) {
  state.preferredMusicSource = src;
  try {
    if (src === 'builtin') {
      musicSync.stop();
      audio.setSfxMuted(false);
      if (state.screen === 'playing' && !director.paused) {
        startBeatScheduler(audio.bpm, audio.beatIndex);
      }
    } else {
      audio.stopBeats();
      if (src === 'tab') await musicSync.startTabAudio();
      else if (src === 'mic') await musicSync.startMicAudio();
      else if (src === 'file') await musicSync.startFileAudio(file);
      audio.setSfxMuted(true);
    }
  } catch (err) {
    musicSync.error = musicSync.error || err.message || 'Audio source failed.';
  }
  updateMusicStatusLine();
  syncUiVisibility();
  saveSettings();
}

el.optMusicTab.addEventListener('click', () => selectMusicSource('tab'));
el.optMusicMic.addEventListener('click', () => selectMusicSource('mic'));
el.optMusicBuiltin.addEventListener('click', () => selectMusicSource('builtin'));
el.optMusicFile.addEventListener('click', () => {
  el.musicFileInput.value = '';
  el.musicFileInput.click();
});
el.musicFileInput.addEventListener('change', () => {
  const file = el.musicFileInput.files && el.musicFileInput.files[0];
  if (file) selectMusicSource('file', file);
});
el.btnTapBeat.addEventListener('click', () => {
  const bpm = musicSync.tapBeat(performance.now());
  el.hudBpm.textContent = `${bpm} BPM`;
  updateMusicStatusLine();
});

el.durationPills.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-duration]');
  if (!btn) return;
  const sec = Number(btn.dataset.duration);
  if (!ROUND_DURATIONS.includes(sec)) return;
  state.roundDurationSec = sec;
  for (const b of el.durationPills.querySelectorAll('button[data-duration]')) {
    b.classList.toggle('active', b === btn);
  }
  const durStr = formatTime(state.roundDurationSec);
  el.btnLockStart.textContent = `Lock Settings & Start Round (${durStr})`;
  el.btnQuickStart.textContent = `Lock Settings & Start Round (${durStr})`;
  saveSettings();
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
  saveSettings();
});

function setDeskMode(mode) {
  state.deskMode = mode;
  el.optDeskAuto.classList.toggle('active', mode === 'auto');
  el.optDeskDesk.classList.toggle('active', mode === 'desk');
  el.optDeskStand.classList.toggle('active', mode === 'standing');
  saveSettings();
}
el.optDeskAuto.addEventListener('click', () => setDeskMode('auto'));
el.optDeskDesk.addEventListener('click', () => setDeskMode('desk'));
el.optDeskStand.addEventListener('click', () => setDeskMode('standing'));

el.optCalm.addEventListener('change', () => {
  state.calmMode = el.optCalm.checked;
  saveSettings();
});

function setOneArm(arm) {
  state.oneArm = arm;
  el.optArmOff.classList.toggle('active', arm === 'off');
  el.optArmLeft.classList.toggle('active', arm === 'left');
  el.optArmRight.classList.toggle('active', arm === 'right');
  saveSettings();
}
el.optArmOff.addEventListener('click', () => setOneArm('off'));
el.optArmLeft.addEventListener('click', () => setOneArm('left'));
el.optArmRight.addEventListener('click', () => setOneArm('right'));

function setVideoDim(dim) {
  state.videoDim = dim;
  el.optDimBright.classList.toggle('active', dim === 'bright');
  el.optDimBalanced.classList.toggle('active', dim === 'balanced');
  el.optDimDark.classList.toggle('active', dim === 'dark');
  saveSettings();
}
el.optDimBright.addEventListener('click', () => setVideoDim('bright'));
el.optDimBalanced.addEventListener('click', () => setVideoDim('balanced'));
el.optDimDark.addEventListener('click', () => setVideoDim('dark'));

el.btnSidebarCalibrate.addEventListener('click', startCalibrationWithCamera);
el.btnExportSession.addEventListener('click', () => {
  const payload = {
    exportedAt: new Date().toISOString(),
    snapshot: window.__BPMSPARRING__.getSnapshot(),
    events: sessionLog,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `bpmsparring-session-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
el.btnDebugToggle.addEventListener('click', () => {
  state.debug.enabled = !state.debug.enabled;
  syncUiVisibility();
});
el.btnDebugClose.addEventListener('click', () => {
  state.debug.enabled = false;
  syncUiVisibility();
});
el.btnStopCamera.addEventListener('click', goHome);

el.btnBpmDown.addEventListener('click', () => {
  if (musicSync.source === 'builtin') {
    audio.setBpm(audio.bpm - 4);
    el.hudBpm.textContent = `${audio.bpm} BPM`;
    saveSettings();
  } else {
    musicSync.setBpm(musicSync.getBpm() - 4);
    el.hudBpm.textContent = `${musicSync.getBpm()} BPM`;
    updateMusicStatusLine();
  }
});
el.btnBpmUp.addEventListener('click', () => {
  if (musicSync.source === 'builtin') {
    audio.setBpm(audio.bpm + 4);
    el.hudBpm.textContent = `${audio.bpm} BPM`;
    saveSettings();
  } else {
    musicSync.setBpm(musicSync.getBpm() + 4);
    el.hudBpm.textContent = `${musicSync.getBpm()} BPM`;
    updateMusicStatusLine();
  }
});

el.btnBeatMode.addEventListener('click', () => {
  const order = ['groove', 'metronome', 'mute'];
  const next = order[(order.indexOf(audio.beatMode) + 1) % order.length];
  audio.setBeatMode(next);
  const label = next === 'groove' ? 'Groove' : next === 'metronome' ? 'Metronome' : 'Mute';
  el.btnBeatMode.textContent = `Beat: ${label}`;
  saveSettings();
});

el.btnSfxMute.addEventListener('click', () => {
  audio.setSfxMuted(!audio.sfxMuted);
  el.btnSfxMute.textContent = `SFX: ${audio.sfxMuted ? 'Muted' : 'On'}`;
  saveSettings();
});

// Calibration controls
el.btnCalSkip.addEventListener('click', () => {
  calibration.skipOrAcceptCurrentStep(performance.now());
  if (calibration.step === 'DONE') {
    beginRound();
  }
});
el.btnCalCancel.addEventListener('click', enterReadyStage);

// Pause / Resume (preserving cues and beat index!)
el.btnPause.addEventListener('click', () => {
  if (state.screen !== 'playing') return;
  const now = performance.now();
  if (director.paused) {
    director.resume(now);
    startBeatScheduler(audio.bpm, audio.beatIndex);
  } else {
    director.pause(now);
    audio.stopBeats();
  }
  syncUiVisibility();
});

el.btnResume.addEventListener('click', () => {
  if (state.screen !== 'playing') return;
  const now = performance.now();
  state.autoPausedForTracking = false;
  state.trackingLostSinceMs = null;
  director.resume(now);
  startBeatScheduler(audio.bpm, audio.beatIndex);
  syncUiVisibility();
});

el.btnEndEarly.addEventListener('click', finishRound);

// Debug Drawer A/B controls (transactional!)
el.dbgModePose.addEventListener('click', () => switchTrackerMode('pose'));
el.dbgModeHand.addEventListener('click', () => switchTrackerMode('hand'));
el.dbgModeMouse.addEventListener('click', () => switchTrackerMode('mouse'));

el.dbgRes720.addEventListener('click', async () => {
  clearAllErrors();
  try {
    await tracker.setResolution(1280, 720);
  } catch (err) {
    showBanner(el.debugError, tracker.cameraError || err.message);
  }
  syncUiVisibility();
});

el.dbgRes480.addEventListener('click', async () => {
  clearAllErrors();
  try {
    await tracker.setResolution(640, 480);
  } catch (err) {
    showBanner(el.debugError, tracker.cameraError || err.message);
  }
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

// Keyboard shortcuts + pointer activity fade tracking
window.addEventListener('keydown', (e) => {
  if (state.screen === 'landing' || state.screen === 'end') return;
  state.lastPointerActivityMs = performance.now();
  if (e.key === 'd' || e.key === 'D') {
    state.debug.enabled = !state.debug.enabled;
    syncUiVisibility();
  } else if (e.key === 'o' || e.key === 'O') {
    state.optionsOpen = !state.optionsOpen;
    syncUiVisibility();
  } else if (e.key === 'r' || e.key === 'R') {
    resetSessionInstant();
  }
});

window.addEventListener('pointermove', () => {
  state.lastPointerActivityMs = performance.now();
  el.topBar.classList.remove('faded');
});

// Mouse Test Mode pointer tracking (Debug-only mode)
el.canvas.addEventListener('pointermove', (e) => {
  if (tracker.mode !== 'mouse') return;
  const rect = el.canvas.getBoundingClientRect();
  const norm = mapper.canvasToNorm(e.clientX - rect.left, e.clientY - rect.top);
  tracker.setMouseNorm(norm.x, norm.y, e.shiftKey);
});

el.canvas.addEventListener('pointerdown', (e) => {
  if (tracker.mode !== 'mouse') return;
  audio.init();
  const rect = el.canvas.getBoundingClientRect();
  const norm = mapper.canvasToNorm(e.clientX - rect.left, e.clientY - rect.top);
  tracker.setMouseNorm(norm.x, norm.y, e.shiftKey);
});

el.canvas.addEventListener('pointerleave', () => {
  if (tracker.mode === 'mouse') {
    tracker.clearMouse();
  }
});

function handleHits(hits, pads, nowMs, isReadyPreview = false) {
  for (const hit of hits) {
    const pad = pads[hit.padId];
    if (!pad) continue;

    const c = mapper.normToCanvas(pad.x, pad.y);
    const padPxR = mapper.normLenToPx(pad.r);

    audio.playThock(pad.id, hit.grade, hit.isPower);
    renderer.triggerPadImpact(pad.id, pad.color, nowMs);

    if (!isReadyPreview && state.screen === 'playing' && !state.freePunchMode) {
      const outcome = director.applyHit(hit);
      const roundedDelta = Math.round(hit.deltaMs);
      const deltaStr = roundedDelta >= 0 ? `+${roundedDelta}ms` : `${roundedDelta}ms`;
      const formTag = hit.trailClass === 'dart' ? 'Crisp Dart ✓' : hit.trailClass;
      state.coachMessage = `${hit.grade} (${deltaStr}) • ${formTag}`;
      logSessionEvent('hit', {
        padId: hit.padId,
        hand: hit.hand,
        grade: hit.grade,
        deltaMs: roundedDelta,
        trailClass: hit.trailClass,
        straightness: Number((hit.straightness || 1).toFixed(2)),
        speedSw: Number(hit.speedSw.toFixed(2)),
        sweptOnly: hit.sweptOnly,
        points: outcome.points,
      });
      const sub = hit.isPower ? `${deltaStr} • POWER +20` : deltaStr;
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
      const formLabel = hit.trailClass === 'dart' ? 'Dart ✓' : hit.trailClass;
      state.coachMessage = `Warm-up ${pad.simpleLabel || pad.short} • ${formLabel}`;
      const label = state.showBoxingLabels ? pad.short : pad.simpleLabel || pad.short;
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

function updateLiveRailUi(nowMs) {
  const lock = musicSync.getLockStatus();
  const activeBpm = musicSync.source === 'builtin' ? audio.bpm : lock.bpm;
  el.railBpm.textContent = `${activeBpm} BPM`;
  el.railMusicSource.textContent =
    musicSync.source === 'builtin'
      ? 'Built-in Beat'
      : musicSync.source === 'mic'
        ? 'Room Mic (Speakers)'
        : musicSync.source === 'tab'
          ? 'Tab Audio'
          : musicSync.fileName || 'Audio File';
  el.railLockState.textContent =
    musicSync.source === 'builtin' ? 'BUILT-IN' : String(lock.lockState || 'listening').toUpperCase();
  el.railLockState.classList.toggle('locked', lock.lockState === 'locked');

  const beatPeriodMs = 60000 / Math.max(60, activeBpm);
  const pulseRefMs =
    musicSync.source === 'builtin'
      ? audio.isPlaying && (nowMs % beatPeriodMs) < 140
      : lock.lastBeatPulseMs > 0 && nowMs - lock.lastBeatPulseMs < 150;
  el.railBeatLed.classList.toggle('pulse', Boolean(pulseRefMs));

  const total = director.hits + director.misses;
  const accPct = total > 0 ? Math.round((director.hits / total) * 100) : 100;
  el.railScore.textContent = director.score.toLocaleString();
  el.railHits.textContent = String(director.hits);
  el.railStreak.textContent = `${director.streak}x`;
  el.railAccuracy.textContent = `${accPct}%`;
  el.railReaction.textContent = `${state.reactionOffsetMs} ms`;
  el.railDartCount.textContent = String(hitDetector.stats.dartHits || 0);
  el.railSweepCount.textContent = String(hitDetector.stats.rejectedSweeps || 0);

  const rej = hitDetector.stats.lastRejectReason;
  if (rej && rej !== 'NONE' && state.playMode === 'sparring') {
    el.railCoachText.textContent =
      rej === 'SWEEP_TRAIL'
        ? 'Blocked (sweep trail) — punch straight out toward pad!'
        : rej === 'TOO_SLOW'
          ? 'Blocked (too slow) — snap faster!'
          : rej === 'NEEDS_RETRACT'
            ? 'Blocked (needs retract) — pull hand back to guard!'
            : rej === 'LOW_APPROACH'
              ? 'Blocked (low approach) — punch directly at pad!'
              : state.coachMessage;
  } else {
    el.railCoachText.textContent = state.coachMessage;
  }
}

function mainLoop(nowMs) {
  requestAnimationFrame(mainLoop);

  const frame = tracker.step(nowMs);
  const autoDegrade = tracker.metrics.autoDegrade;
  const aspect = mapper.aspect;
  let calUi = null;

  if (state.screen === 'calibrating') {
    if (nowMs - state.lastLightCheckMs > 1200) {
      state.lastLightCheckMs = nowMs;
      state.lastBrightness = tracker.sampleFrameBrightness();
    }
    calUi = calibration.update(frame, state.lastBrightness, nowMs, aspect);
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

  // Continuously adapt Desk vs Standing framing while on Ready stage
  if (state.screen === 'ready' && frame.pose) {
    calibration.updateLiveFraming(frame.pose, true);
  }

  const basePads = calibration.getActivePads({
    intensity: state.intensity,
    seated: state.deskMode === 'desk',
    oneArm: state.oneArm,
    deskMode: state.deskMode,
    aspect,
  });
  const pads = applyPadDrift(
    basePads,
    nowMs,
    state.driftPads && state.screen === 'playing',
    aspect,
    state.patternMode,
    state.screen === 'playing' ? director.padOverrides : null
  );

  // Continuously keep live music PLL warm on Ready stage too
  if (musicSync.source !== 'builtin' && (state.screen === 'ready' || (state.screen === 'playing' && !director.paused))) {
    musicSync.update(nowMs, state.screen === 'playing' && !director.paused ? handleScheduledBeat : null);
    if (Math.floor(nowMs / 400) !== Math.floor((nowMs - 16) / 400)) {
      el.hudBpm.textContent = `${musicSync.getBpm()} BPM`;
      updateMusicStatusLine();
    }
  }

  if (state.screen === 'ready') {
    // Warm-up punch feedback ONLY — player starts explicitly via "Lock Settings & Start Round"
    const hits = hitDetector.detectHits({
      frame,
      pads,
      activeCues: [],
      shoulderCenter: calibration.liveCenter,
      shoulderWidth: calibration.liveShoulderWidth,
      aspect,
      playMode: state.playMode,
      patternMode: state.patternMode,
      reactionOffsetMs: state.reactionOffsetMs,
      freePunchMode: true,
      enforcePlayMode: false,
      nowMs,
    });
    if (hits.length > 0) {
      handleHits(hits, pads, nowMs, true);
    }
  } else if (state.screen === 'playing') {
    // Fade top HUD bar quietly during uninterrupted play
    const shouldFade =
      !director.paused &&
      !state.optionsOpen &&
      !state.debug.enabled &&
      nowMs - state.lastPointerActivityMs > 2500;
    el.topBar.classList.toggle('faded', shouldFade);

    // Tracking-lost auto-pause ONLY after stream + model + at least 1 completed inference
    if (
      tracker.mode !== 'mouse' &&
      tracker.hasLiveStream() &&
      state.modelStatus === 'ready' &&
      tracker.hasCompletedInference
    ) {
      if (!frame.hasTracking) {
        if (state.trackingLostSinceMs === null) {
          state.trackingLostSinceMs = nowMs;
        } else if (!director.paused && nowMs - state.trackingLostSinceMs > 1400) {
          state.autoPausedForTracking = true;
          director.pause(nowMs);
          audio.stopBeats();
          el.pauseTitle.textContent = 'Step Back Into Frame';
          el.pauseMsg.textContent =
            'We lost sight of you for a moment. Move into view to continue.';
          syncUiVisibility();
        }
      } else {
        state.trackingLostSinceMs = null;
        if (state.autoPausedForTracking && director.paused) {
          state.autoPausedForTracking = false;
          director.resume(nowMs);
          startBeatScheduler(audio.bpm, audio.beatIndex);
          syncUiVisibility();
        }
      }
    }

    if (frame.pose && director.activeCues.length === 0) {
      calibration.updateLiveFraming(frame.pose, true);
    }

    const { expiredCues, justFinished } = director.tick(nowMs);
    for (const mc of expiredCues) {
      logSessionEvent('miss', { cueId: mc.id, padId: mc.padId });
    }
    el.hudTimer.textContent = formatTime(director.durationSec - director.elapsedSec);
    const pct =
      director.durationSec > 0
        ? Math.min(100, Math.max(0, (director.elapsedSec / director.durationSec) * 100))
        : 0;
    el.roundProgressFill.style.width = `${pct.toFixed(1)}%`;

    if (!director.paused) {
      const hits = hitDetector.detectHits({
        frame,
        pads,
        activeCues: director.activeCues,
        shoulderCenter: calibration.liveCenter,
        shoulderWidth: calibration.liveShoulderWidth,
        aspect,
        playMode: state.playMode,
        patternMode: state.patternMode,
        reactionOffsetMs: state.reactionOffsetMs,
        freePunchMode: state.freePunchMode,
        enforcePlayMode: state.freePunchMode,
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
  } else {
    el.topBar.classList.remove('faded');
  }

  if (state.screen === 'ready' || state.screen === 'playing' || state.screen === 'calibrating') {
    updateLiveRailUi(nowMs);
  }

  const leftInset = state.optionsOpen ? 282 : 0;
  const rightInset = state.debug.enabled
    ? window.innerWidth - 356
    : state.railOpen
      ? window.innerWidth - 274
      : 0;

  const modeCfg = PLAY_MODES[state.playMode] || PLAY_MODES.sparring;
  const musicLabel =
    musicSync.source === 'builtin'
      ? `Built-in (${audio.bpm})`
      : `${musicSync.source.toUpperCase()} (${musicSync.getBpm()})`;

  renderer.render({
    video: el.video,
    hasLiveVideo: tracker.mode !== 'mouse' && tracker.hasLiveStream(),
    frame,
    pads,
    activeCues: state.screen === 'playing' ? director.activeCues : [],
    directorState: state.screen === 'playing' ? director : null,
    calibrationUi: calUi,
    readyPrompt:
      state.screen === 'ready'
        ? 'WARM UP & CLICK LOCK SETTINGS TO START!'
        : '',
    trainingHint:
      state.screen === 'ready'
        ? state.patternMode === 'taichi'
          ? 'Tai Chi Flow: glide smoothly through each L / R target.'
          : state.playMode === 'sparring'
            ? `Sparring (+${state.reactionOffsetMs}ms grace): snap out dart punches & return to guard!`
            : 'Flow / Gentle: wave smoothly through any L / R pad!'
        : '',
    shoulderCenter: calibration.liveCenter,
    shoulderWidth: calibration.liveShoulderWidth,
    calmMode: state.calmMode,
    autoDegrade,
    videoScrimAlpha: SCRIM_ALPHA[state.videoDim] ?? SCRIM_ALPHA.balanced,
    padIdleAlpha: modeCfg.padIdleAlpha,
    invisiblePads: state.invisiblePads && state.screen === 'playing',
    showBoxingLabels: state.showBoxingLabels,
    reactionOffsetMs: state.reactionOffsetMs,
    debug: state.debug.enabled
      ? {
          enabled: true,
          showGrid: state.debug.showGrid,
          showTrails: state.debug.showTrails,
          metrics: tracker.metrics,
          playModeLabel: modeCfg.label,
          musicLabel,
          leftInset,
          rightInset,
        }
      : null,
    hitStats: hitDetector.stats,
    nowMs,
  });
}

// Read-only runtime inspection hook for Jelly / DevTools eyes (zero network, zero secrets)
window.__BPMSPARRING__ = Object.freeze({
  getSnapshot() {
    const pads = calibration.getActivePads({
      intensity: state.intensity,
      seated: state.deskMode === 'desk',
      oneArm: state.oneArm,
      deskMode: state.deskMode,
      aspect: mapper.aspect,
    });
    const total = director.hits + director.misses;
    const accuracyPct = total > 0 ? Math.round((director.hits / total) * 100) : 100;
    return {
      buildStamp: BUILD_STAMP,
      screen: state.screen,
      playMode: state.playMode,
      patternMode: state.patternMode,
      reactionOffsetMs: state.reactionOffsetMs,
      showBoxingLabels: state.showBoxingLabels,
      settingsLocked: state.settingsLocked,
      roundDurationSec: state.roundDurationSec,
      driftPads: state.driftPads,
      invisiblePads: state.invisiblePads,
      lastRejectReason: hitDetector.stats.lastRejectReason,
      nearestPadDist: hitDetector.stats.nearestPadDist,
      accuracyPct,
      musicSource: musicSync.source,
      musicLock: musicSync.getLockStatus(),
      detectedBpm: musicSync.source === 'builtin' ? audio.bpm : musicSync.getBpm(),
      musicSilenceWarning: musicSync.silenceWarning,
      trackerMode: tracker.mode,
      delegate: tracker.activeDelegate,
      hasLiveStream: tracker.hasLiveStream(),
      hasCompletedInference: tracker.hasCompletedInference,
      modelStatus: state.modelStatus,
      layoutMode: effectiveSeated() ? 'desk' : 'standing',
      aspect: mapper.aspect,
      metrics: { ...tracker.metrics },
      hitStats: { ...hitDetector.stats },
      trailStats: {
        dartHits: hitDetector.stats.dartHits,
        sweepHits: hitDetector.stats.sweepHits,
        rejectedSweeps: hitDetector.stats.rejectedSweeps,
        lastTrailClass: hitDetector.stats.lastTrailClass,
      },
      score: director.score,
      hits: director.hits,
      streak: director.streak,
      activeCues: director.activeCues.length,
      leftFist: tracker.latestFrame.leftWrist ? { ...tracker.latestFrame.leftWrist } : null,
      rightFist: tracker.latestFrame.rightWrist ? { ...tracker.latestFrame.rightWrist } : null,
      pads,
    };
  },
});

function startLocalConduitBridge() {
  const host = typeof location !== 'undefined' ? location.hostname : '';
  if (host !== '127.0.0.1' && host !== 'localhost') return;

  let inFlight = false;
  setInterval(() => {
    if (inFlight || typeof fetch !== 'function') return;
    inFlight = true;
    fetch('./conduit/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(window.__BPMSPARRING__.getSnapshot()),
    })
      .catch(() => {})
      .finally(() => {
        inFlight = false;
      });
  }, 250);
}

loadSavedSettings();
applySavedSettingsToControls();
syncUiVisibility();
startLocalConduitBridge();
requestAnimationFrame(mainLoop);
