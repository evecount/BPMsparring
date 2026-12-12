/**
 * Canvas 2D Game & Debug Renderer.
 * Strict layer order:
 *  1. Letterboxed mirrored video + dim scrim
 *  2. Emoji particle bursts (under pads/cues so targets are never obscured)
 *  3. Persistent 6-pad ring
 *  4. Center counter & streak ring
 *  5. Active cues (bright pad + shrinking telegraph ring)
 *  6. Impact flashes & shockwave rings
 *  7. Wrist glows (predicted visual anchor; hidden when tracking lost)
 *  8. Optional Debug Overlay (coordinate grid, skeleton, trails, metrics)
 */
export class GameRenderer {
  constructor(canvas, mapper, particles) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mapper = mapper;
    this.particles = particles;

    this.padEffects = new Map(); // padId -> { flashEndMs, shockEndMs, shockStartMs, color }
    this.popups = []; // { x, y, text, subText, color, startMs, endMs }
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
    frame,
    pads,
    activeCues = [],
    directorState = null,
    calibrationUi = null,
    shoulderCenter = { x: 0.5, y: 0.45 },
    calmMode = false,
    autoDegrade = false,
    videoScrimAlpha = 0.32,
    debug = null,
    hitStats = null,
    nowMs = performance.now(),
  }) {
    const dtSec = Math.max(0, Math.min(0.1, (nowMs - this.lastRenderMs) / 1000));
    this.lastRenderMs = nowMs;

    const { cssW, cssH } = this.resize(autoDegrade);
    const videoW = video && video.videoWidth ? video.videoWidth : 1280;
    const videoH = video && video.videoHeight ? video.videoHeight : 720;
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

    // 1. Mirrored video in letterboxed rect + adjustable scrim
    if (video && video.readyState >= 2 && frame.mode !== 'mouse') {
      ctx.save();
      ctx.translate(vRect.x + vRect.w, vRect.y);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, vRect.w, vRect.h);
      ctx.restore();

      const alpha = autoDegrade ? Math.min(0.55, videoScrimAlpha + 0.08) : videoScrimAlpha;
      if (alpha > 0.01) {
        ctx.fillStyle = `rgba(7, 11, 20, ${alpha})`;
        ctx.fillRect(vRect.x, vRect.y, vRect.w, vRect.h);
      }
    } else {
      // Clean dark arena grid when in Mouse Test Mode or pre-camera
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

    // Calibration targets (when calibrating)
    if (calibrationUi && calibrationUi.step !== 'IDLE' && calibrationUi.step !== 'DONE') {
      this._renderCalibrationOverlay(ctx, calibrationUi, frame, nowMs);
    }

    // 3. Persistent 6-pad ring (dim ring always visible like the wall toy)
    const displayPads =
      calibrationUi && calibrationUi.step === 'CONFIRM' && calibrationUi.confirmPads
        ? calibrationUi.confirmPads
        : pads;

    if (displayPads && (!calibrationUi || calibrationUi.step === 'CONFIRM' || calibrationUi.step === 'IDLE' || calibrationUi.step === 'DONE')) {
      this._renderBasePads(ctx, displayPads, calibrationUi, nowMs);
    }

    // 4. Center counter & streak (never overlaps pads)
    if (directorState && directorState.active) {
      this._renderCenterHud(ctx, shoulderCenter, directorState, nowMs);
    }

    // 5. Active cues + shrinking telegraph rings (always on top of particles)
    if (displayPads && activeCues.length > 0) {
      this._renderActiveCues(ctx, displayPads, activeCues, nowMs);
    }

    // 6. Impact flashes, shockwaves & popups
    if (displayPads) {
      this._renderImpacts(ctx, displayPads, nowMs);
    }
    this._renderPopups(ctx, nowMs);

    // 7. Wrist glows (so player sees what the game sees)
    this._renderWristGlows(ctx, frame);

    // 8. Debug overlay (Step 1 harness + A/B metrics)
    if (debug && debug.enabled) {
      this._renderDebugOverlay(ctx, vRect, frame, pads, debug, hitStats);
    }

    ctx.restore();
  }

  _renderCalibrationOverlay(ctx, cal, frame, nowMs) {
    if (cal.step === 'FRAME' || cal.step === 'GUARD') {
      if (frame.pose) {
        this._drawSkeleton(ctx, frame.pose, '#38bdf8', 0.55);
      }
      if (cal.step === 'FRAME') {
        // Subtle framing guide box
        const topLeft = this.mapper.normToCanvas(0.24, 0.12);
        const botRight = this.mapper.normToCanvas(0.76, 0.90);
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
      const r = this.mapper.normLenToPx(0.055) * pulse;
      const color = cal.activeDot.hand === 'left' ? '#00E5FF' : '#FF5722';

      ctx.save();
      ctx.fillStyle = `${color}33`;
      ctx.strokeStyle = color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 16px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('TOUCH', pt.x, pt.y);
      ctx.restore();
    }
  }

  _renderBasePads(ctx, pads, calibrationUi, nowMs) {
    const confirmPadId =
      calibrationUi && calibrationUi.step === 'CONFIRM'
        ? calibrationUi.activeConfirmPadId
        : null;

    for (const pad of Object.values(pads)) {
      const center = this.mapper.normToCanvas(pad.x, pad.y);
      const r = this.mapper.normLenToPx(pad.r);
      const fx = this.padEffects.get(pad.id);
      const isPop = fx && nowMs < fx.flashEndMs;
      const scale = isPop ? 1.25 : 1.0;
      const drawR = r * scale;

      const isConfirmTarget = confirmPadId === pad.id;

      ctx.save();
      ctx.beginPath();
      ctx.arc(center.x, center.y, drawR, 0, Math.PI * 2);
      ctx.fillStyle = isConfirmTarget ? `${pad.color}44` : 'rgba(15, 23, 42, 0.42)';
      ctx.fill();

      ctx.lineWidth = isConfirmTarget ? 5 : 2.5;
      ctx.strokeStyle = isConfirmTarget ? pad.color : `${pad.color}66`;
      ctx.stroke();

      // Inner target ring
      ctx.beginPath();
      ctx.arc(center.x, center.y, drawR * 0.72, 0, Math.PI * 2);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = isConfirmTarget ? '#ffffffaa' : `${pad.color}30`;
      ctx.stroke();

      // Big readable pad number + short label
      ctx.fillStyle = isConfirmTarget ? '#ffffff' : 'rgba(241, 245, 249, 0.62)';
      ctx.font = `800 ${Math.round(drawR * 0.56)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(pad.id), center.x, center.y - drawR * 0.08);

      ctx.fillStyle = isConfirmTarget ? '#ffffff' : `${pad.color}aa`;
      ctx.font = `700 ${Math.max(10, Math.round(drawR * 0.21))}px Inter, system-ui, sans-serif`;
      ctx.fillText(pad.short, center.x, center.y + drawR * 0.42);
      ctx.restore();
    }
  }

  _renderCenterHud(ctx, shoulderCenter, state, nowMs) {
    const c = this.mapper.normToCanvas(shoulderCenter.x, shoulderCenter.y);
    const popScale = nowMs < this.counterPopEndMs ? 1.12 : 1.0;

    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(popScale, popScale);

    // Subtle dark backing pill so counter pops off video
    ctx.fillStyle = 'rgba(7, 11, 20, 0.55)';
    ctx.beginPath();
    ctx.arc(0, 0, 58, 0, Math.PI * 2);
    ctx.fill();

    // Big central hit/score counter (like the wall-mounted toy)
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 36px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(state.hits), 0, -6);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 11px Inter, system-ui, sans-serif';
    ctx.fillText(`SCORE ${state.score.toLocaleString()}`, 0, 22);

    if (state.streak >= 2) {
      ctx.fillStyle = state.streak >= 10 ? '#facc15' : '#fb923c';
      ctx.font = '800 14px Inter, system-ui, sans-serif';
      ctx.fillText(`🔥 ${state.streak}x`, 0, -34);
    }

    if (state.phaseLabel) {
      ctx.fillStyle = state.phaseLabel === 'BREATHE' ? '#38bdf8' : '#facc15';
      ctx.font = '800 13px Inter, system-ui, sans-serif';
      ctx.fillText(state.phaseLabel, 0, 40);
    }
    ctx.restore();
  }

  _renderActiveCues(ctx, pads, activeCues, nowMs) {
    for (const cue of activeCues) {
      if (cue.resolved) continue;
      const pad = pads[cue.padId];
      if (!pad) continue;

      const center = this.mapper.normToCanvas(pad.x, pad.y);
      const r = this.mapper.normLenToPx(pad.r);
      const totalSpan = Math.max(120, cue.targetTimeMs - cue.spawnTimeMs);
      const progress = Math.max(0, Math.min(1.4, (nowMs - cue.spawnTimeMs) / totalSpan));

      // Lit pad glow
      ctx.save();
      ctx.beginPath();
      ctx.arc(center.x, center.y, r, 0, Math.PI * 2);
      ctx.fillStyle = `${pad.color}55`;
      ctx.fill();
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = pad.color;
      ctx.stroke();

      // Shrinking telegraph ring closing from 2.15x -> 1.0x onto the beat
      const ringScale = Math.max(0.88, 2.15 - progress * 1.15);
      ctx.beginPath();
      ctx.arc(center.x, center.y, r * ringScale, 0, Math.PI * 2);
      ctx.lineWidth = progress >= 0.85 ? 5 : 3.5;
      ctx.strokeStyle = progress >= 0.85 ? '#ffffff' : pad.color;
      ctx.globalAlpha = progress > 1.05 ? Math.max(0.25, 1.35 - progress) : 0.95;
      ctx.stroke();

      // Bold number on top
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.round(r * 0.6)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(pad.id), center.x, center.y - r * 0.06);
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

      // 50ms crisp white impact flash
      if (nowMs < fx.flashEndMs) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(center.x, center.y, r * 1.25, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.fill();
        ctx.restore();
      }

      // 250ms expanding shockwave ring
      const t = Math.max(0, Math.min(1, (nowMs - fx.shockStartMs) / (fx.shockEndMs - fx.shockStartMs)));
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

  _renderWristGlows(ctx, frame) {
    const drawFist = (wrist, color, label) => {
      if (!wrist) return;
      const pt = this.mapper.normToCanvas(wrist.predX, wrist.predY);
      const r = Math.max(14, this.mapper.normLenToPx(0.018));

      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r * 1.45, 0, Math.PI * 2);
      ctx.fillStyle = `${color}30`;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.fillStyle = `${color}cc`;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      ctx.fillStyle = '#070b14';
      ctx.font = '900 11px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, pt.x, pt.y);
      ctx.restore();
    };

    drawFist(frame.leftWrist, '#00E5FF', 'L');
    drawFist(frame.rightWrist, '#FF5722', 'R');
  }

  _drawSkeleton(ctx, pose, color, alpha = 0.75) {
    const pairs = [
      [pose.leftShoulder, pose.rightShoulder],
      [pose.leftShoulder, pose.leftElbow],
      [pose.leftElbow, pose.leftWristRaw],
      [pose.rightShoulder, pose.rightElbow],
      [pose.rightElbow, pose.rightWristRaw],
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

  _renderDebugOverlay(ctx, vRect, frame, pads, debug, hitStats) {
    // Coordinate grid (0.1 steps) + PLAYER LEFT / PLAYER RIGHT verification banners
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

      // Left / Right side banners to confirm no mirror inversion (keep clear of top HUD bar & sidebars)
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

    // Skeleton or Hand landmarks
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

    // Wrist trails (raw hollow vs filtered solid)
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

    // Pad coordinates readout
    if (pads && debug.showGrid) {
      ctx.save();
      ctx.font = '600 10px monospace';
      ctx.fillStyle = 'rgba(226,232,240,0.8)';
      for (const pad of Object.values(pads)) {
        const c = this.mapper.normToCanvas(pad.x, pad.y);
        const r = this.mapper.normLenToPx(pad.r);
        ctx.fillText(
          `(${pad.x.toFixed(2)},${pad.y.toFixed(2)})`,
          c.x - 28,
          c.y + r + 13
        );
      }
      ctx.restore();
    }

    // Compact live telemetry badge top-left inside videoRect
    const m = debug.metrics;
    const lines = [
      `TRACKER: ${m.mode.toUpperCase()} (${m.delegate})`,
      `VIDEO: ${m.videoWidth}x${m.videoHeight} | FPS: ${m.fps}`,
      `INFER: ${m.inferenceMsAvg}ms avg / ${m.inferenceMsPeak}ms peak${m.autoDegrade ? ' [AUTO-DEGRADE]' : ''}`,
    ];
    if (m.mode !== 'mouse') {
      lines.push(`CAM: ${m.cameraLabel || 'none'} (rs=${video ? video.readyState : 0})`);
    }
    if (hitStats) {
      lines.push(
        `HITS: ${hitStats.sweptHits} swept / ${hitStats.pointHits} pt (${hitStats.tunnelCatches} tunnel-saved)`
      );
    }

    ctx.save();
    ctx.fillStyle = 'rgba(7, 11, 20, 0.82)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    const bx = debug.leftInset ? Math.max(vRect.x + 14, debug.leftInset) : vRect.x + 14;
    const by = Math.max(vRect.y + 46, 98);
    const bw = 330;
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
