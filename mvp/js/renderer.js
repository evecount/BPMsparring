/**
 * Canvas 2D Game & Debug Renderer.
 * Strict layer order:
 *  1. Letterboxed mirrored video (driven by live stream, not inference mode) + scrim
 *  2. Emoji particle bursts (under pads/cues so targets are never obscured)
 *  3. Persistent 6-pad ring (spread clear of face/torso)
 *  4. Center counter & streak ring (or Ready prompt)
 *  5. Active cues (bright pad + shrinking telegraph ring)
 *  6. Impact flashes & shockwave rings
 *  7. Big fist markers + subtle ribbon trails + 150ms lost-state ring
 *  8. Optional Debug Overlay (coordinate grid, 1:1 hit-circle outline, skeleton, telemetry)
 */
export class GameRenderer {
  constructor(canvas, mapper, particles) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mapper = mapper;
    this.particles = particles;

    this.padEffects = new Map();
    this.popups = [];
    this.counterPopEndMs = 0;
    this.shakeEndMs = 0;
    this.lastRenderMs = performance.now();
  }

  triggerPadImpact(padId, color, nowMs = performance.now()) {
    this.padEffects.set(padId, {
      flashEndMs: nowMs + 55,
      shockStartMs: nowMs,
      shockEndMs: nowMs + 250,
      color,
    });
    this.counterPopEndMs = nowMs + 140;
  }

  triggerPopup(x, y, text, color, subText = '', nowMs = performance.now()) {
    this.popups.push({
      x,
      y,
      text,
      subText,
      color,
      startMs: nowMs,
      endMs: nowMs + 580,
    });
    if (this.popups.length > 10) this.popups.shift();
  }

  triggerMilestoneShake(nowMs = performance.now()) {
    this.shakeEndMs = nowMs + 120;
  }

  resize(autoDegrade = false) {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(320, Math.round(rect.width || window.innerWidth));
    const cssH = Math.max(240, Math.round(rect.height || window.innerHeight));
    const maxDpr = autoDegrade ? 1 : 1.5;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);

    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { cssW, cssH, dpr };
  }

  render({
    video,
    hasLiveVideo = false,
    frame,
    pads,
    activeCues = [],
    directorState = null,
    calibrationUi = null,
    readyPrompt = '',
    trainingHint = '',
    shoulderCenter = { x: 0.5, y: 0.45 },
    shoulderWidth = 0.22,
    calmMode = false,
    autoDegrade = false,
    videoScrimAlpha = 0.28,
    padIdleAlpha = 0.36,
    invisiblePads = false,
    showBoxingLabels = false,
    reactionOffsetMs = 300,
    debug = null,
    hitStats = null,
    nowMs = performance.now(),
  }) {
    const dtSec = Math.max(0, Math.min(0.1, (nowMs - this.lastRenderMs) / 1000));
    this.lastRenderMs = nowMs;

    const { cssW, cssH } = this.resize(autoDegrade);
    const videoW = video && video.videoWidth ? video.videoWidth : 640;
    const videoH = video && video.videoHeight ? video.videoHeight : 480;
    const vRect = this.mapper.update(cssW, cssH, videoW, videoH);
    const ctx = this.ctx;

    ctx.clearRect(0, 0, cssW, cssH);
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, cssW, cssH);

    ctx.save();
    if (!calmMode && nowMs < this.shakeEndMs) {
      const sx = (Math.random() - 0.5) * 8;
      const sy = (Math.random() - 0.5) * 8;
      ctx.translate(sx, sy);
    }

    // 1. Live mirrored video driven by stream presence (never blocked by model loading)
    if (hasLiveVideo && video && video.readyState >= 2) {
      ctx.save();
      ctx.translate(vRect.x + vRect.w, vRect.y);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, vRect.w, vRect.h);
      ctx.restore();

      const alpha = autoDegrade ? Math.min(0.5, videoScrimAlpha + 0.08) : videoScrimAlpha;
      if (alpha > 0.01) {
        ctx.fillStyle = `rgba(7, 11, 20, ${alpha})`;
        ctx.fillRect(vRect.x, vRect.y, vRect.w, vRect.h);
      }
    } else {
      const grad = ctx.createRadialGradient(
        vRect.x + vRect.w * 0.5,
        vRect.y + vRect.h * 0.45,
        40,
        vRect.x + vRect.w * 0.5,
        vRect.y + vRect.h * 0.45,
        vRect.w * 0.65
      );
      grad.addColorStop(0, '#131d35');
      grad.addColorStop(1, '#070b14');
      ctx.fillStyle = grad;
      ctx.fillRect(vRect.x, vRect.y, vRect.w, vRect.h);
    }

    // 2. Emoji particles (underneath pads & cues)
    if (!calmMode) {
      this.particles.update(dtSec);
      this.particles.render(ctx);
    }

    // Calibration targets
    if (calibrationUi && calibrationUi.step !== 'IDLE' && calibrationUi.step !== 'DONE') {
      this._renderCalibrationOverlay(ctx, calibrationUi, frame, nowMs);
    }

    // 3. Persistent 6-pad ring
    const displayPads =
      calibrationUi && calibrationUi.step === 'CONFIRM' && calibrationUi.confirmPads
        ? calibrationUi.confirmPads
        : pads;

    if (
      displayPads &&
      (!calibrationUi ||
        calibrationUi.step === 'CONFIRM' ||
        calibrationUi.step === 'IDLE' ||
        calibrationUi.step === 'DONE')
    ) {
      this._renderBasePads(
        ctx,
        displayPads,
        calibrationUi,
        padIdleAlpha,
        invisiblePads,
        showBoxingLabels,
        nowMs
      );
    }

    // 4. Center counter / streak OR Ready prompt
    if (directorState && directorState.active) {
      this._renderCenterHud(ctx, shoulderCenter, directorState, nowMs);
    } else if (readyPrompt) {
      this._renderReadyCenterPrompt(ctx, vRect, readyPrompt, trainingHint);
    }

    // 5. Active cues + shrinking telegraph rings (always on top of particles)
    if (displayPads && activeCues.length > 0) {
      this._renderActiveCues(
        ctx,
        displayPads,
        activeCues,
        showBoxingLabels,
        reactionOffsetMs,
        nowMs
      );
    }

    // 6. Impact flashes, shockwaves & popups
    if (displayPads) {
      this._renderImpacts(ctx, displayPads, nowMs);
    }
    this._renderPopups(ctx, nowMs);

    // 7. Big fist markers + subtle ribbon trails + lost-state fade ring
    this._renderFistMarkers(ctx, frame, shoulderWidth, calmMode, nowMs);

    // 8. Debug overlay
    if (debug && debug.enabled) {
      this._renderDebugOverlay(ctx, vRect, video, frame, displayPads, debug, hitStats);
    }

    ctx.restore();
  }

  _renderCalibrationOverlay(ctx, cal, frame, nowMs) {
    if (cal.step === 'FRAME' || cal.step === 'GUARD') {
      if (frame.pose) {
        this._drawSkeleton(ctx, frame.pose, '#38bdf8', 0.55);
      }
      if (cal.step === 'FRAME') {
        const topLeft = this.mapper.normToCanvas(0.20, 0.12);
        const botRight = this.mapper.normToCanvas(0.80, 0.88);
        ctx.save();
        ctx.strokeStyle = cal.progress > 0.2 ? '#22c55e' : 'rgba(255,255,255,0.35)';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([10, 8]);
        ctx.strokeRect(
          topLeft.x,
          topLeft.y,
          botRight.x - topLeft.x,
          botRight.y - topLeft.y
        );
        ctx.restore();
      }
    }

    if (cal.step === 'REACH' && cal.activeDot) {
      const pt = this.mapper.normToCanvas(cal.activeDot.x, cal.activeDot.y);
      const pulse = 1 + 0.12 * Math.sin(nowMs * 0.008);
      const r = this.mapper.normLenToPx(0.058) * pulse;
      const color = cal.activeDot.hand === 'left' ? '#00E5FF' : '#FF5722';

      ctx.save();
      ctx.fillStyle = `${color}38`;
      ctx.strokeStyle = color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 15px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('TOUCH', pt.x, pt.y);
      ctx.restore();
    }
  }

  _renderBasePads(
    ctx,
    pads,
    calibrationUi,
    padIdleAlpha,
    invisiblePads,
    showBoxingLabels,
    nowMs
  ) {
    const confirmPadId =
      calibrationUi && calibrationUi.step === 'CONFIRM'
        ? calibrationUi.activeConfirmPadId
        : null;

    for (const pad of Object.values(pads)) {
      const center = this.mapper.normToCanvas(pad.x, pad.y);
      const r = this.mapper.normLenToPx(pad.r);
      const fx = this.padEffects.get(pad.id);
      const isPop = fx && nowMs < fx.flashEndMs;
      const drawR = r * (isPop ? 1.25 : 1.0);
      const isConfirmTarget = confirmPadId === pad.id;

      ctx.save();
      if (pad.disabled) ctx.globalAlpha = 0.22;
      else if (invisiblePads && !isConfirmTarget && !isPop) ctx.globalAlpha = 0.06;

      ctx.beginPath();
      ctx.arc(center.x, center.y, drawR, 0, Math.PI * 2);
      ctx.fillStyle = isConfirmTarget ? `${pad.color}48` : `rgba(15, 23, 42, ${padIdleAlpha})`;
      ctx.fill();

      ctx.lineWidth = isConfirmTarget ? 5 : 2.5;
      ctx.strokeStyle = isConfirmTarget ? pad.color : `${pad.color}70`;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(center.x, center.y, drawR * 0.72, 0, Math.PI * 2);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = isConfirmTarget ? '#ffffffaa' : `${pad.color}34`;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (showBoxingLabels) {
        ctx.fillStyle = isConfirmTarget ? '#ffffff' : 'rgba(241, 245, 249, 0.72)';
        ctx.font = `800 ${Math.round(drawR * 0.54)}px Inter, system-ui, sans-serif`;
        ctx.fillText(String(pad.id), center.x, center.y - drawR * 0.08);

        ctx.fillStyle = isConfirmTarget ? '#ffffff' : `${pad.color}cc`;
        ctx.font = `700 ${Math.max(10, Math.round(drawR * 0.21))}px Inter, system-ui, sans-serif`;
        ctx.fillText(pad.short, center.x, center.y + drawR * 0.42);
      } else {
        const handTag = pad.simpleLabel || (pad.side === 'left' ? 'L' : 'R');
        ctx.fillStyle = isConfirmTarget ? '#ffffff' : pad.color;
        ctx.font = `900 ${Math.round(drawR * 0.62)}px Inter, system-ui, sans-serif`;
        ctx.fillText(handTag, center.x, center.y + 1);
      }
      ctx.restore();
    }
  }

  _renderReadyCenterPrompt(ctx, vRect, text, trainingHint = '') {
    const cx = vRect.x + vRect.w * 0.5;
    const cy = vRect.y + vRect.h * 0.14;
    ctx.save();
    ctx.font = '800 17px Inter, system-ui, sans-serif';
    const tw = ctx.measureText(text).width;
    const pw = tw + 34;
    const ph = 36;
    ctx.fillStyle = 'rgba(7, 11, 20, 0.72)';
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(cx - pw * 0.5, cy - ph * 0.5, pw, ph, 999);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy + 1);

    if (trainingHint) {
      ctx.font = '600 12.5px Inter, system-ui, sans-serif';
      const hw = ctx.measureText(trainingHint).width + 26;
      const hy = cy + 32;
      ctx.fillStyle = 'rgba(7, 11, 20, 0.65)';
      ctx.beginPath();
      ctx.roundRect(cx - hw * 0.5, hy - 13, hw, 26, 999);
      ctx.fill();
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(trainingHint, cx, hy + 1);
    }
    ctx.restore();
  }

  _renderCenterHud(ctx, shoulderCenter, state, nowMs) {
    const c = this.mapper.normToCanvas(shoulderCenter.x, shoulderCenter.y);
    const popScale = nowMs < this.counterPopEndMs ? 1.12 : 1.0;
    const total = state.hits + state.misses;
    const accPct = total > 0 ? Math.round((state.hits / total) * 100) : 100;

    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(popScale, popScale);

    ctx.fillStyle = 'rgba(7, 11, 20, 0.54)';
    ctx.beginPath();
    ctx.arc(0, 0, 62, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 36px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(state.hits), 0, -10);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 11px Inter, system-ui, sans-serif';
    ctx.fillText(`SCORE ${state.score.toLocaleString()} • ${accPct}%`, 0, 18);

    if (state.streak >= 2) {
      ctx.fillStyle = state.streak >= 10 ? '#facc15' : '#fb923c';
      ctx.font = '800 14px Inter, system-ui, sans-serif';
      ctx.fillText(`🔥 ${state.streak}x`, 0, -38);
    }

    if (state.phaseLabel) {
      ctx.fillStyle = state.phaseLabel === 'BREATHE' ? '#38bdf8' : '#facc15';
      ctx.font = '800 13px Inter, system-ui, sans-serif';
      ctx.fillText(state.phaseLabel, 0, 38);
    }
    ctx.restore();
  }

  _renderActiveCues(ctx, pads, activeCues, showBoxingLabels, reactionOffsetMs, nowMs) {
    for (const cue of activeCues) {
      if (cue.resolved) continue;
      const pad = pads[cue.padId];
      if (!pad) continue;

      const center = this.mapper.normToCanvas(pad.x, pad.y);
      const r = this.mapper.normLenToPx(pad.r);
      const totalSpan = Math.max(120, cue.targetTimeMs - cue.spawnTimeMs);
      const progress = Math.max(0, (nowMs - cue.spawnTimeMs) / totalSpan);
      const inReactionWindow =
        nowMs >= cue.targetTimeMs && nowMs <= cue.targetTimeMs + reactionOffsetMs + 220;
      const reactionFrac = inReactionWindow
        ? Math.max(
            0,
            Math.min(1, (nowMs - cue.targetTimeMs) / Math.max(120, reactionOffsetMs + 220))
          )
        : 0;

      ctx.save();
      ctx.beginPath();
      ctx.arc(center.x, center.y, r, 0, Math.PI * 2);
      ctx.fillStyle = inReactionWindow ? `${pad.color}78` : `${pad.color}58`;
      ctx.fill();
      ctx.lineWidth = inReactionWindow ? 5.5 : 4.5;
      ctx.strokeStyle = inReactionWindow ? '#ffffff' : pad.color;
      ctx.stroke();

      if (!inReactionWindow) {
        const ringScale = Math.max(1.0, 2.15 - Math.min(1, progress) * 1.15);
        ctx.beginPath();
        ctx.arc(center.x, center.y, r * ringScale, 0, Math.PI * 2);
        ctx.lineWidth = progress >= 0.85 ? 5 : 3.5;
        ctx.strokeStyle = progress >= 0.85 ? '#ffffff' : pad.color;
        ctx.globalAlpha = 0.95;
        ctx.stroke();
      } else {
        // Post-beat reaction strike halo: stays crisp during human reaction latency window
        ctx.beginPath();
        ctx.arc(center.x, center.y, r * (1.18 - reactionFrac * 0.14), 0, Math.PI * 2);
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#facc15';
        ctx.globalAlpha = Math.max(0.35, 1 - reactionFrac * 0.6);
        ctx.stroke();
      }

      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (showBoxingLabels) {
        ctx.font = `900 ${Math.round(r * 0.56)}px Inter, system-ui, sans-serif`;
        ctx.fillText(String(pad.id), center.x, center.y - r * 0.08);
        ctx.font = `700 ${Math.max(10, Math.round(r * 0.21))}px Inter, system-ui, sans-serif`;
        ctx.fillText(pad.short, center.x, center.y + r * 0.42);
      } else {
        const handTag = pad.simpleLabel || (pad.side === 'left' ? 'L' : 'R');
        ctx.font = `900 ${Math.round(r * 0.66)}px Inter, system-ui, sans-serif`;
        ctx.fillText(handTag, center.x, center.y + 1);
      }
      ctx.restore();
    }
  }

  _renderImpacts(ctx, pads, nowMs) {
    for (const [padId, fx] of this.padEffects.entries()) {
      if (nowMs > fx.shockEndMs) {
        this.padEffects.delete(padId);
        continue;
      }
      const pad = pads[padId];
      if (!pad) continue;
      const center = this.mapper.normToCanvas(pad.x, pad.y);
      const r = this.mapper.normLenToPx(pad.r);

      if (nowMs < fx.flashEndMs) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(center.x, center.y, r * 1.25, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.fill();
        ctx.restore();
      }

      const t = Math.max(
        0,
        Math.min(1, (nowMs - fx.shockStartMs) / (fx.shockEndMs - fx.shockStartMs))
      );
      ctx.save();
      ctx.beginPath();
      ctx.arc(center.x, center.y, r * (1.05 + t * 0.95), 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1.5, (1 - t) * 6);
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = (1 - t) * 0.85;
      ctx.stroke();
      ctx.restore();
    }
  }

  _renderPopups(ctx, nowMs) {
    for (let i = this.popups.length - 1; i >= 0; i -= 1) {
      const p = this.popups[i];
      if (nowMs > p.endMs) {
        this.popups.splice(i, 1);
        continue;
      }
      const t = (nowMs - p.startMs) / (p.endMs - p.startMs);
      const y = p.y - t * 34;
      ctx.save();
      ctx.globalAlpha = 1 - Math.pow(t, 1.5);
      ctx.font = '900 22px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#070b14';
      ctx.fillText(p.text, p.x + 2, y + 2);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, y);
      if (p.subText) {
        ctx.font = '800 13px Inter, system-ui, sans-serif';
        ctx.fillStyle = '#facc15';
        ctx.fillText(p.subText, p.x, y + 20);
      }
      ctx.restore();
    }
  }

  _renderFistMarkers(ctx, frame, shoulderWidth, calmMode, nowMs) {
    // Scale fist markers generously so they read cleanly from 2.5m away
    const baseR = Math.max(22, Math.min(42, this.mapper.normLenToPx((shoulderWidth || 0.22) * 0.125)));

    const drawRibbon = (trail, color) => {
      if (calmMode || !trail || trail.length < 2) return;
      for (let i = 1; i < trail.length; i += 1) {
        const prev = this.mapper.normToCanvas(trail[i - 1].x, trail[i - 1].y);
        const curr = this.mapper.normToCanvas(trail[i].x, trail[i].y);
        const frac = i / trail.length;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.globalAlpha = frac * 0.38;
        ctx.lineWidth = Math.max(2, baseR * 0.55 * frac);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(curr.x, curr.y);
        ctx.stroke();
        ctx.restore();
      }
    };

    const drawFist = (wrist, lastSeen, trail, color, label) => {
      if (wrist) {
        drawRibbon(trail, color);
        const pt = this.mapper.normToCanvas(wrist.predX, wrist.predY);

        ctx.save();
        // Outer high-visibility halo
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, baseR * 1.45, 0, Math.PI * 2);
        ctx.fillStyle = `${color}2b`;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = `${color}88`;
        ctx.stroke();

        // Bold solid fist disc
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, baseR, 0, Math.PI * 2);
        ctx.fillStyle = `${color}dd`;
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();

        ctx.fillStyle = '#070b14';
        ctx.font = `900 ${Math.round(baseR * 0.72)}px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, pt.x, pt.y + 1);
        ctx.restore();
      } else if (lastSeen && nowMs - lastSeen.ms <= 160) {
        // Brief lost-tracking dashed ring fade so player knows immediately
        const fade = 1 - (nowMs - lastSeen.ms) / 160;
        const pt = this.mapper.normToCanvas(lastSeen.x, lastSeen.y);
        ctx.save();
        ctx.globalAlpha = fade * 0.75;
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, baseR * 1.15, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    };

    drawFist(frame.leftWrist, frame.lastSeen?.left, frame.trails?.left, '#00E5FF', 'L');
    drawFist(frame.rightWrist, frame.lastSeen?.right, frame.trails?.right, '#FF5722', 'R');
  }

  _drawSkeleton(ctx, pose, color, alpha = 0.75) {
    const pairs = [
      [pose.leftShoulder, pose.rightShoulder],
      [pose.leftShoulder, pose.leftElbow],
      [pose.leftElbow, pose.leftWristRaw],
      [pose.leftWristRaw, pose.leftIndex],
      [pose.leftWristRaw, pose.leftPinky],
      [pose.leftIndex, pose.leftPinky],
      [pose.rightShoulder, pose.rightElbow],
      [pose.rightElbow, pose.rightWristRaw],
      [pose.rightWristRaw, pose.rightIndex],
      [pose.rightWristRaw, pose.rightPinky],
      [pose.rightIndex, pose.rightPinky],
      [pose.leftShoulder, pose.leftHip],
      [pose.rightShoulder, pose.rightHip],
      [pose.leftHip, pose.rightHip],
    ];

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    for (const [a, b] of pairs) {
      if (!a || !b || a.visibility < 0.25 || b.visibility < 0.25) continue;
      const pa = this.mapper.normToCanvas(a.x, a.y);
      const pb = this.mapper.normToCanvas(b.x, b.y);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderDebugOverlay(ctx, vRect, video, frame, pads, debug, hitStats) {
    if (debug.showGrid) {
      ctx.save();
      ctx.lineWidth = 1;
      ctx.font = '600 10px monospace';
      for (let i = 1; i < 10; i += 1) {
        const f = i / 10;
        const px = vRect.x + f * vRect.w;
        const py = vRect.y + f * vRect.h;
        const isCenter = i === 5;
        ctx.strokeStyle = isCenter ? 'rgba(250, 204, 21, 0.75)' : 'rgba(148, 163, 184, 0.22)';
        ctx.beginPath();
        ctx.moveTo(px, vRect.y);
        ctx.lineTo(px, vRect.y + vRect.h);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(vRect.x, py);
        ctx.lineTo(vRect.x + vRect.w, py);
        ctx.stroke();

        ctx.fillStyle = 'rgba(226, 232, 240, 0.75)';
        ctx.fillText(f.toFixed(1), px + 3, vRect.y + 12);
        ctx.fillText(f.toFixed(1), vRect.x + 4, py - 3);
      }

      const bannerY = Math.max(vRect.y + 34, 84);
      const leftEdge = debug.leftInset ? Math.max(vRect.x + 16, debug.leftInset) : vRect.x + 16;
      const rightEdge = debug.rightInset
        ? Math.min(vRect.x + vRect.w - 16, debug.rightInset)
        : vRect.x + vRect.w - 16;
      ctx.font = '800 13px Inter, system-ui, sans-serif';
      ctx.fillStyle = 'rgba(0, 229, 255, 0.9)';
      ctx.fillText('← PLAYER LEFT (nx < 0.5)', leftEdge, bannerY);
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(255, 87, 34, 0.9)';
      ctx.fillText('PLAYER RIGHT (nx > 0.5) →', rightEdge, bannerY);
      ctx.textAlign = 'left';
      ctx.restore();
    }

    if (frame.pose) {
      this._drawSkeleton(ctx, frame.pose, '#22c55e', 0.85);
    }
    if (frame.rawHands && frame.rawHands.length > 0) {
      ctx.save();
      for (const h of frame.rawHands) {
        const pt = this.mapper.normToCanvas(h.x, h.y);
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = '700 11px monospace';
        ctx.fillText(`MP:${h.rawLabel}`, pt.x + 10, pt.y);
      }
      ctx.restore();
    }

    if (debug.showTrails) {
      const drawTrail = (trail, wrist, color) => {
        if (trail.length >= 2) {
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          trail.forEach((pt, idx) => {
            const c = this.mapper.normToCanvas(pt.x, pt.y);
            if (idx === 0) ctx.moveTo(c.x, c.y);
            else ctx.lineTo(c.x, c.y);
          });
          ctx.stroke();
          ctx.restore();
        }
        if (wrist) {
          const rawC = this.mapper.normToCanvas(wrist.rawX, wrist.rawY);
          const filtC = this.mapper.normToCanvas(wrist.x, wrist.y);
          ctx.save();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(rawC.x, rawC.y, 6, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(filtC.x, filtC.y, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      };

      drawTrail(frame.trails.left, frame.leftWrist, '#00E5FF');
      drawTrail(frame.trails.right, frame.rightWrist, '#FF5722');
    }

    // 1:1 Aspect-corrected true hit-circle outline + coordinates
    if (pads && debug.showGrid) {
      ctx.save();
      ctx.font = '600 10px monospace';
      for (const pad of Object.values(pads)) {
        const c = this.mapper.normToCanvas(pad.x, pad.y);
        const r = this.mapper.normLenToPx(pad.r);
        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(226,232,240,0.85)';
        ctx.fillText(`(${pad.x.toFixed(2)},${pad.y.toFixed(2)})`, c.x - 28, c.y + r + 13);
      }
      ctx.restore();
    }

    const m = debug.metrics;
    const lines = [
      `TRACKER: ${m.mode.toUpperCase()} (${m.delegate})`,
      `MODE: ${debug.playModeLabel || 'Sparring'} | MUSIC: ${debug.musicLabel || 'Built-in'}`,
      `VIDEO: ${m.videoWidth}x${m.videoHeight} | FPS: ${m.fps}`,
      `INFER: ${m.inferenceMsAvg}ms avg / ${m.inferenceMsPeak}ms peak${m.autoDegrade ? ' [AUTO-DEGRADE]' : ''}`,
    ];
    if (m.mode !== 'mouse') {
      lines.push(`CAM: ${m.cameraLabel || 'none'} (rs=${video ? video.readyState : 0})`);
    }
    if (hitStats) {
      lines.push(
        `HITS: ${hitStats.sweptHits} swept (${hitStats.tunnelCatches} tunnel, ${hitStats.rejectedWaveCat || 0} wave-blocked)`
      );
      lines.push(
        `STRIKE DIAG: ${hitStats.lastRejectReason || 'NONE'} | dist=${hitStats.nearestPadDist ?? '-'}`
      );
    }

    ctx.save();
    ctx.fillStyle = 'rgba(7, 11, 20, 0.82)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    const bx = debug.leftInset ? Math.max(vRect.x + 14, debug.leftInset) : vRect.x + 14;
    const by = Math.max(vRect.y + 46, 98);
    const bw = 344;
    const bh = 18 + lines.length * 16;
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeRect(bx, by, bw, bh);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 11px monospace';
    lines.forEach((line, i) => {
      ctx.fillText(line, bx + 10, by + 20 + i * 16);
    });
    ctx.restore();
  }
}
