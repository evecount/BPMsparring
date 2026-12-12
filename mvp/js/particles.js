import { MILESTONE_EMOJIS, PADS } from './config.js';

/**
 * Pre-rendered offscreen emoji sprite particle pool.
 * Zero fillText() calls during gameplay; particles render under pads/cues
 * and clear early if a new cue lands on the same pad.
 */
export class EmojiParticleSystem {
  constructor(maxParticles = 120) {
    this.maxParticles = maxParticles;
    this.pool = Array.from({ length: maxParticles }, () => ({ active: false }));
    this.sprites = new Map();
    this.initialized = false;
  }

  initSprites() {
    if (this.initialized || typeof document === 'undefined') return;
    const allEmojis = new Set(MILESTONE_EMOJIS);
    for (const pad of Object.values(PADS)) {
      for (const em of pad.emojis) allEmojis.add(em);
    }

    const size = 96;
    for (const emoji of allEmojis) {
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const ctx = c.getContext('2d');
      ctx.font = '72px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(emoji, size * 0.5, size * 0.54);
      this.sprites.set(emoji, c);
    }
    this.initialized = true;
  }

  clearAll() {
    for (const p of this.pool) p.active = false;
  }

  clearNearPad(px, py, padRadius) {
    const clearDist = padRadius * 1.45;
    for (const p of this.pool) {
      if (!p.active) continue;
      if (Math.hypot(p.x - px, p.y - py) < clearDist) {
        p.life = Math.min(p.life, 0.08);
      }
    }
  }

  _allocParticle(cap) {
    const limit = Math.min(cap, this.pool.length);
    for (let i = 0; i < limit; i += 1) {
      if (!this.pool[i].active) return this.pool[i];
    }
    // Recycle oldest active particle within limit
    let oldest = this.pool[0];
    for (let i = 1; i < limit; i += 1) {
      if (this.pool[i].life < oldest.life) oldest = this.pool[i];
    }
    return oldest;
  }

  spawnHitBurst(x, y, padRadius, emojis, isPower = false, autoDegrade = false) {
    if (!this.initialized) this.initSprites();
    const count = autoDegrade ? 5 : isPower ? 10 : 7;
    const cap = autoDegrade ? 60 : this.maxParticles;
    const baseSize = Math.max(36, Math.min(74, padRadius * 0.72));

    for (let i = 0; i < count; i += 1) {
      const p = this._allocParticle(cap);
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const speed = (isPower ? 320 : 240) + Math.random() * 190;
      const maxLife = 0.36 + Math.random() * 0.14;
      p.active = true;
      p.emoji = emojis[i % emojis.length];
      p.x = x + Math.cos(angle) * padRadius * 0.25;
      p.y = y + Math.sin(angle) * padRadius * 0.25;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 95;
      p.gravity = 520;
      p.rot = (Math.random() - 0.5) * 0.6;
      p.vRot = (Math.random() - 0.5) * 7;
      p.size = baseSize * (0.82 + Math.random() * 0.38);
      p.life = maxLife;
      p.maxLife = maxLife;
      p.maxAlpha = 0.88;
    }
  }

  spawnMilestoneExplosion(cx, cy, padRadius = 70, autoDegrade = false) {
    if (!this.initialized) this.initSprites();
    const count = autoDegrade ? 26 : 52;
    const cap = autoDegrade ? 60 : this.maxParticles;
    const baseSize = Math.max(42, Math.min(82, padRadius * 0.8));

    for (let i = 0; i < count; i += 1) {
      const p = this._allocParticle(cap);
      const angle = Math.random() * Math.PI * 2;
      const speed = 180 + Math.random() * 440;
      const maxLife = 0.65 + Math.random() * 0.3;
      p.active = true;
      p.emoji = MILESTONE_EMOJIS[i % MILESTONE_EMOJIS.length];
      p.x = cx;
      p.y = cy;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 120;
      p.gravity = 460;
      p.rot = Math.random() * Math.PI * 2;
      p.vRot = (Math.random() - 0.5) * 9;
      p.size = baseSize * (0.75 + Math.random() * 0.5);
      p.life = maxLife;
      p.maxLife = maxLife;
      p.maxAlpha = 0.94;
    }
  }

  update(dtSec) {
    for (const p of this.pool) {
      if (!p.active) continue;
      p.life -= dtSec;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.vy += p.gravity * dtSec;
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
      p.rot += p.vRot * dtSec;
    }
  }

  render(ctx) {
    if (!this.initialized) return;
    for (const p of this.pool) {
      if (!p.active) continue;
      const sprite = this.sprites.get(p.emoji);
      if (!sprite) continue;
      const t = Math.max(0, p.life / p.maxLife);
      const alpha = Math.min(p.maxAlpha, t * 1.4);
      const scale = 0.72 + 0.34 * Math.sin((1 - t) * Math.PI * 0.7);
      const drawSize = p.size * scale;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.drawImage(sprite, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
      ctx.restore();
    }
  }
}
