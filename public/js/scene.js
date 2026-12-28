// Draws a session and turns raw input into game inputs.
import {
  TILE, W, H, RULES, SHOTGUN, PICKAXE, BLUEPRINT, STONE, clamp, angDiff, buildTarget, placeError, editTarget, castWalls, castCircle, pelletPattern, wallRects, wallCenter, wallDist, slotInMap, handPos, aimAt, stormGap,
} from './sim.js';
import * as Art from './art.js';
import { settings, keyName } from './settings.js';
import { play } from './audio.js';
import { buzz } from './touch.js';

const FX = 5000;
const EW = 10; // width of the edit boxes drawn over a wall: a little more than the wall itself (6)
const VIEW = [TILE * 5, TILE * 5 * 9 / 16]; // world pixels seen in a match on a 16:9 screen

export class Arena extends Phaser.Scene {
  constructor(app) { super('arena'); this.app = app; }

  create() {
    const T = this.textures, add = (k, c) => T.addCanvas(k, c), put = (k, x, y, d, sc) => this.add.image(x, y, k).setOrigin(0).setDepth(d).setScale(sc);
    Art.ALL_SKINS.forEach((_, i) => { for (let f = 0; f < 3; f++) add(`c${i}f${f}`, Art.charArt(i, f)); });
    for (const n of ['shotgun', 'pump', 'pickaxe', 'blueprint', 'nade']) add(n, Art.itemArt(n));
    add('shadow', Art.shadowArt());
    for (let i = 0; i < 3; i++) { add('flash' + i, Art.flashArt(i)); add('cur' + i, Art.cursorArt(i)); }
    for (let i = 0; i < 6; i++) { add('boom' + i, Art.boomArt(i)); add('fire' + i, Art.boomArt(i, true)); }
    for (const [k, col] of [['digW', '#ffffff'], ['digY', '#ffd23e'], ['digR', '#ff6a6a']]) { const t = add(k, Art.digitsArt(col)); for (let i = 0; i < 10; i++) t.add(i, 0, i * Art.DW * Art.RES, 0, Art.DW * Art.RES, Art.DH * Art.RES); }
    for (let i = 0; i < 3; i++) for (let d = 0; d < 3; d++) for (let t = 0; t < 3; t++) add(`w0${i}${d}${t}`, Art.wallArt(i, d, t));
    add('grass', Art.grassArt()); for (let y = -Art.PAD; y < H + Art.PAD; y += Art.GRASS) for (let x = -Art.PAD; x < W + Art.PAD; x += Art.GRASS) if (x < 0 || y < 0 || x + Art.GRASS > W || y + Art.GRASS > H) put('grass', x, y, -100, 1 / 5);
    for (const k of Art.PROP_KINDS) add('p_' + k, Art.propArt(k));
    for (const o of Art.propSpots()) this.add.image(o.x, o.y, 'p_' + o.k).setScale(1 / 6).setRotation(o.k === 'tree' ? 0 : o.a).setDepth(-90);
    for (let i = 0; i < 4; i++) add('floor' + i, Art.floorArt(i));
    const kerb = this.add.graphics().setDepth(-85); for (const [o, w, col, al] of [[1, 11, 0x000000, 0.45], [-4, 9, 0x120c10, 1], [-4.2, 5.6, 0x8a5b3e, 1], [-5.9, 2, 0xa9734d, 1]]) kerb.lineStyle(w, col, al).strokeRect(o, o, W - o * 2 + (o > 0 ? 8 : 0), H - o * 2 + (o > 0 ? 8 : 0));
    for (let y = 0; y < H / TILE; y++) for (let x = 0; x < W / TILE; x++) put('floor' + (x * 7 + y * 5 + x * y) % 4, x * TILE, y * TILE, -80, 1 / Art.RES);
    for (let i = 0; i < 2; i++) { add('pad' + i, Art.padArt(i)); this.add.image(i ? W - TILE * 1.5 : TILE * 1.5, H / 2, 'pad' + i).setScale(1 / Art.RES).setDepth(-70); }
    this.gStorm = this.add.graphics().setDepth(FX - 10); this.gFloor = this.add.graphics().setDepth(-50); this.gBars = this.add.graphics().setDepth(FX + 5); this.gFx = this.add.graphics().setDepth(FX); this.gEdit = this.add.graphics().setDepth(FX + 2);
    this.ghost = [0, 1, 2].map(() => this.unit('w0000').setVisible(false));
    this.cur = this.unit('cur0').setDepth(FX + 50).setVisible(false);
    const txt = (size, d) => this.add.text(0, 0, '', { fontFamily: 'Montserrat, Arial', fontStyle: '800', fontSize: '48px', color: '#ffffff', stroke: '#0d0910', strokeThickness: size }).setOrigin(0.5).setDepth(d);
    this.keyCap = this.add.graphics().setDepth(FX + 6); this.keyT = txt(0, FX + 7).setScale(5.4 / 48); this.nameT = txt(10, FX + 6).setScale(4.4 / 48);
    this.wallS = new Map(); this.avatars = []; this.parts = []; this.shots = []; this.nums = []; this.sprites = [];
    this.acc = 0; this.shake = 0; this.cam = { x: W / 2, y: H / 2 }; this.edit = null; this.weapon = 0; this.flip = false; this.lastEdit = null;
    this.input.enabled = false;
    this.fit(); addEventListener('resize', () => this.fit());
    this.app.ready(this);
  }
  /** An image drawn at its true world size. */
  unit(key) { return this.add.image(0, 0, key).setScale(1 / Art.RES); }
  /** In a match a 16:9 screen shows 5 tiles across; menus show more. */
  fit() {
    const d = devicePixelRatio || 1, w = Math.max(200, innerWidth * d), h = Math.max(200, innerHeight * d), [vw, vh] = this.app.playing ? VIEW : [640, 360];
    let z = Math.sqrt(w * h / (vw * vh)); if (this.app.playing) z = Math.min(z, w / (TILE * 4), h / (TILE * 2.45)); // narrow phones still see enough
    const p = Math.max(1, Math.sqrt(w * h / (this.app.input.isTouch ? 1.6e6 : 4.2e6))) * (this.soft ||= 1); // very dense screens draw a little softer, to stay fast
    this.k = z / d; this.q = z / p; this.bw = w / z; this.bh = h / z;
    this.scale.setZoom(p / d); this.scale.resize(Math.ceil(w / p), Math.ceil(h / p));
    this.cameras.main.setSize(Math.ceil(w / p), Math.ceil(h / p)).setOrigin(0).setZoom(this.q).setRoundPixels(false); this.jump = true;
  }
  /** Snap to the real screen grid: edges stay crisp. */
  px(v) { return Math.round(v * this.q) / this.q; }
  setSession(s) {
    this.s = s; this.fit(); this.clearFx(); this.edit = null; this.weapon = 0; this.flip = false; this.acc = 0; this.round = null; this.lastEdit = null;
    for (const v of this.wallS.values()) v.forEach(i => i.destroy()); this.wallS.clear();
    this.avatars.forEach(a => a && Object.values(a.o).forEach(o => o.destroy())); this.avatars = [];
  }
  clearFx() { this.nades?.forEach(n => n.img.destroy()); this.nades = []; this.parts = []; this.shots = []; this.nums.forEach(n => n.img.forEach(i => i.destroy())); this.nums = []; this.sprites.forEach(s => s.img.destroy()); this.sprites = []; }

