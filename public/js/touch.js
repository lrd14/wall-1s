// Thumb controls. Left: a move stick that appears under the thumb. Right: one button per item, and every button is its own aim stick.
//   Shotgun: drag = aim, let go = shoot, slide back to the middle = cancel, quick tap = aim by itself
//   Blueprint: tap once to take it out, then hold = turbo build; swipe around while holding to wall every side
//   Pickaxe: hold
//   Grenade: drag = aim and distance, let go = throw
//   Edit: hold to light up a wall, slide towards another one to choose it, let go to open the section picker
import { SHOTGUN, PICKAXE, BLUEPRINT, clamp } from './sim.js';
import { settings } from './settings.js';

const REACH = 54, DEAD = 14;
export class TouchPad {
  constructor(app) {
    this.app = app; this.I = app.input; this.game = document.getElementById('game'); this.stick = document.getElementById('stick'); this.knob = this.stick.firstElementChild;
    this.bindStick(); this.bindEdit(document.getElementById('tEdit')); document.querySelectorAll('#tc [data-w]').forEach(b => this.bindItem(b, +b.dataset.w));
    for (const [id, f] of [['tLoad', () => app.scene.press('reload')], ['tTurn', () => app.scene.press('rotate')], ['tPause', () => app.pause()], ['edOk', () => app.scene.edit && app.scene.confirmEdit()], ['edReset', () => app.scene.edit && app.scene.sendEdit(app.scene.edit.k, 7)]]) this.press(document.getElementById(id), f);
    this.secs = [...document.querySelectorAll('#edS button')]; this.secs.forEach((b, i) => this.press(b, () => app.scene.toggleSection(i)));
    for (const t of ['gesturestart', 'dblclick']) document.addEventListener(t, e => { if (this.I.on) e.preventDefault(); });
    this.style();
  }
  style() { for (const [k, v] of [['--tx', settings.touchX], ['--ty', settings.touchY]]) document.body.style.setProperty(k, v + 'px'); document.body.style.setProperty('--tz', settings.touchSize / 100); document.body.classList.toggle('swap', settings.swap); }
  press(el, f) { el.addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); if (!this.I.on) return; buzz(8); f(); }, { passive: false }); el.addEventListener('mousedown', e => { e.stopPropagation(); if (this.I.on) f(); }); }
  /** Follow one finger from touchstart to its end, even when it slides off the element. */
  track(el, start, move, end) {
    let id = null;
    el.addEventListener('touchstart', e => { if (!this.I.on) return; e.preventDefault(); this.I.useTouch(); if (id !== null) return; const t = e.changedTouches[0]; if (start(t) !== false) id = t.identifier; }, { passive: false });
    const find = e => [...e.changedTouches].find(t => t.identifier === id);
    el.addEventListener('touchmove', e => { e.preventDefault(); const t = find(e); if (t) move(t); }, { passive: false });
    for (const n of ['touchend', 'touchcancel']) el.addEventListener(n, e => { const t = find(e); if (t) { id = null; end(t, n === 'touchcancel'); } });
  }
  bindStick() {
    let o, t0, far, live; const S = this.stick, base = (x, y) => { S.style.left = x + 'px'; S.style.top = y + 'px'; };
    this.track(this.game, t => {
      const side = t.clientX / innerWidth; live = settings.swap ? side > 0.42 : side < 0.58; t0 = performance.now(); far = 0; o = { x: t.clientX, y: t.clientY };
      if (live) { S.classList.add('on'); base(o.x, o.y); this.I.touch.move = { dx: 0, dy: 0 }; }
    }, t => {
      let dx = t.clientX - o.x, dy = t.clientY - o.y, l = Math.hypot(dx, dy); far = Math.max(far, l); if (!live) return;
      if (l > REACH) { o.x += dx * (1 - REACH / l); o.y += dy * (1 - REACH / l); base(o.x, o.y); dx *= REACH / l; dy *= REACH / l; l = REACH; } // stick trails the thumb
      const p = l < 7 ? 0 : clamp((l - 4) / 26, 0.35, 1); // full speed after a short push
      this.I.touch.move = { dx: l ? dx / l * p : 0, dy: l ? dy / l * p : 0 }; this.knob.style.transform = `translate(${dx * 0.6}px,${dy * 0.6}px)`;
    }, (t, lost) => {
      S.classList.remove('on'); S.style.left = S.style.top = ''; this.knob.style.transform = ''; this.I.touch.move = null;
      if (!lost && far < 10 && performance.now() - t0 < 260) this.app.scene.tap(t.clientX, t.clientY);
    });
  }
  bindItem(el, w) {
    let o, timer; const I = this.I, vars = (x, y) => { el.style.setProperty('--dx', x + 'px'); el.style.setProperty('--dy', y + 'px'); };
    this.track(el, t => { o = { x: t.clientX, y: t.clientY }; el.classList.add('held'); const out = this.app.scene.weapon === w; w === 3 ? this.app.scene.press('nade') : this.app.scene.pick(w); const A = I.touch.act = { w, ang: 0, drag: false, was: false, out }; I.keep = null; buzz(6);
      if (w === BLUEPRINT) { clearTimeout(timer); timer = setTimeout(() => { A.turbo = true; }, out ? 110 : 260); } }, t => {
      const A = I.touch.act; if (!A || A.w !== w) return; const dx = t.clientX - o.x, dy = t.clientY - o.y, l = Math.hypot(dx, dy);
      A.drag = l > (A.was ? DEAD * 0.8 : DEAD); if (A.drag) { A.was = true; A.ang = Math.atan2(dy, dx); A.pull = clamp((l - DEAD) / 60, 0, 1); if (w === BLUEPRINT) A.turbo = true; }
      el.classList.toggle('cancel', A.was && !A.drag && (w === SHOTGUN || w === 3)); const k = Math.min(1, 26 / (l || 1)); vars(dx * k, dy * k);
    }, (t, lost) => {
      const A = I.touch.act; el.classList.remove('held', 'cancel'); vars(0, 0); clearTimeout(timer); if (!A || A.w !== w) return;
      if (w === 3) { const S = this.app.scene; if (lost || A.was && !A.drag) S.aimNade = false; else if (S.aimNade) { S.throwNow(); I.keep = { ...A, until: performance.now() + 300 }; } I.touch.act = null; return; }
      I.touch.act = null;
      if (lost || A.was && !A.drag && w === SHOTGUN) return; // slid back to the middle: changed their mind
      I.keep = { ...A, until: performance.now() + (w === SHOTGUN ? 420 : 260) };
      if (w === PICKAXE) { if (!A.swung) I.latch = true; } else if (w === BLUEPRINT) { if (A.out && !A.turbo) I.latch = true; } // first tap only takes it out; later quick taps place one wall
      else if (!settings.touchHold || !A.was) I.shotUntil = performance.now() + 320; // a shot let go slightly early still fires when the pump is ready
    });
  }
  bindEdit(el) {
    let o; const I = this.I, vars = (x, y) => { el.style.setProperty('--dx', x + 'px'); el.style.setProperty('--dy', y + 'px'); };
    this.track(el, t => { o = { x: t.clientX, y: t.clientY }; I.touch.sel = { ang: null }; el.classList.add('held'); buzz(6); }, t => {
      const S = I.touch.sel; if (!S) return; const dx = t.clientX - o.x, dy = t.clientY - o.y, l = Math.hypot(dx, dy), k = Math.min(1, 16 / (l || 1)); vars(dx * k, dy * k); S.ang = l > DEAD ? Math.atan2(dy, dx) : null;
    }, (t, lost) => { el.classList.remove('held'); vars(0, 0); if (I.touch.sel && !lost) this.app.scene.press('edit'); I.touch.sel = null; });
  }
  /** Once per frame: labels, cooldown and the edit panel. */
  frame(v) {
    const me = v.players[v.me], E = this.app.scene.edit, w = E && v.walls.get(E.k), $ = id => document.getElementById(id), B = document.body;
    B.classList.toggle('editing', !!w); $('tTurn').hidden = me.w !== BLUEPRINT;
    document.querySelectorAll('#tc [data-w]').forEach(b => b.classList.toggle('on', +b.dataset.w === me.w && b.dataset.w !== '3'));
    const n = v.practice ? '∞' : String(me.wood); if ($('tWood').textContent !== n) $('tWood').textContent = n;
    $('tAmmo').textContent = me.am + '/5'; $('tNade').textContent = v.practice ? '∞' : me.gr; $('tNadeB').classList.toggle('dim', !me.gr); $('tLoad').hidden = me.w !== SHOTGUN || me.am >= 5;
    $('tCool').style.height = Math.round(me.cd / 0.8 * 100) + '%'; $('tEdit').classList.toggle('dim', !this.app.scene.canEdit);
    if (w) { $('edS').classList.toggle('up', !!w.o); this.secs.forEach((b, i) => { const on = !!(E.m >> i & 1); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); }
  }
}
export function buzz(ms) { if (settings.buzz) try { navigator.vibrate?.(ms); } catch { /* not allowed here */ } }
