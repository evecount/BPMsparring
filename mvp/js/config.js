export const BUILD_STAMP = 'MVP v0.5.1 • 2026-12-12';

export const MEDIAPIPE_VERSION = '0.10.14';
export const MEDIAPIPE_BUNDLE_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
export const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
export const POSE_LITE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task';
export const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export const ROUND_DURATION_SEC = 180;
export const ROUND_DURATIONS = [90, 180, 300, 600];

export const TIMING = {
  REACTION_OFFSET_MS: 300,
  LATENCY_OFFSET_MS: 300,
  PERFECT_MS: 100,
  GOOD_MS: 240,
  EARLY_OPEN_MS: 400,
  LATE_GRACE_MS: 480,
};

export const SCORING = {
  PERFECT: 100,
  GOOD: 60,
  HIT: 30,
  LATE: 30,
  EARLY: 30,
  POWER_BONUS: 20,
  OFF_HAND_MULT: 1.0,
  MAX_STREAK_MULT: 3,
  STREAK_STEP: 10,
};

export const PATTERN_MODES = {
  random: {
    id: 'random',
    label: 'Random Anywhere',
    description: 'Targets spawn anywhere inside your reach envelope.',
  },
  zigzag: {
    id: 'zigzag',
    label: 'Cross Zigzag',
    description: 'Diagonal crossover patterns across high & low.',
  },
  boxing: {
    id: 'boxing',
    label: 'Boxing Combos',
    description: 'Structured jab/cross/hook/upper combinations.',
  },
  taichi: {
    id: 'taichi',
    label: 'Tai Chi Flow',
    description: 'Slow flowing circular & figure-8 drift sequences.',
  },
};

export const PLAY_MODES = {
  sparring: {
    id: 'sparring',
    label: 'Sparring',
    minSpeedSw: 0.55,
    minApproachSw: 0.25,
    requireGuardRetract: true,
    handCooldownMs: 200,
    padIdleAlpha: 0.22,
  },
  flow: {
    id: 'flow',
    label: 'Flow / Gentle',
    minSpeedSw: 0.12,
    minApproachSw: -999,
    requireGuardRetract: false,
    handCooldownMs: 60,
    padIdleAlpha: 0.42,
  },
};

export const INTENSITIES = {
  chill: {
    label: 'Chill',
    defaultBpm: 108,
    cueEveryBeats: 4,
    envelopeScale: 0.72,
    padRadiusScale: 1.18,
    allowFastCombos: false,
  },
  normal: {
    label: 'Normal',
    defaultBpm: 120,
    cueEveryBeats: 2,
    envelopeScale: 0.80,
    padRadiusScale: 1.0,
    allowFastCombos: false,
  },
  sweaty: {
    label: 'Sweaty',
    defaultBpm: 134,
    cueEveryBeats: 2,
    envelopeScale: 0.85,
    padRadiusScale: 0.94,
    allowFastCombos: true,
  },
};

export const PADS = {
  1: {
    id: 1,
    name: 'Jab',
    short: 'JAB',
    simpleLabel: 'L',
    hand: 'left',
    side: 'left',
    row: 'high',
    color: '#00E5FF',
    emojis: ['🥊', '💥', '⚡', '💨'],
    thockHz: 155,
  },
  2: {
    id: 2,
    name: 'Cross',
    short: 'CROSS',
    simpleLabel: 'R',
    hand: 'right',
    side: 'right',
    row: 'high',
    color: '#FF5722',
    emojis: ['🥊', '💥', '🔥', '⚡'],
    thockHz: 140,
  },
  3: {
    id: 3,
    name: 'Left Hook',
    short: 'L HOOK',
    simpleLabel: 'L',
    hand: 'left',
    side: 'left',
    row: 'mid',
    color: '#00E5FF',
    emojis: ['💥', '⭐', '💨', '🥊'],
    thockHz: 125,
  },
  4: {
    id: 4,
    name: 'Right Hook',
    short: 'R HOOK',
    simpleLabel: 'R',
    hand: 'right',
    side: 'right',
    row: 'mid',
    color: '#FF5722',
    emojis: ['💥', '🔥', '⭐', '🥊'],
    thockHz: 118,
  },
  5: {
    id: 5,
    name: 'Left Upper',
    short: 'L UPPER',
    simpleLabel: 'L',
    hand: 'left',
    side: 'left',
    row: 'low',
    color: '#00E5FF',
    emojis: ['⭐', '🔥', '💥', '💨'],
    thockHz: 170,
  },
  6: {
    id: 6,
    name: 'Right Upper',
    short: 'R UPPER',
    simpleLabel: 'R',
    hand: 'right',
    side: 'right',
    row: 'low',
    color: '#FF5722',
    emojis: ['🔥', '⭐', '💥', '⚡'],
    thockHz: 162,
  },
};

export const PAD_IDS = [1, 2, 3, 4, 5, 6];
export const MILESTONE_EMOJIS = ['🥊', '💥', '⭐', '🔥', '💨', '⚡', '🎉'];
