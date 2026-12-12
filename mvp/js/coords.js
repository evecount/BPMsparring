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
    this.videoRect = { x: 0, y: 0, w: 1280, h: 720 };
  }

  update(canvasWidth, canvasHeight, videoWidth = 1280, videoHeight = 720) {
    this.canvasWidth = Math.max(1, canvasWidth);
    this.canvasHeight = Math.max(1, canvasHeight);
    this.videoWidth = Math.max(1, videoWidth || 1280);
    this.videoHeight = Math.max(1, videoHeight || 720);

    const videoAspect = this.videoWidth / this.videoHeight;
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
}
