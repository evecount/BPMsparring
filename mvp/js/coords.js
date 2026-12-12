/**
 * Aspect-corrected distance in width-normalized space.
 * Since pad radii are scaled by videoRect.w, dividing dy by aspect (w / h)
 * ensures hit circles and pixel circles match 1:1 on 16:9, 4:3, or any aspect.
 */
export function aspectDist(x1, y1, x2, y2, aspect = 16 / 9) {
  const safeAspect = Math.max(0.2, aspect || 16 / 9);
  return Math.hypot(x2 - x1, (y2 - y1) / safeAspect);
}

/**
 * Unified letterboxed coordinate space between camera video and canvas UI.
 * Avoids object-fit: cover cropping so landmarks and drawn pads never drift.
 */
export class ViewportMapper {
  constructor() {
    this.canvasWidth = 1280;
    this.canvasHeight = 720;
    this.videoWidth = 1280;
    this.videoHeight = 720;
    this.aspect = 16 / 9;
    this.videoRect = { x: 0, y: 0, w: 1280, h: 720 };
  }

  update(canvasWidth, canvasHeight, videoWidth = 1280, videoHeight = 720) {
    this.canvasWidth = Math.max(1, canvasWidth);
    this.canvasHeight = Math.max(1, canvasHeight);
    this.videoWidth = Math.max(1, videoWidth || 1280);
    this.videoHeight = Math.max(1, videoHeight || 720);
    this.aspect = this.videoWidth / this.videoHeight;

    const videoAspect = this.aspect;
    const canvasAspect = this.canvasWidth / this.canvasHeight;

    let w;
    let h;
    let x;
    let y;
    if (canvasAspect > videoAspect) {
      h = this.canvasHeight;
      w = h * videoAspect;
      x = (this.canvasWidth - w) * 0.5;
      y = 0;
    } else {
      w = this.canvasWidth;
      h = w / videoAspect;
      x = 0;
      y = (this.canvasHeight - h) * 0.5;
    }

    this.videoRect = { x, y, w, h };
    return this.videoRect;
  }

  normToCanvas(nx, ny) {
    return {
      x: this.videoRect.x + nx * this.videoRect.w,
      y: this.videoRect.y + ny * this.videoRect.h,
    };
  }

  canvasToNorm(px, py) {
    return {
      x: (px - this.videoRect.x) / this.videoRect.w,
      y: (py - this.videoRect.y) / this.videoRect.h,
    };
  }

  normLenToPx(nLen) {
    return nLen * this.videoRect.w;
  }

  dist(x1, y1, x2, y2) {
    return aspectDist(x1, y1, x2, y2, this.aspect);
  }
}
