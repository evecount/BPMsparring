import {
  HAND_MODEL_URL,
  MEDIAPIPE_BUNDLE_URL,
  MEDIAPIPE_WASM_URL,
  POSE_LITE_MODEL_URL,
} from './config.js';
import { WristFilter } from './one-euro.js';

export class VisionTracker {
  constructor() {
    this.mode = 'pose'; // 'pose' | 'hand' | 'mouse'
    this.requestedResolution = { width: 640, height: 480 };
    this.activeDelegate = 'GPU';
    this.visionFileset = null;
    this.poseLandmarker = null;
    this.handLandmarker = null;
    this.loadingPromise = null;
    this.modelError = null;
    this.cameraError = null;

    this.video = null;
    this.stream = null;
    this.running = false;
    this.inFlight = false;
    this.hasCompletedInference = false;
    this.lastTimestampMs = 0;
    this.lastVideoTime = -1;
    this.rvfcId = null;

    this.leftFilter = new WristFilter();
    this.rightFilter = new WristFilter();
    this.lastSeen = { left: null, right: null };
    this.mouseActiveHand = 'auto'; // 'auto' | 'left' | 'right'
    this.mouseState = {
      active: false,
      x: 0.5,
      y: 0.5,
      shiftHeld: false,
      lastMoveMs: 0,
    };

    // Rolling performance metrics
    this.inferenceSamples = [];
    this.frameTimestamps = [];
    this.metrics = {
      fps: 0,
      inferenceMsAvg: 0,
      inferenceMsPeak: 0,
      autoDegrade: false,
      videoWidth: 640,
      videoHeight: 480,
      cameraLabel: '',
      delegate: 'GPU',
      mode: 'pose',
    };

    // Latest tracking output
    this.latestFrame = this._emptyFrame(performance.now());
    this.sampleCanvas = null;
    this.sampleCtx = null;
  }

  _emptyFrame(nowMs) {
    return {
      timestampMs: nowMs,
      mode: this.mode,
      hasTracking: false,
      leftWrist: null,
      rightWrist: null,
      lastSeen: { left: null, right: null },
      pose: null,
      rawHands: [],
      trails: {
        left: [],
        right: [],
      },
    };
  }

  hasLiveStream() {
    return Boolean(this.stream && this.video && this.video.srcObject && this.video.readyState >= 2);
  }

  _pushTrail(side, pt) {
    if (!pt) return;
    const arr = this.latestFrame.trails[side];
    arr.push({ x: pt.x, y: pt.y, t: pt.timestampMs });
    if (arr.length > 15) arr.shift();
  }

  async ensureModel(mode) {
    if (mode === 'mouse') return true;
    this.modelError = null;

    if (mode === 'pose' && this.poseLandmarker) return true;
    if (mode === 'hand' && this.handLandmarker) return true;

    if (this.loadingPromise) {
      await this.loadingPromise;
      if ((mode === 'pose' && this.poseLandmarker) || (mode === 'hand' && this.handLandmarker)) {
        return true;
      }
    }

    this.loadingPromise = (async () => {
      try {
        const vision = await import(MEDIAPIPE_BUNDLE_URL);
        if (!this.visionFileset) {
          this.visionFileset = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
        }

        if (mode === 'pose' && !this.poseLandmarker) {
          this.poseLandmarker = await this._createWithFallback(
            (delegate) =>
              vision.PoseLandmarker.createFromOptions(this.visionFileset, {
                baseOptions: {
                  modelAssetPath: POSE_LITE_MODEL_URL,
                  delegate,
                },
                runningMode: 'VIDEO',
                numPoses: 1,
                minPoseDetectionConfidence: 0.5,
                minPosePresenceConfidence: 0.5,
                minTrackingConfidence: 0.5,
              })
          );
        } else if (mode === 'hand' && !this.handLandmarker) {
          this.handLandmarker = await this._createWithFallback(
            (delegate) =>
              vision.HandLandmarker.createFromOptions(this.visionFileset, {
                baseOptions: {
                  modelAssetPath: HAND_MODEL_URL,
                  delegate,
                },
                runningMode: 'VIDEO',
                numHands: 2,
                minHandDetectionConfidence: 0.45,
                minHandPresenceConfidence: 0.45,
                minTrackingConfidence: 0.45,
              })
          );
        }
      } catch (err) {
        this.modelError =
          'Could not load the on-device vision model. Check your internet connection or try Mouse Test Mode.';
        console.error('Vision model load failed:', err);
        throw err;
      } finally {
        this.loadingPromise = null;
      }
    })();

    await this.loadingPromise;
    return true;
  }

