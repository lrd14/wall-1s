// Keyboard and mouse (with optional capture), turned into game actions. Thumb controls live in touch.js and write to this.touch.
import { settings } from './settings.js';

export class Input {
  constructor(el) {
    this.el = el; this.held = new Set(); this.cursor = { x: innerWidth / 2, y: innerHeight / 2 }; this.on = false; this.latch = false;
    this.touch = { move: null, act: null, sel: null }; this.keep = null; this.shotUntil = 0; this.isTouch = matchMedia('(pointer:coarse)').matches; this.handlers = {};
    addEventListener('keydown', e => { if (!this.on || e.target.closest?.('input,select')) return; if (!e.ctrlKey && !e.metaKey && !e.altKey) e.preventDefault(); if (!e.repeat) this.press(e.code); });
    addEventListener('keyup', e => this.release(e.code));
    el.addEventListener('mousedown', e => { if (!this.on) return; e.preventDefault(); this.capture(); this.press('Mouse' + e.button); });
    addEventListener('mouseup', e => this.release('Mouse' + e.button));
    addEventListener('mousemove', e => {
      if (document.pointerLockElement === el) {
        const k = settings.sens / 100;
        this.cursor.x = Math.max(0, Math.min(innerWidth, this.cursor.x + e.movementX * k)); this.cursor.y = Math.max(0, Math.min(innerHeight, this.cursor.y + e.movementY * k));
      } else { this.cursor.x = e.clientX; this.cursor.y = e.clientY; }
    });
    addEventListener('contextmenu', e => { if (this.on) e.preventDefault(); });
    addEventListener('blur', () => { this.clear(); if (this.on) this.handlers.blur?.(); });
    document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && this.on && !this.dropping) this.handlers.pause?.(); this.dropping = false; });
  }
  capture() { if (this.isTouch || !settings.capture || document.pointerLockElement) return; try { this.el.requestPointerLock()?.catch?.(() => {}); } catch { /* frame says no: plain mouse still works */ } }
  start() { this.on = true; this.clear(); this.capture(); }
  stop() { this.on = false; this.clear(); if (document.pointerLockElement) { this.dropping = true; document.exitPointerLock(); } }
  clear() { this.held.clear(); this.latch = false; this.touch.move = this.touch.act = this.touch.sel = this.keep = null; this.shotUntil = 0; }
  action(code) { for (const k in settings.binds) if (settings.binds[k] === code) return k; }
  press(code) { const a = this.action(code); if (a) { this.held.add(a); if (a === 'fire') this.latch = true; } this.handlers.press?.(a, code); }
  release(code) { const a = this.action(code); if (a) { this.held.delete(a); if (this.on) this.handlers.release?.(a); } }
  axis() {
    if (this.touch.move) return { x: this.touch.move.dx, y: this.touch.move.dy };
    const h = k => this.held.has(k) ? 1 : 0; return { x: h('right') - h('left'), y: h('down') - h('up') };
  }
  /** ready: the shotgun could fire right now */
  takeFire(ready) {
    const A = this.touch.act; let f = this.held.has('fire') || this.latch; this.latch = false;
    if (this.shotUntil > performance.now()) { f = true; if (ready) this.shotUntil = 0; }
    if (A && (A.w === 1 || A.turbo || A.w === 0 && settings.touchHold && A.drag)) { f = true; A.swung = true; }
    return f;
  }
  useTouch() { if (this.isTouch) return; this.isTouch = true; if (this.on) document.body.classList.add('touch'); }
}