  // ------------------------------------------------------------ input -> actions
  cursorWorld() { const c = this.app.input.cursor; return { x: this.cameras.main.scrollX + c.x / this.k, y: this.cameras.main.scrollY + c.y / this.k }; }
  press(a, code) {
    const v = this.v; if (!v || !this.app.playing) return;
    const me = v.players[v.me];
    if (a === 'pause') return this.app.pause();
    if (v.phase === 'over' || me.dead) return;
    if (this.edit) {
      if (a === 'fire') return this.dragEdit(true);
      if (a === 'edit' || a === 'confirm') return this.confirmEdit();
      if (a === 'aim' || a === 'reset') return this.sendEdit(this.edit.k, 7);
      const n = ['Digit1', 'Digit2', 'Digit3'].indexOf(code); if (n >= 0) { this.flipSection(n); return; }
    }
    if (a === 'reload') { this.wantReload = true; if (this.weapon !== SHOTGUN) this.weapon = SHOTGUN; return; }
    if (a === 'nade') { if (me.gr > 0) { this.edit = null; this.aimNade = true; } else { play('bad'); this.app.hint('No grenades left'); } return; }
    const pick = { shotgun: SHOTGUN, pickaxe: PICKAXE, blueprint: BLUEPRINT }[a];
    if (pick !== undefined) { this.edit = null; this.weapon = pick; }
    else if (a === 'aim' && this.weapon !== SHOTGUN) this.weapon = BLUEPRINT;
    else if (a === 'rotate') { this.flip = !this.flip; play('tick'); if (this.weapon !== BLUEPRINT) this.weapon = BLUEPRINT; }
    else if (a === 'reset') { const w = editTarget(v.walls, me, this.aim, v.me); if (w && w.m !== 7) this.sendEdit(w.k, 7); }
    else if (a === 'edit') {
      const w = this.editable(v, me);
      if (w && v.phase === 'play') { this.edit = { k: w.k, m: w.m, t: performance.now() }; play('switch'); } else { play('bad'); this.app.hint('No wall of yours in reach'); }
    }
  }
  /** How far the grenade goes: to the crosshair, or as far as the thumb pulled. */
  nadeDist() { const I = this.app.input, me = this.v.players[this.v.me], A = I.touch.act; if (I.isTouch) return A?.w === 3 ? (A.was ? 30 + A.pull * (RULES.nadeRange - 30) : 100) : this.lastPull || 100; const c = this.cursorWorld(); return clamp(Math.hypot(c.x - me.x, c.y - me.y), 24, RULES.nadeRange); }
  throwNow() { if (this.v) { this.nadeOut = this.nadeDist(); this.aimNade = false; } }
  release(a) { if (a === 'nade' && this.aimNade) this.throwNow(); if (a === 'fire' && this.edit) { this.edit.drag = null; if (this.edit.touched && settings.releaseConfirm) this.confirmEdit(); } }
  section(pt) { const w = this.v.walls.get(this.edit.k); if (!w) return 0; const at = w.o ? pt.y - w.y * TILE : pt.x - w.x * TILE; return clamp(Math.floor(at / (TILE / 3)), 0, 2); }
  dragEdit(first, pt) {
    const E = this.edit, i = this.section(pt || this.cursorWorld()), on = E.m >> i & 1;
    if (first) E.drag = on ? 0 : 1;
    if (E.drag === null || E.drag === undefined || on === E.drag) return;
    if (this.flipSection(i)) E.touched = true;
  }
  /** The wall the edit key would open. On touch: simply the closest one, no aiming needed. */
  editable(v, me) {
    if (!this.app.input.isTouch) return editTarget(v.walls, me, this.aim, v.me);
    const ang = this.app.input.touch.sel?.ang; let best = null, bd = 1e9;
    if (ang !== null && ang !== undefined) { // thumb slid off the edit button: the wall in that direction, judged by its closest point so corners work
      for (const w of v.walls.values()) if (w.own === v.me && wallDist(w, me.x, me.y) < RULES.editReach) { const X = w.x * TILE, Y = w.y * TILE, nx = w.o ? X : clamp(me.x, X, X + TILE), ny = w.o ? clamp(me.y, Y, Y + TILE) : Y, a = Math.abs(angDiff(Math.atan2(ny - me.y, nx - me.x), ang)), s = a * 100 + wallDist(w, me.x, me.y) * 0.5; if (a < 1.2 && s < bd) { bd = s; best = w; } }
      if (best) return best;
    }
    bd = RULES.editReach; for (const w of v.walls.values()) if (w.own === v.me) { const d = wallDist(w, me.x, me.y); if (d < bd) { bd = d; best = w; } } return best;
  }
  pick(w) { if (this.edit) this.edit = null; this.weapon = w; }
  /** Switch one section. The last one left cannot be taken out, so an empty wall is never selectable. */
  flipSection(i) { const m = this.edit.m ^ 1 << i; if (!m) { play('bad'); this.app.hint('One part must stay'); return false; } this.edit.m = m; play('tick'); return true; }
  toggleSection(i) { if (this.edit && this.flipSection(i) && settings.releaseConfirm) this.confirmEdit(); }
  tap(sx, sy) { // touch: tap your wall to edit it, tap a section to switch it
    const v = this.v; if (!v || !this.app.playing || v.phase !== 'play') return;
    const x = this.cameras.main.scrollX + sx / this.k, y = this.cameras.main.scrollY + sy / this.k, me = v.players[v.me], near = w => w && wallDist(w, x, y) < 15;
    if (this.edit && near(v.walls.get(this.edit.k))) return this.toggleSection(this.section({ x, y }));
    for (const w of v.walls.values()) if (w.own === v.me && near(w) && wallDist(w, me.x, me.y) < RULES.editReach) { this.edit = { k: w.k, m: w.m, t: performance.now() }; play('switch'); return; }
  }
  /** Where a thumb player is aiming: the dragged direction, or by itself after a tap. */
  touchAim(v, me) {
    const I = this.app.input, now = performance.now(), A = I.touch.act || (I.keep && I.keep.until > now ? I.keep : null), mv = I.touch.move;
    const foes = v.players.filter(p => p.id !== v.me && !p.dead && Math.abs(p.x - me.x) < this.bw * 0.62 && Math.abs(p.y - me.y) < this.bh * 0.62).sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y));
    const at = p => aimAt(me, p.x, p.y, v.walls), face = mv && Math.hypot(mv.dx, mv.dy) > 0.1 ? Math.atan2(mv.dy, mv.dx) : this.aim ?? me.a;
    if ((A ? A.w : this.weapon) === BLUEPRINT) { // thumbs build straight: up, down, left or right of the tile you stand on
      const a = A && A.was ? A.ang : face; if (this.quad === undefined || Math.abs(angDiff(a, this.quad)) > 0.95) this.quad = Math.round(a / (Math.PI / 2)) * Math.PI / 2; return this.quad;
    }
    if (!A) return face;
    if (A.w === 3 && !A.was) return foes[0] ? Math.atan2(foes[0].y - me.y, foes[0].x - me.x) : face;
    if (A.was) {
      if (A.w !== SHOTGUN) return A.ang;
      if (settings.assist) for (const p of foes) if (Math.abs(angDiff(Math.atan2(p.y - me.y, p.x - me.x), A.ang)) < 0.16) return at(p); // gentle pull onto a rival you nearly point at
      return aimAt(me, me.x + Math.cos(A.ang) * 150, me.y + Math.sin(A.ang) * 150, v.walls);
    }
    if (A.w === SHOTGUN) return foes[0] ? at(foes[0]) : face;
    if (A.w === PICKAXE) { // nearest standing piece of wall
      let best = null, bd = 60; for (const w of v.walls.values()) for (const r of wallRects(w)) { const x = clamp(me.x, r.x0, r.x1), y = clamp(me.y, r.y0, r.y1), d = Math.hypot(x - me.x, y - me.y) + (w.own === v.me ? 12 : 0); if (d < bd && d > 0.1) { bd = d; best = Math.atan2(y - me.y, x - me.x); } }
      if (best !== null) return best;
    }
    return face;
  }
  confirmEdit() { const E = this.edit; this.sendEdit(E.k, E.m); }
  sendEdit(k, m) { this.pendingEdit = [k, m]; if (this.edit) this.lastEdit = (performance.now() - this.edit.t) / 1000; this.edit = null; const I = this.app.input; I.held.delete('fire'); I.latch = false; }

  sample() {
    const I = this.app.input, ax = this.app.playing ? I.axis() : { x: 0, y: 0 }, v = this.v, me = v && v.players[v.me];
    if (me) {
      if (I.isTouch) this.aim = this.touchAim(v, me);
      else { const c = this.cursorWorld(); this.aim = this.weapon === SHOTGUN && !this.edit && !this.aimNade && !this.nadeOut ? aimAt(me, c.x, c.y, v.walls) : Math.atan2(c.y - me.y, c.x - me.x); }
    }
    let fire = this.app.playing && I.takeFire(me && me.cd <= 0);
    if (this.edit) { if (fire && !I.isTouch) this.dragEdit(false); fire = false; }
    if (this.aimNade) fire = false;
    const inp = { mx: ax.x, my: ax.y, a: this.aim || 0, fire, ads: I.held.has('aim') && this.weapon === SHOTGUN, flip: this.flip, w: this.weapon, edit: this.pendingEdit || null, rel: !!this.wantReload, g: this.nadeOut || 0 };
    this.pendingEdit = null; this.wantReload = false; this.nadeOut = 0; return inp;
  }

  // ------------------------------------------------------------ frame
  update() {
    if (!this.s) return;
    const now = performance.now(), dt = Math.min(0.25, (now - (this.clock || now)) / 1000); this.clock = now; // true time, so slow devices never play in slow motion
    this.pace(dt); this.acc += dt;
    while (this.acc >= 1 / 60) { this.acc -= 1 / 60; this.s.step(this.sample()); }
    const v = this.v = this.s.view(this.acc * 60);
    if (!v) { this.app.frame(null); return; }
    if (this.round !== v.round + ':' + v.matchNo) { this.round = v.round + ':' + v.matchNo; this.clearFx(); this.jump = true; this.aimNade = false; this.nadeOut = 0; this.wantReload = false; this.edit = null; this.weapon = 0; this.flip = false; this.aim = undefined; }
    for (const e of this.s.drain()) this.event(e, v);
    if (this.edit && (!v.walls.has(this.edit.k) || v.phase !== 'play' || wallDist(v.walls.get(this.edit.k), v.players[v.me].x, v.players[v.me].y) > RULES.editReach + 8)) this.edit = null;
    this.gFx.clear(); this.gBars.clear(); this.gFloor.clear(); this.gEdit.clear();
    this.drawCamera(v, dt); this.drawWalls(v); v.players.forEach((p, i) => this.drawPlayer(v, p, i, dt));
    this.drawTools(v); this.drawFx(v, dt); this.drawStorm(v); this.app.frame(v);
  }
  /** If a device cannot hold 45 frames a second, draw a little softer until it can. */
  pace(dt) {
    if (dt > 0.2 || document.hidden) { this.slow = 0; return; }
    this.avg = (this.avg || 0.016) * 0.96 + dt * 0.04; this.slow = this.avg > 1 / 45 ? (this.slow || 0) + dt : 0;
    if (this.slow > 1.5 && this.soft < 2.2) { this.soft *= 1.25; this.slow = 0; this.avg = 0.016; this.fit(); this.jump = false; }
  }
  drawCamera(v, dt) {
    const me = v.players[v.me], I = this.app.input, ease = r => this.jump ? 1 : 1 - Math.exp(-dt * r);
    if (this.app.playing) { // locked to the player; only the look-ahead towards the crosshair is eased
      const lead = I.held.has('aim') && this.weapon === SHOTGUN ? 0.6 : 0.34, a = this.aim || 0; // looking further away moves the view
      const T = I.touch.act, tl = T && T.was && T.w === SHOTGUN ? 42 : 0, port = I.isTouch && this.bh > this.bw ? this.bh * 0.1 : 0; // portrait: keep the fight above the thumbs
      const lx = I.isTouch ? Math.cos(a) * tl : (I.cursor.x / this.k - this.bw / 2) * lead, ly = I.isTouch ? Math.sin(a) * tl + port : (I.cursor.y / this.k - this.bh / 2) * lead, k = ease(I.isTouch ? 7 : 14);
      this.lead ||= { x: 0, y: 0 }; this.lead.x += (lx - this.lead.x) * k; this.lead.y += (ly - this.lead.y) * k;
      this.cam.x = me.x + this.lead.x; this.cam.y = me.y + this.lead.y;
    } else {
      const [a, b] = v.players, k = ease(2); this.cam.x += ((a.x + b.x) / 2 - (innerWidth > 760 ? this.bw * 0.12 : 0) - this.cam.x) * k; this.cam.y += ((a.y + b.y) / 2 - this.cam.y) * k;
    }
    this.jump = false;
    this.shake = Math.max(0, this.shake - dt * 22); const s = settings.shake ? this.shake * 0.5 : 0;
    // keep the small arena framed, with room for the HUD; centre it when everything fits
    const fit = (c, view, size, pad) => view >= size + pad * 2 ? (size - view) / 2 : clamp(c - view / 2, -pad, size + pad - view);
    const x = this.app.playing ? fit(this.cam.x, this.bw, W, 20) : this.cam.x - this.bw / 2, y = this.app.playing ? fit(this.cam.y, this.bh, H, Math.max(16, 96 / this.k)) : this.cam.y - this.bh / 2;
    this.cameras.main.setScroll(this.px(x + (Math.random() - 0.5) * s), this.px(y + (Math.random() - 0.5) * s));
  }

  placeSection(img, w, i, grow = 0) { // grow > 0 while a new wall drops in from above
    const s = TILE / 3, k = 1 + grow, d = (i - 1) * s * k, mx = (w.x + (w.o ? 0 : 0.5)) * TILE, my = (w.y + (w.o ? 0.5 : 0)) * TILE;
    return img.setOrigin(0.5).setScale(k / Art.RES).setRotation(w.o ? Math.PI / 2 : 0).setPosition(w.o ? mx : mx + d, w.o ? my + d : my).setDepth(20);
  }
  drawWalls(v) {
    const now = performance.now();
    for (const [k, imgs] of this.wallS) if (!v.walls.has(k)) { imgs.forEach(i => i.destroy()); this.wallS.delete(k); }
    for (const w of v.walls.values()) {
      let im = this.wallS.get(w.k);
      if (!im) { im = [0, 1, 2].map(() => this.unit('w0000')); im.t = this.fresh?.has(w.k) ? now : 0; im.hit = 0; this.wallS.set(w.k, im); }
      const age = (now - im.t) / 1000, up = age < 0.16 ? age / 0.16 : 1, team = w.own === STONE ? 2 : v.practice ? 0 : w.own, jolt = Math.max(0, 1 - (now - im.hit) / 120);
      const ed = this.edit?.k === w.k;
      for (let i = 0; i < 3; i++) {
        const on = w.m >> i & 1; im[i].setVisible(!!on); 
        const X = w.x * TILE, Y = w.y * TILE, s = TILE / 3, g = this.gFloor;
        if (!on && team === 2) continue; // built-in doorway
        if (!on) { // removed section: leave a dashed line on the ground
          g.fillStyle(0xe8c9a4, 0.55); for (let q = 2; q < s; q += 6) w.o ? g.fillRect(X - 0.5, Y + i * s + q, 1, 3) : g.fillRect(X + i * s + q, Y - 0.5, 3, 1); continue;
        }
        g.fillStyle(0x070408, 0.62); w.o ? g.fillRect(X + 2, Y + i * s + 2, 6, s) : g.fillRect(X + i * s + 2, Y + 2, s, 6);
        im[i].setTexture(`w0${i}${team === 2 ? clamp(3 - Math.ceil(w.hp / 2), 0, 2) : clamp(3 - w.hp, 0, 2)}${team}`);
        this.placeSection(im[i], w, i, (1 - up) * 0.4);
        if (jolt) im[i].x += Math.round((Math.random() - 0.5) * 4 * jolt);
        im[i].setAlpha(ed ? 0.35 : up < 1 ? 0.6 + up * 0.4 : 1); up < 0.6 ? im[i].setTintFill(up < 0.3 ? 0xffffff : 0xffe9a8) : im[i].clearTint();
      }
    }
    this.fresh = null;
  }

  drawPlayer(v, p, i, dt) {
    let a = this.avatars[i];
    if (!a) {
      const im = (t, d) => this.unit(t).setDepth(d);
      a = this.avatars[i] = { o: { sh: im('shadow', -40).setAlpha(0.7), item: im('shotgun', 11.5), pump: im('pump', 11.6), body: im('c0f0', 11) }, walk: 0, px: p.x, py: p.y, shotT: 9, swT: 9, swapT: 9, hurt: 9, hp: p.hp, step: 0 };
    }
    const o = a.o, sp = Math.hypot(p.x - a.px, p.y - a.py) / Math.max(dt, 1e-3); a.px = p.x; a.py = p.y;
    a.shotT += dt; a.swT += dt; a.swapT += dt; a.hurt += dt; a.hp += (p.hp - a.hp) * Math.min(1, dt * 9);
    const vis = !p.dead; Object.values(o).forEach(x => x.setVisible(vis)); if (!vis) return;
    const moving = sp > 25 && sp < 900, isMe = i === v.me && this.app.playing, ang = isMe && this.aim !== undefined ? this.aim : p.a;
    if (moving) { a.walk += dt * sp / 15; const st = Math.floor(a.walk) % 2; if (st !== a.step) { a.step = st; if (!p.dummy) { this.puff(p.x, p.y, 1, [0xa57a5c, 0x8a6248]); play('step', isMe ? 1 : this.near(p) * 0.6); } } } else a.walk = 0;
    const cx = Math.cos(ang), sy = Math.sin(ang), fr = moving ? [1, 0, 2, 0][Math.floor(a.walk * 2) % 4] : 0, X = this.px(p.x), Y = this.px(p.y);
    o.sh.setPosition(X + 2.5, Y + 3);
    o.body.setTexture(`c${Math.min(p.skin, 6)}f${fr}`).setRotation(ang).setPosition(X, Y);
    a.hurt < 0.09 ? o.body.setTintFill(0xffffff) : a.hurt < 0.18 ? o.body.setTint(0xff8a80) : o.body.clearTint();
    // held item
    const swap = a.swapT < 0.12 ? 1 - a.swapT / 0.12 : 0, put = (img, key, fwd, side, r) => img.setTexture(key).setRotation(r).setPosition(this.px(p.x + cx * fwd - sy * side), this.px(p.y + sy * fwd + cx * side));
    o.item.setVisible(!p.dummy); o.pump.setVisible(false);
    if (p.w === SHOTGUN) {
      const hp = handPos(p, ang, v.walls), wall = castWalls(v.walls, hp.x, hp.y, cx * 24, sy * 24), tuck = wall ? Math.min(12, (1 - wall.t) * 24) : 0; // pull the barrel back at a wall
      const load = p.rl > 0 ? Math.sin((1 - p.rl / RULES.shellTime) * Math.PI) : 0; // shell going in: gun dips
      const rec = a.shotT < 0.16 ? (1 - a.shotT / 0.16) * 5 : 0, r = ang - swap * 1.2 + load * 0.35, base = 3 - rec - tuck - swap * 5, pt = a.shotT, slide = pt > 0.3 && pt < 0.62 ? Math.sin((pt - 0.3) / 0.32 * Math.PI) * 5 : 0; // pump action = reload
      put(o.item, 'shotgun', base, hp.d, r); if (!p.dummy && !swap) o.pump.setVisible(true).setRotation(r).setPosition(o.item.x + Math.cos(r) * (11 - slide), o.item.y + Math.sin(r) * (11 - slide));
      if (a.shotT > 0.36 && !a.shell) { a.shell = 1; for (const [c, z] of [[0xe8483f, 2], [0xffd84a, 1]]) this.part(p.x + cx * 9, p.y + sy * 9, -sy * 85 - cx * 12, cx * 85 - sy * 12, 0.8, c, z); }
    } else if (p.w === PICKAXE) {
      const t = a.swT / RULES.swingTime, sw = t < 1 ? (t < 0.3 ? -1.1 + t / 0.3 * 2.2 : 1.1 - (t - 0.3) / 0.7 * 2.0) : -0.9, r = ang + sw - swap;
      o.item.setTexture('pickaxe').setRotation(r).setPosition(this.px(p.x + cx * 7 - sy * 3 + Math.cos(r) * 2), this.px(p.y + sy * 7 + cx * 3 + Math.sin(r) * 2));
      if (t < 0.34) { for (let n = 0; n < 4; n++) { this.gFx.lineStyle(2.2 - n * 0.5, 0xffffff, 0.7 - n * 0.16); this.gFx.beginPath(); this.gFx.arc(p.x + cx * 7 - sy * 3, p.y + sy * 7 + cx * 3, 17, r - (n + 1) * 0.28, r - n * 0.28); this.gFx.strokePath(); } }
    } else put(o.item, 'blueprint', 11 - swap * 5, 0, ang);
    const g = this.gBars, bar = (y, w, h, f, col, ghost) => { g.fillStyle(0xffffff, 0.95).fillRoundedRect(X - w / 2 - 1, y - 1, w + 2, h + 2, 1.5).fillStyle(0x120d12, 1).fillRoundedRect(X - w / 2 - 0.4, y - 0.4, w + 0.8, h + 0.8, 1); if (ghost > f) g.fillStyle(0xffffff, 0.8).fillRect(X - w / 2, y, w * ghost, h); if (f > 0) g.fillStyle(col, 1).fillRect(X - w / 2, y, w * f, h); };
    if (p.rl > 0 && i === v.me) { const w = 4; for (let q = 0; q < RULES.shells; q++) { const x = X - 11 + q * 4.6, f = q < p.am ? 1 : q === p.am ? 1 - p.rl / RULES.shellTime : 0; g.fillStyle(0x120d12, 0.85).fillRoundedRect(x - 0.4, Y + 13.6, w + 0.4, 3, 0.8); if (f) g.fillStyle(f === 1 ? 0xffffff : 0xffd23e, 1).fillRoundedRect(x, Y + 14, (w - 0.4) * f, 2.2, 0.6); } }
    bar(Y - 18, 22, 2.6, p.hp / 200, i === v.me ? 0x4cd964 : v.practice ? 0xffb52e : 0xff4655, a.hp / 200);
    if (i !== v.me && !p.dummy && this.app.playing) this.nameT.setText('Rival').setPosition(X, Y - 23.5).setVisible(true);
  }

  drawTools(v) {
    this.keyCap.clear(); this.keyT.setVisible(false); if (!this.app.playing || v.practice || v.players[1 - v.me].dead) this.nameT.setVisible(false);
    if (!this.app.input.touch.sel) this.selK = null;
    const me = v.players[v.me], on = this.app.playing && !me.dead && v.phase !== 'over', now = performance.now(), touch = this.app.input.isTouch;
    this.ghost.forEach(g => g.setVisible(false)); this.cur.setVisible(on && !this.app.paused && !touch);
    if (!on) return;
    if (touch) this.drawAim(v, me); this.canEdit = !!this.editable(v, me);
    const c = touch ? { x: me.x + Math.cos(this.aim || 0) * 58, y: me.y + Math.sin(this.aim || 0) * 58 } : this.cursorWorld();
    this.cur.setTexture('cur' + (this.edit ? 2 : this.weapon)).setPosition(this.px(c.x), this.px(c.y));
    const t = buildTarget(me, this.aim || 0, this.flip), err = placeError(v.walls, v.players.filter(p => !p.dead), me, t, v.practice);
    if (this.weapon === BLUEPRINT && !this.edit && v.phase === 'play' && !(touch && err === 'taken')) { // thumbs: no red ghost on walls that already stand
      const pulse = 0.55 + Math.sin(now / 110) * 0.15;
      if (slotInMap(t.o, t.x, t.y) || err === 'edge') this.ghost.forEach((g, i) => { g.setTexture(`w0${i}00`).setVisible(true).setAlpha(pulse).setTint(err ? 0xff3b4e : 0x4dff7c); this.placeSection(g, t, i); g.setDepth(21); });
      const G = this.gFloor, X = t.x * TILE, Y = t.y * TILE; G.fillStyle(err ? 0xff3b4e : 0x9dffb4, 0.9); t.o ? G.fillRect(X - 1, Y, 2, TILE) : G.fillRect(X, Y - 1, TILE, 2);
      this.buildErr = err;
    } else this.buildErr = '';
    const fw = v.foeEdit && v.phase === 'play' && v.walls.get(v.foeEdit.k);
    if (fw) for (let i = 0; i < 3; i++) { // the bot is editing: show its picks in red
      const g = this.gEdit, s = TILE / 3, x = fw.x * TILE + (fw.o ? -EW / 2 : i * s) + 0.6, y = fw.y * TILE + (fw.o ? i * s : -EW / 2) + 0.6, w = (fw.o ? EW : s) - 1.2, h = (fw.o ? s : EW) - 1.2, keep = v.foeEdit.m >> i & 1;
      g.fillStyle(keep ? 0xff4655 : 0x120d12, keep ? 0.45 : 0.6).fillRoundedRect(x, y, w, h, 1.4).lineStyle(0.8, 0xffffff, 0.9).strokeRoundedRect(x, y, w, h, 1.4);
    }
    const near = !this.edit && v.phase === 'play' ? null : v.walls.get(this.edit?.k);
    if (near) {
      const g = this.gEdit, s = TILE / 3, X = near.x * TILE, Y = near.y * TILE, hov = touch ? -1 : this.section(c);
      for (let i = 0; i < 3; i++) {
        const x = near.o ? X - EW / 2 : X + i * s, y = near.o ? Y + i * s : Y - EW / 2, w = near.o ? EW : s, h = near.o ? s : EW, keep = this.edit.m >> i & 1;
        g.fillStyle(keep ? 0x38a1ff : 0x120d12, keep ? 0.7 : 0.55).fillRoundedRect(x + 0.6, y + 0.6, w - 1.2, h - 1.2, 1.4);
        if (!keep) g.lineStyle(1.1, 0xff4655, 1).lineBetween(x + w / 2 - 2.4, y + h / 2 - 2.4, x + w / 2 + 2.4, y + h / 2 + 2.4).lineBetween(x + w / 2 + 2.4, y + h / 2 - 2.4, x + w / 2 - 2.4, y + h / 2 + 2.4);
        g.lineStyle(i === hov ? 1.5 : 0.8, i === hov ? 0xffd23e : 0xffffff, 1).strokeRoundedRect(x + 0.6, y + 0.6, w - 1.2, h - 1.2, 1.4);
      }
    } else { // brackets on the wall that the edit key would grab
      const w = this.editable(v, me), sel = touch && this.app.input.touch.sel;
      if (sel && w && v.phase === 'play') { // edit button held: light up the wall that will open
        if (this.selK !== w.k) { this.selK = w.k; play('tick'); buzz(8); }
        const g = this.gEdit, X = w.x * TILE, Y = w.y * TILE, x = w.o ? X - EW / 2 : X, y = w.o ? Y : Y - EW / 2, ww = w.o ? EW : TILE, hh = w.o ? TILE : EW;
        g.fillStyle(0xffd23e, 0.45 + Math.sin(now / 90) * 0.15).fillRoundedRect(x, y, ww, hh, 1.6).lineStyle(1, 0xffffff, 1).strokeRoundedRect(x, y, ww, hh, 1.6);
      } else if (w && wallDist(w, me.x, me.y) < 60 && v.phase === 'play') { // thin outline, plus a floating key on keyboards
        const q = wallCenter(w), hw = w.o ? 4.4 : 27.6, hh = w.o ? 27.6 : 4.4; this.gEdit.lineStyle(0.8, 0xffffff, 0.75).strokeRoundedRect(q.x - hw, q.y - hh, hw * 2, hh * 2, 1.4);
        if (!touch) { const x = q.x + (w.o ? Math.sign(q.x - me.x) * 11 : 0), y = q.y + (w.o ? 0 : Math.sign(q.y - me.y) * 11); this.keyCap.fillStyle(0xffffff, 1).fillRoundedRect(x - 5, y - 5, 10, 10, 2).fillStyle(0x120d12, 1).fillRoundedRect(x - 4.2, y - 4.2, 8.4, 8.4, 1.4); this.keyT.setText(keyName(settings.binds.edit)).setPosition(x, y).setVisible(true).setScale(Math.min(5.4 / 48, 7 / Math.max(1, this.keyT.width))); }
      }
    }
  }

  drawStorm(v) { // four purple walls pushing in from the sides of the map
    const g = this.gStorm, f = v.storm; g.clear(); if (f === null || f === undefined || f >= 1) return;
    const s = this.cameras.main, x0 = s.scrollX - 8, y0 = s.scrollY - 8, x1 = x0 + this.bw + 16, y1 = y0 + this.bh + 16, t = performance.now();
    const L = this.px(W / 2 * (1 - f)), R = W - L, T = this.px(H / 2 * (1 - f)), B = H - T, open = R - L > 4;
    g.fillStyle(0x5b35b0, 0.6);
    if (!open) g.fillRect(x0, y0, x1 - x0, y1 - y0);
    else {
      g.fillRect(x0, y0, x1 - x0, T - y0).fillRect(x0, B, x1 - x0, y1 - B).fillRect(x0, T, L - x0, B - T).fillRect(R, T, x1 - R, B - T);
      for (const [w, al] of [[9, 0.16], [5, 0.25], [2.2, 0.5]]) g.lineStyle(w, 0xd030d8, al + Math.sin(t / 180) * 0.05).strokeRect(L - w / 2, T - w / 2, R - L + w, B - T + w);
      g.lineStyle(1.2, 0xff5cf4, 1).strokeRect(L, T, R - L, B - T);
    }
    const out = (x, y) => !open || x < L - 8 || x > R + 8 || y < T - 12 || y > B + 8, n = settings.particles === 'low' ? 40 : 130; g.fillStyle(0xc79bff, 0.6); // rain, only in the storm
    for (let i = 0; i < n; i++) { const x = x0 + ((i * 97.3 + t * 0.11) % (x1 - x0)), y = y0 + ((i * 61.7 + t * (0.34 + i % 5 * 0.04)) % (y1 - y0)); if (out(x, y)) g.fillRect(Math.round(x), Math.round(y), 1, 6); }
    const me = v.players[v.me]; // inside the storm: chevrons point the way out
    if (this.app.playing && !me.dead && stormGap(me, f) < 0) { const a = Math.atan2(H / 2 - me.y, W / 2 - me.x), n = t / 60 % 10; g.fillStyle(0xffffff, 1); for (const r of [26, 34]) for (let i = -4; i <= 4; i++) { const q = r + n * 0.5 - Math.abs(i); g.fillRect(this.px(me.x + Math.cos(a) * q - Math.sin(a) * i) - 1, this.px(me.y + Math.sin(a) * q + Math.cos(a) * i) - 1, 2, 2); } }
    const b = Math.floor(t / 90); if (b % 19 === 0) { let x = b % 2 ? L - 30 : R + 30, y = T + (b * 37 % Math.max(1, B - T)) - 30; g.fillStyle(0xffffff, 0.9); for (let i = 0; i < 16; i++) { g.fillRect(Math.round(x), Math.round(y), 2, 4); x += (b * (i + 3) * 7 % 7) - 3; y += 4; } }
  }

  drawAim(v, me) { // dotted line and spread while a thumb is aiming the shotgun
    const A = this.app.input.touch.act; if (!A || A.w !== SHOTGUN || v.phase !== 'play') return; if (A.was && !A.drag) return;
    const g = this.gFx, h = handPos(me, this.aim, v.walls), hot = v.players.some(p => p.id !== v.me && !p.dead && castCircle(h.x, h.y, Math.cos(this.aim) * 220, Math.sin(this.aim) * 220, p.x, p.y, RULES.hitR));
    for (const [d, z, al] of [[0, 2, 0.95], [RULES.spread, 1, 0.55], [-RULES.spread, 1, 0.55]]) {
      const a = this.aim + d, cx = Math.cos(a), cy = Math.sin(a), w = castWalls(v.walls, h.x, h.y, cx * 200, cy * 200), L = w ? w.t * 200 : 200; g.fillStyle(hot && !d ? 0xffd84a : 0xffffff, al);
      for (let r = 26; r < L; r += z === 2 ? 7 : 5) g.fillRect(this.px(h.x + cx * r) - z / 2, this.px(h.y + cy * r) - z / 2, z, z);
      if (!d) g.fillRect(this.px(h.x + cx * L) - 2, this.px(h.y + cy * L) - 2, 4, 4);
    }
  }

  // ------------------------------------------------------------ effects
  near(p) { const v = this.v, m = v?.players[v.me]; return !m || !this.app.playing ? 0.35 : clamp(1.1 - Math.hypot(p.x - m.x, p.y - m.y) / 620, 0.15, 1); }
  part(x, y, vx, vy, life, col, size = 1) { if (this.parts.length < 500) this.parts.push({ x, y, vx, vy, life, t: life, col, size }); }
  puff(x, y, n, cols, sp = 30, size = 2) { if (settings.particles === 'low') n = Math.ceil(n * 0.35); for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, s = sp * (0.3 + Math.random()); this.part(x, y, Math.cos(a) * s, Math.sin(a) * s, 0.25 + Math.random() * 0.4, cols[Math.random() * cols.length | 0], 1 + (Math.random() * size | 0)); } }
  sprite(keys, x, y, dur, rot = 0, ox = 0.5) { const img = this.unit(keys[0]).setPosition(x, y).setScale(1 / (keys.length > 3 ? 5 : Art.RES)).setDepth(FX + 1).setRotation(rot).setOrigin(ox, 0.5); this.sprites.push({ img, keys, dur, t: 0 }); }
  event(e, v) {
    const A = i => this.avatars[i], P = v.players[e.p], WOODS = [0xa06d47, 0xc08a5e, 0x77492f, 0x5a3825], bits = e.s ? [0xbcc6da, 0xeef2fb, 0x98a4bf, 0x76829f] : WOODS;
    const wall = e.k && { o: +e.k.split(',')[0], x: +e.k.split(',')[1], y: +e.k.split(',')[2] }, wc = wall && wallCenter(wall);
    if (e.t === 'shot') {
      const a = A(e.p); if (a) { a.shotT = 0; a.shell = 0; }
      const at = P ? handPos(P, e.a, v.walls) : e, block = castWalls(v.walls, at.x, at.y, Math.cos(e.a) * 24, Math.sin(e.a) * 24), reach = block ? block.t * 24 - 3 : 24, mx = at.x + Math.cos(e.a) * reach, my = at.y + Math.sin(e.a) * reach;
      this.sprite(['flash0', 'flash1', 'flash2'], mx, my, 0.1, e.a, 0.2);
      for (let i = 0; i < 7; i++) this.part(mx, my, Math.cos(e.a + (Math.random() - 0.5)) * 90 * Math.random(), Math.sin(e.a + (Math.random() - 0.5)) * 90 * Math.random(), 0.35, [0xfffbe0, 0xffcf33, 0xc3b4cc][i % 3], 2);
      for (const q of pelletPattern(e.s, e.a, e.z)) this.shots.push({ x: at.x, y: at.y, ux: Math.cos(q.ang), uy: Math.sin(q.ang), go: -q.off, own: e.p, first: true, tail: [] });
      const n = this.near(at); play('shot', n); play('pump', n * 0.8); if (e.p === v.me) { this.shake = 7; if (this.app.playing) buzz(22); }
    } else if (e.t === 'hit') {
      this.puff(e.x, e.y, 6, [0xffffff, 0xffd84a, 0xff7d33], 110); const a = A(e.p); if (a) a.hurt = 0;
      const mine = e.b === v.me && e.p !== v.me; let n = this.nums.find(n => n.key === e.b + ':' + e.n + ':' + e.p);
      if (!n) { n = { key: e.b + ':' + e.n + ':' + e.p, sum: 0, x: P.x, y: P.y - 24, t: 0, img: [], who: e.p }; this.nums.push(n); }
      n.sum += e.d; n.t = 0; this.setNum(n, mine);
      if (mine) { if (performance.now() - (this.markT || 0) > 60) play('mark'); this.markT = performance.now(); } if (e.p === v.me && this.app.playing) { play('hurt', 0.7); buzz(35); this.shake = Math.max(this.shake, 6); this.app.hurt(); }
    } else if (e.t === 'build') { if (e.p === v.me && this.app.playing) buzz(10); (this.fresh ||= new Set()).add(e.k); play('build', this.near(wc)); this.puff(wc.x, wc.y + 3, 9, [0xffffff, ...WOODS], 90); }
    else if (e.t === 'chop') { play(e.s ? 'clink' : 'chop', this.near(e)); this.puff(e.x, e.y, 9, bits, 130, 3); this.part(e.x - 2, e.y - 2, 0, 0, 0.12, 0xffffff, 5); const im = this.wallS.get(e.k); if (im) im.hit = performance.now(); if (e.p === v.me) this.shake = Math.max(this.shake, 3); }
    else if (e.t === 'shell') { play('shell', P ? this.near(P) : 1); if (P) this.part(P.x, P.y, 20, -30, 0.3, 0xe8483f, 2); }
    else if (e.t === 'nade') { const img = this.unit('nade').setPosition(e.x0, e.y0).setDepth(FX - 20); this.nades.push({ ...e, img, t: 0 }); play('throw', P ? this.near(P) : 1); }
    else if (e.t === 'boom') {
      this.nades = this.nades.filter(n => n.n !== e.n || (n.img.destroy(), false)); this.sprite([0, 1, 2, 3, 4, 5].map(n => 'fire' + n), e.x, e.y, 0.45); const c = this.near(e); play('boom', c); this.shake = Math.max(this.shake, 12 * c); if (this.app.playing) buzz(45);
      this.puff(e.x, e.y, 40, [0xffcf33, 0xff7d33, 0xfffbe0, 0x5d5470, 0x8b7a9c], 240, 4);
    }
    else if (e.t === 'break') { play('break', this.near(wc)); for (let i = -1; i < 2; i++) this.puff(wc.x + (wall.o ? 0 : i * 18), wc.y + (wall.o ? i * 18 : 0), 13, bits, 170, 4); if (e.p === v.me) this.shake = Math.max(this.shake, 5); }
    else if (e.t === 'edit') { play('edit', this.near(wc)); this.puff(wc.x, wc.y, 10, [0x8fd3ff, 0x2f9bff, 0xffffff], 110); const w = v.walls.get(e.k), im = this.wallS.get(e.k); if (im) im.t = performance.now() - 40; }
    else if (e.t === 'storm') { this.puff(P.x, P.y, 5, [0xb06cff, 0x7a3ff0, 0xe3c4ff], 70); if (e.p === v.me && this.app.playing) { play('zap', 0.8); this.app.hurt(true); } }
    else if (e.t === 'swing') { const a = A(e.p); if (a) a.swT = 0; play('swing', P ? this.near(P) : 1); }
    else if (e.t === 'switch') { const a = A(e.p); if (a) a.swapT = 0; if (e.p === v.me) play('switch'); }
    else if (e.t === 'elim') {
      this.sprite([0, 1, 2, 3, 4, 5].map(n => 'boom' + n), Math.round(e.x), Math.round(e.y), 0.55); play('elim', this.app.playing ? 1 : 0.3);
      this.puff(e.x, e.y, 46, [0x8ff6ff, 0x3fc8ff, 0x7a5cff, 0xffffff], 260, 4); this.shake = Math.max(this.shake, 9);
    } else if (e.t === 'go') this.app.go(); 
  }
  setNum(n, mine) {
    n.img.forEach(i => i.destroy()); const k = !mine ? 'digR' : n.sum >= 100 ? 'digY' : 'digW';
    n.img = String(n.sum).split('').map(d => this.add.image(0, 0, k, +d).setOrigin(0).setScale(1 / Art.RES).setDepth(FX + 20));
  }
  drawNades(v, dt) {
    const g = this.gFloor, ring = (x, y, col, al, on) => { if (on) g.fillStyle(col, al * 0.2).fillCircle(x, y, RULES.nadeR); g.lineStyle(1.4, col, al).strokeCircle(x, y, RULES.nadeR); };
    for (const n of this.nades) {
      const was = Math.floor(n.t * 6); n.t += dt; const f = Math.min(1, n.t / RULES.nadeFly), h = Math.sin(f * Math.PI), x = n.x0 + (n.x - n.x0) * f, y = n.y0 + (n.y - n.y0) * f, hot = f === 1 && Math.floor(n.t * 12) % 2;
      if (f === 1 && Math.floor(n.t * 6) !== was) play('fuse', this.near(n)); ring(n.x, n.y, 0xff4d5e, 0.9, hot);
      g.fillStyle(0x070408, 0.45).fillCircle(x + 1 + h * 8, y + 1.5 + h * 10, 4); // shadow drifts away while it is high: straight down view of an arc
      n.img.setPosition(this.px(x), this.px(y)).setScale((1 + h * 0.9) / Art.RES).setRotation(f < 1 ? n.t * 14 : 0); hot ? n.img.setTintFill(0xffffff) : n.img.clearTint();
    }
    const me = v.players[v.me], A = this.app.input.touch.act; if (!this.app.playing || !this.aimNade || me.dead || (A && A.was && !A.drag)) return;
    const d = this.nadeDist(), a = this.aim || 0, F = this.gFx; F.fillStyle(0xffffff, 0.9); for (let r = 14; r < d; r += 7) F.fillCircle(me.x + Math.cos(a) * r, me.y + Math.sin(a) * r, 0.9);
    ring(me.x + Math.cos(a) * d, me.y + Math.sin(a) * d, 0xffd84a, 1, true);
  }
  drawFx(v, dt) {
    this.drawNades(v, dt); const g = this.gFx;
    this.shots = this.shots.filter(b => {
      if (!b.dead) {
        let L = Math.min(RULES.pelletSpeed * dt + (b.first ? 8 : 0), RULES.range - b.go); b.first = false;
        const dx = b.ux * L, dy = b.uy * L, w = castWalls(v.walls, b.x, b.y, dx, dy); let t = w ? w.t : 1;
        for (const p of v.players) if (p.id !== b.own && !p.dead) { const c = castCircle(b.x, b.y, dx, dy, p.x, p.y, RULES.hitR); if (c && c.t < t) { t = c.t; b.dead = 1; } }
        const fx = b.x, fy = b.y; b.x += dx * t; b.y += dy * t; b.go += L * t; b.tail.unshift([fx, fy, b.x, b.y]);
        if (w && !b.dead) { b.dead = 1; this.puff(b.x, b.y, 3, w.w.own === STONE ? [0xeef2fb, 0x98a4bf, 0xfffbe0] : [0xc08a5e, 0x77492f, 0xfffbe0], 80); } else if (b.go >= RULES.range - 1 || b.x < 0 || b.y < 0 || b.x > W || b.y > H) { b.dead = 1; }
        b.end = 0;
      } else b.end += dt;
      const show = 46 - (b.end || 0) * 500; if (show <= 0) return false;
      const d = b.end * 500, at = n => [b.x - b.ux * n, b.y - b.uy * n]; // tracer: bright tip, fading tail
      for (const [n0, n1, w, col, al] of [[0, 10, 1.5, 0xffffff, 1], [10, 24, 1.1, 0xffe9a0, 0.8], [24, 46, 0.7, 0xffb84a, 0.4]]) { const p = Math.max(d, n0), q = Math.min(n1, b.go - 16); if (q > p) g.lineStyle(w, col, al).lineBetween(...at(p), ...at(q)); }
      return true;
    });
    this.parts = this.parts.filter(p => {
      p.t -= dt; if (p.t <= 0) return false; p.x += p.vx * dt; p.y += p.vy * dt; const f = Math.exp(-dt * 5); p.vx *= f; p.vy *= f;
      const z = p.t / p.life < 0.3 ? Math.max(1, p.size - 1) : p.size; g.fillStyle(p.col, Math.min(1, p.t / p.life * 2.5)).fillRect(p.x - z / 2, p.y - z / 2, z, z); return true;
    });
    this.sprites = this.sprites.filter(s => { s.t += dt; const i = Math.floor(s.t / s.dur * s.keys.length); if (i >= s.keys.length) { s.img.destroy(); return false; } s.img.setTexture(s.keys[i]); return true; });
    this.nums = this.nums.filter(n => {
      n.t += dt; if (n.t > 0.9) { n.img.forEach(i => i.destroy()); return false; }
      const st = 6.6, y = n.y - Math.min(1, n.t * 5) * 9 - Math.max(0, n.t - 0.6) * 20, pop = 1 + Math.max(0, 0.12 - n.t) * 6, w = (n.img.length * st + 2) * pop;
      n.img.forEach((im, i) => im.setScale(pop / Art.RES).setPosition(n.x - w / 2 + i * st * pop, y - (pop - 1) * 6).setAlpha(Math.min(1, (0.9 - n.t) * 5))); return true;
    });
  }
}