  async _createWithFallback(factory) {
    try {
      const instance = await factory('GPU');
      this.activeDelegate = 'GPU';
      this.metrics.delegate = 'GPU';
      return instance;
    } catch (gpuErr) {
      console.warn('GPU delegate unavailable, falling back to CPU:', gpuErr);
      const instance = await factory('CPU');
      this.activeDelegate = 'CPU';
      this.metrics.delegate = 'CPU';
      return instance;
    }
  }

  async startCamera(videoEl, resolution = this.requestedResolution) {
    this.cameraError = null;
    this.video = videoEl;
    this.requestedResolution = resolution;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.cameraError = 'Webcam API is not available in this browser or context. Try Chrome on localhost/HTTPS or Mouse Test Mode.';
      throw new Error(this.cameraError);
    }

    this.stopCameraOnly();

    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: resolution.width },
            height: { ideal: resolution.height },
            frameRate: { ideal: 30 },
            facingMode: { ideal: 'user' },
          },
          audio: false,
        });
      } catch (constraintErr) {
        const name = constraintErr && constraintErr.name;
        if (
          name === 'OverconstrainedError' ||
          name === 'ConstraintNotSatisfiedError' ||
          name === 'NotFoundError'
        ) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        } else {
          throw constraintErr;
        }
      }

      this.stream = stream;
      const track = stream.getVideoTracks()[0];
      this.metrics.cameraLabel = (track && track.label) || 'default';

      videoEl.srcObject = stream;
      videoEl.playsInline = true;
      videoEl.muted = true;
      if (videoEl.readyState < 1) {
        await new Promise((resolve) => {
          const onMeta = () => {
            videoEl.removeEventListener('loadedmetadata', onMeta);
            resolve();
          };
          videoEl.addEventListener('loadedmetadata', onMeta);
          setTimeout(() => {
            videoEl.removeEventListener('loadedmetadata', onMeta);
            resolve();
          }, 1500);
        });
      }
      await videoEl.play();

      this.metrics.videoWidth = videoEl.videoWidth || resolution.width;
      this.metrics.videoHeight = videoEl.videoHeight || resolution.height;
      this.running = true;
      this._scheduleNextVideoFrame();
    } catch (err) {
      const detail = `[${(err && err.name) || 'Error'}: ${(err && err.message) || String(err)}]`;
      if (err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
        this.cameraError = `Camera permission was denied. Allow webcam access in the address bar or use Mouse Test Mode. ${detail}`;
      } else if (err && (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError')) {
        this.cameraError = `No webcam was found on this device. Connect a camera or use Mouse Test Mode. ${detail}`;
      } else {
        this.cameraError = `Could not start webcam. Another app may be using it, or you can try Mouse Test Mode. ${detail}`;
      }
      throw err;
    }
  }

  async setResolution(width, height) {
    this.requestedResolution = { width, height };
    if (this.video && this.stream) {
      await this.startCamera(this.video, this.requestedResolution);
    }
  }

  async setMode(mode) {
    if (mode !== 'mouse') {
      await this.ensureModel(mode);
    }
    this.mode = mode;
    this.metrics.mode = mode;
    this.hasCompletedInference = false;
    this.leftFilter.reset();
    this.rightFilter.reset();
    this.lastSeen = { left: null, right: null };
    this.latestFrame.trails.left = [];
    this.latestFrame.trails.right = [];
  }

  setMouseNorm(nx, ny, shiftHeld = false) {
    const now = performance.now();
    this.mouseState.active = true;
    this.mouseState.x = Math.min(1, Math.max(0, nx));
    this.mouseState.y = Math.min(1, Math.max(0, ny));
    this.mouseState.shiftHeld = shiftHeld;
    this.mouseState.lastMoveMs = now;
  }

  clearMouse() {
    this.mouseState.active = false;
  }

  _scheduleNextVideoFrame() {
    if (!this.running || !this.video) return;
    if (typeof this.video.requestVideoFrameCallback === 'function') {
      this.rvfcId = this.video.requestVideoFrameCallback(() => {
        this._processVideoFrame();
        this._scheduleNextVideoFrame();
      });
    }
  }

  /**
   * Called once per animation frame; in browsers without requestVideoFrameCallback,
   * falls back to polling video.currentTime so inference still runs at camera fps.
   */
  step(nowMs = performance.now()) {
    if (this.mode === 'mouse') {
      this._updateMouseFrame(nowMs);
      return this.latestFrame;
    }

    if (
      this.running &&
      this.video &&
      typeof this.video.requestVideoFrameCallback !== 'function' &&
      this.video.readyState >= 2 &&
      this.video.currentTime !== this.lastVideoTime
    ) {
      this.lastVideoTime = this.video.currentTime;
      this._processVideoFrame();
    }

    return this.latestFrame;
  }

  _updateMouseFrame(nowMs) {
    this.frameTimestamps.push(nowMs);
    while (this.frameTimestamps.length > 2 && nowMs - this.frameTimestamps[0] > 1000) {
      this.frameTimestamps.shift();
    }
    if (this.frameTimestamps.length >= 2) {
      const span =
        (this.frameTimestamps[this.frameTimestamps.length - 1] - this.frameTimestamps[0]) / 1000;
      if (span > 0) this.metrics.fps = Math.round((this.frameTimestamps.length - 1) / span);
    }

    if (!this.mouseState.active) {
      this.latestFrame = {
        ...this.latestFrame,
        timestampMs: nowMs,
        mode: 'mouse',
        hasTracking: false,
        leftWrist: null,
        rightWrist: null,
        pose: null,
        rawHands: [],
      };
      return;
    }

    const useRight =
      this.mouseActiveHand === 'right' ||
      (this.mouseActiveHand === 'auto' &&
        (this.mouseState.shiftHeld ? this.mouseState.x < 0.5 : this.mouseState.x >= 0.5));

    const prevTrails = this.latestFrame.trails;
    let leftWrist = null;
    let rightWrist = null;

    if (useRight) {
      rightWrist = this.rightFilter.update(this.mouseState.x, this.mouseState.y, nowMs);
      this.leftFilter.reset();
      prevTrails.left = [];
    } else {
      leftWrist = this.leftFilter.update(this.mouseState.x, this.mouseState.y, nowMs);
      this.rightFilter.reset();
      prevTrails.right = [];
    }

    this.latestFrame = {
      timestampMs: nowMs,
      mode: 'mouse',
      hasTracking: true,
      leftWrist,
      rightWrist,
      pose: null,
      rawHands: [],
      trails: prevTrails,
    };
    if (leftWrist) this._pushTrail('left', leftWrist);
    if (rightWrist) this._pushTrail('right', rightWrist);
  }

  _processVideoFrame() {
    if (!this.running || !this.video || this.video.readyState < 2 || this.inFlight) {
      return;
    }
    if (this.mode === 'mouse') return;

    const modelReady =
      (this.mode === 'pose' && this.poseLandmarker) ||
      (this.mode === 'hand' && this.handLandmarker);
    if (!modelReady) return;

    this.inFlight = true;
    const t0 = performance.now();
    const ts = Math.max(t0, this.lastTimestampMs + 1);
    this.lastTimestampMs = ts;

    try {
      this.metrics.videoWidth = this.video.videoWidth || this.metrics.videoWidth;
      this.metrics.videoHeight = this.video.videoHeight || this.metrics.videoHeight;

      if (this.mode === 'pose') {
        const res = this.poseLandmarker.detectForVideo(this.video, ts);
        this._consumePoseResult(res, ts);
        this.hasCompletedInference = true;
      } else if (this.mode === 'hand') {
        const res = this.handLandmarker.detectForVideo(this.video, ts);
        this._consumeHandResult(res, ts);
        this.hasCompletedInference = true;
      }

      const infMs = performance.now() - t0;
      this._recordMetrics(infMs, t0);
    } catch (err) {
      console.error('Inference error:', err);
    } finally {
      this.inFlight = false;
    }
  }

  _consumePoseResult(res, ts) {
    const prevTrails = this.latestFrame.trails;
    const lms = res && res.landmarks && res.landmarks[0];
    if (!lms || lms.length < 25) {
      this.leftFilter.reset();
      this.rightFilter.reset();
      this.latestFrame = {
        timestampMs: ts,
        mode: 'pose',
        hasTracking: false,
        leftWrist: null,
        rightWrist: null,
        pose: null,
        rawHands: [],
        trails: { left: [], right: [] },
      };
      return;
    }

    // Mirror X coordinate so player's physical left appears on LEFT of screen (nx < 0.5).
    const mirror = (idx) => {
      const p = lms[idx];
      return {
        x: 1 - p.x,
        y: p.y,
        z: p.z,
        visibility: p.visibility ?? 1,
      };
    };

    const nose = mirror(0);
    const leftEar = lms[7] ? mirror(7) : null;
    const rightEar = lms[8] ? mirror(8) : null;
    const leftShoulder = mirror(11);
    const rightShoulder = mirror(12);
    const leftElbow = mirror(13);
    const rightElbow = mirror(14);
    const leftWristRaw = mirror(15);
    const rightWristRaw = mirror(16);
    const leftPinky = lms[17] ? mirror(17) : null;
    const rightPinky = lms[18] ? mirror(18) : null;
    const leftIndex = lms[19] ? mirror(19) : null;
    const rightIndex = lms[20] ? mirror(20) : null;
    const leftThumb = lms[21] ? mirror(21) : null;
    const rightThumb = lms[22] ? mirror(22) : null;
    const leftHip = mirror(23);
    const rightHip = mirror(24);

    // Anchor strike marker directly onto the punching knuckles (index + middle MCP),
    // never pulled back toward the wrist.
    const computeKnucklePoint = (wrist, elbow, index, pinky, thumb) => {
      let fx = wrist.x;
      let fy = wrist.y;
      if (index && pinky && index.visibility >= 0.30 && pinky.visibility >= 0.30) {
        fx = 0.70 * index.x + 0.30 * pinky.x;
        fy = 0.70 * index.y + 0.30 * pinky.y;
      } else if (index && index.visibility >= 0.30) {
        fx = index.x;
        fy = index.y;
      } else if (thumb && thumb.visibility >= 0.30) {
        fx = wrist.x + 1.25 * (thumb.x - wrist.x);
        fy = wrist.y + 1.25 * (thumb.y - wrist.y);
      } else if (elbow && elbow.visibility >= 0.30) {
        fx = wrist.x + 0.40 * (wrist.x - elbow.x);
        fy = wrist.y + 0.40 * (wrist.y - elbow.y);
      }
      return {
        x: Math.min(1, Math.max(0, fx)),
        y: Math.min(1, Math.max(0, fy)),
      };
    };

    let leftWrist = null;
    let rightWrist = null;
    if (leftWristRaw.visibility >= 0.3) {
      const fistL = computeKnucklePoint(leftWristRaw, leftElbow, leftIndex, leftPinky, leftThumb);
      leftWrist = this.leftFilter.update(fistL.x, fistL.y, ts);
      this.lastSeen.left = { x: leftWrist.predX, y: leftWrist.predY, ms: ts };
    } else {
      this.leftFilter.reset();
      prevTrails.left = [];
    }

    if (rightWristRaw.visibility >= 0.3) {
      const fistR = computeKnucklePoint(rightWristRaw, rightElbow, rightIndex, rightPinky, rightThumb);
      rightWrist = this.rightFilter.update(fistR.x, fistR.y, ts);
      this.lastSeen.right = { x: rightWrist.predX, y: rightWrist.predY, ms: ts };
    } else {
      this.rightFilter.reset();
      prevTrails.right = [];
    }

    const shoulderCenter = {
      x: (leftShoulder.x + rightShoulder.x) * 0.5,
      y: (leftShoulder.y + rightShoulder.y) * 0.5,
    };
    const shoulderWidth = Math.hypot(
      rightShoulder.x - leftShoulder.x,
      rightShoulder.y - leftShoulder.y
    );
    const faceWidth =
      leftEar && rightEar && leftEar.visibility >= 0.3 && rightEar.visibility >= 0.3
        ? Math.hypot(rightEar.x - leftEar.x, rightEar.y - leftEar.y)
        : shoulderWidth * 0.45;

    const hasShoulders =
      leftShoulder.visibility >= 0.45 &&
      rightShoulder.visibility >= 0.45 &&
      shoulderWidth > 0.04;

    this.latestFrame = {
      timestampMs: ts,
      mode: 'pose',
      hasTracking: hasShoulders || Boolean(leftWrist || rightWrist),
      leftWrist,
      rightWrist,
      lastSeen: {
        left: this.lastSeen.left ? { ...this.lastSeen.left } : null,
        right: this.lastSeen.right ? { ...this.lastSeen.right } : null,
      },
      pose: {
        nose,
        leftShoulder,
        rightShoulder,
        leftElbow,
        rightElbow,
        leftWristRaw,
        rightWristRaw,
        leftIndex,
        rightIndex,
        leftPinky,
        rightPinky,
        leftHip,
        rightHip,
        shoulderCenter,
        shoulderWidth,
        faceWidth,
        hasShoulders,
      },
      rawHands: [],
      trails: prevTrails,
    };

    if (leftWrist) this._pushTrail('left', leftWrist);
    if (rightWrist) this._pushTrail('right', rightWrist);
  }

  _consumeHandResult(res, ts) {
    const prevTrails = this.latestFrame.trails;
    const landmarksList = (res && res.landmarks) || [];
    const handednessList = (res && res.handedness) || [];

    if (!landmarksList.length) {
      this.leftFilter.reset();
      this.rightFilter.reset();
      this.latestFrame = {
        timestampMs: ts,
        mode: 'hand',
        hasTracking: false,
        leftWrist: null,
        rightWrist: null,
        lastSeen: {
          left: this.lastSeen.left ? { ...this.lastSeen.left } : null,
          right: this.lastSeen.right ? { ...this.lastSeen.right } : null,
        },
        pose: null,
        rawHands: [],
        trails: { left: [], right: [] },
      };
      return;
    }

    // Power punching knuckles: midpoint of Index MCP (5) and Middle MCP (9).
    const rawHands = landmarksList.map((handLms, idx) => {
      const indexMcp = handLms[5] || handLms[9];
      const middleMcp = handLms[9] || indexMcp;
      const kx = (indexMcp.x + middleMcp.x) * 0.5;
      const ky = (indexMcp.y + middleMcp.y) * 0.5;
      const hInfo = handednessList[idx] && handednessList[idx][0];
      return {
        x: 1 - kx,
        y: ky,
        rawLabel: hInfo ? hInfo.categoryName : 'Unknown',
        score: hInfo ? hInfo.score : 0,
        landmarks: handLms.map((p) => ({ x: 1 - p.x, y: p.y })),
      };
    });

    // Map cleanly to left/right slots: when 2 hands exist, leftmost X is left hand;
    // when 1 hand exists, use mirrored screen half (front-camera MediaPipe handedness often flips).
    let leftRaw = null;
    let rightRaw = null;
    if (rawHands.length >= 2) {
      const sorted = [...rawHands].sort((a, b) => a.x - b.x);
      leftRaw = sorted[0];
      rightRaw = sorted[sorted.length - 1];
    } else if (rawHands.length === 1) {
      if (rawHands[0].x < 0.5) leftRaw = rawHands[0];
      else rightRaw = rawHands[0];
    }

    let leftWrist = null;
    if (leftRaw) {
      leftWrist = this.leftFilter.update(leftRaw.x, leftRaw.y, ts);
      this.lastSeen.left = { x: leftWrist.predX, y: leftWrist.predY, ms: ts };
    } else {
      this.leftFilter.reset();
      prevTrails.left = [];
    }

    let rightWrist = null;
    if (rightRaw) {
      rightWrist = this.rightFilter.update(rightRaw.x, rightRaw.y, ts);
      this.lastSeen.right = { x: rightWrist.predX, y: rightWrist.predY, ms: ts };
    } else {
      this.rightFilter.reset();
      prevTrails.right = [];
    }

    this.latestFrame = {
      timestampMs: ts,
      mode: 'hand',
      hasTracking: Boolean(leftWrist || rightWrist),
      leftWrist,
      rightWrist,
      lastSeen: {
        left: this.lastSeen.left ? { ...this.lastSeen.left } : null,
        right: this.lastSeen.right ? { ...this.lastSeen.right } : null,
      },
      pose: null,
      rawHands,
      trails: prevTrails,
    };

    if (leftWrist) this._pushTrail('left', leftWrist);
    if (rightWrist) this._pushTrail('right', rightWrist);
  }

  _recordMetrics(infMs, nowMs) {
    this.inferenceSamples.push(infMs);
    if (this.inferenceSamples.length > 30) this.inferenceSamples.shift();

    this.frameTimestamps.push(nowMs);
    while (this.frameTimestamps.length > 2 && nowMs - this.frameTimestamps[0] > 1000) {
      this.frameTimestamps.shift();
    }

    const sum = this.inferenceSamples.reduce((a, b) => a + b, 0);
    const avg = sum / this.inferenceSamples.length;
    const peak = Math.max(...this.inferenceSamples);
    let fps = 0;
    if (this.frameTimestamps.length >= 2) {
      const span =
        (this.frameTimestamps[this.frameTimestamps.length - 1] - this.frameTimestamps[0]) / 1000;
      if (span > 0) fps = (this.frameTimestamps.length - 1) / span;
    }

    this.metrics.fps = Math.round(fps);
    this.metrics.inferenceMsAvg = Number(avg.toFixed(1));
    this.metrics.inferenceMsPeak = Number(peak.toFixed(1));
    if (this.inferenceSamples.length >= 30) {
      this.metrics.autoDegrade = avg > 45;
    }
  }

  sampleFrameBrightness() {
    if (!this.video || this.video.readyState < 2) return null;
    if (!this.sampleCanvas) {
      this.sampleCanvas = document.createElement('canvas');
      this.sampleCanvas.width = 48;
      this.sampleCanvas.height = 27;
      this.sampleCtx = this.sampleCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!this.sampleCtx) return null;

    this.sampleCtx.drawImage(this.video, 0, 0, 48, 27);
    const { data } = this.sampleCtx.getImageData(0, 0, 48, 27);
    let total = 0;
    const pixels = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      total += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    }
    return Math.round(total / pixels);
  }

  stopCameraOnly() {
    this.running = false;
    this.inFlight = false;
    if (this.rvfcId !== null && this.video && typeof this.video.cancelVideoFrameCallback === 'function') {
      try {
        this.video.cancelVideoFrameCallback(this.rvfcId);
      } catch {
        // Ignore if video already detached
      }
      this.rvfcId = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
    }
  }

  stopCamera() {
    this.stopCameraOnly();
    this.hasCompletedInference = false;
    this.leftFilter.reset();
    this.rightFilter.reset();
    this.lastSeen = { left: null, right: null };
    this.latestFrame = this._emptyFrame(performance.now());
  }
}
