// AI opponent. It only produces the same inputs a human would: move, aim, fire, swap, edit.
import {
  TILE, COLS, ROWS, DT, RULES, SHOTGUN, PICKAXE, BLUEPRINT, STONE, clamp, angDiff, wallKey, wallRects, wallCenter, sectionCenter,
  wallDist, castWalls, buildTarget, handPos, aimAt, stormGap, W, H, placeError, lineClear,
} from './sim.js';

export const LEVELS = {
  // wait: seconds it holds an angle after losing sight. smash: seconds before it will pickaxe anything.
  easy: { nade: 0.05, wait: 4, smash: 9, react: 0.42, err: 0.2, turn: 5, think: 0.45, wall: 0.32, peek: 0.4, box: 0, dodge: 0.15, editT: 0.8, breach: 0.12, near: 112, fireR: 200, hold: 0.45, canEdit: true, speed: 0.8 },
  medium: { nade: 0.12, wait: 2.8, smash: 6.5, react: 0.24, err: 0.09, turn: 9, think: 0.22, wall: 0.6, peek: 0.75, box: 0.12, dodge: 0.5, editT: 0.38, breach: 0.25, near: 98, fireR: 210, hold: 0.18, canEdit: true, speed: 1 },
  hard: { nade: 0.2, wait: 1.8, smash: 4.5, react: 0.12, err: 0.035, turn: 17, think: 0.1, wall: 0.88, peek: 0.9, box: 0.25, dodge: 0.9, editT: 0.16, breach: 0.25, near: 78, fireR: 200, hold: 0.04, canEdit: true, speed: 1 },
};

export class Bot {
  constructor(sim, pid, level = 'medium') {
    this.s = sim; this.id = pid; this.c = LEVELS[level]; this.aim = sim.players[pid].a;
    this.reset();
  }
  reset() {
    this.plan = null; this.nextThink = 0; this.strafe = Math.random() < 0.5 ? 1 : -1; this.strafeT = 0; this.noise = 0; this.noiseT = 0;
    this.path = []; this.pathT = 0; this.stuck = 0; this.last = null; this.nudge = 0; this.ready = 0; this.door = null; this.editing = null; this.editWait = 0; this.lostT = this.now; this.mood = 1; this.round = this.s.round; this.match = this.s.matchNo;
  }
  get now() { return this.s.tick * DT; }

  /** Enemy position as seen a reaction-time ago, pushed forward by its velocity. */
  see(e) {
    const n = Math.min(30, Math.round(this.c.react * 60)), h = e.hist[(this.s.tick - n) & 31] || e, h2 = e.hist[(this.s.tick - n - 4) & 31] || h;
    const k = n / 4 * 0.75;
    return { x: h.x + clamp(h.x - h2.x, -14, 14) * k, y: h.y + clamp(h.y - h2.y, -14, 14) * k };
  }

  input() {
    const S = this.s, me = S.players[this.id], e = S.players[1 - this.id], c = this.c, t = this.now;
    if (S.round !== this.round || S.matchNo !== this.match) this.reset();
    this.out = { mx: 0, my: 0, a: this.aim, fire: false, ads: false, flip: false, w: me.w, edit: null, rel: false, g: 0 };
    if (S.phase !== 'play' || me.dead || e.dead) { this.turnTo(Math.atan2(e.y - me.y, e.x - me.x), 1); this.out.a = this.aim; return this.out; }
    if (t > this.noiseT) { this.noiseT = t + 0.15 + Math.random() * 0.25; this.noise = (Math.random() + Math.random() - 1) * c.err * 1.6; }
    if (t > this.strafeT) { this.strafeT = t + 0.3 + Math.random() * 0.8; if (Math.random() < 0.6) this.strafe *= -1; }

    this.editing = null; // what the bot is editing right now, drawn on the wall so the player can read it
    const seen = this.see(e), dist = Math.hypot(seen.x - me.x, seen.y - me.y), ang0 = Math.atan2(seen.y - me.y, seen.x - me.x);
    const hand = lineClear(S.walls, handPos(me, ang0, S.walls), e), los = hand || lineClear(S.walls, me, e);
    this.ctx = { me, e, seen, dist, los, hand, ang: ang0 };
    if (los) { this.lostT = t; this.mood = 0.75 + Math.random() * 0.7; }
    this.lost = (t - this.lostT) / this.mood; // how long they have been out of sight
    if (t >= this.nextThink) { this.nextThink = t + c.think * (0.7 + Math.random() * 0.6); this.think(); }
    if (this.plan && t > this.plan.end) this.plan = null;
    const danger = S.storm !== null && S.storm < 1 && stormGap(me, S.storm) < (this.fleeing ? 34 : 16); this.fleeing = danger;
    if (this.fleeing) this.flee(); else if (this.plan) this[this.plan.k](this.plan); else if (los) this.duel(); else if (this.lost < c.wait && dist < 330) this.hold(); else this.travel(e.x, e.y);
    if (!los && me.w === SHOTGUN && me.am < 4 && !this.plan) this.out.rel = true; // top up while out of sight
    const n = S.nades.find(n => n.t > c.react + 0.15 && Math.hypot(n.x - me.x, n.y - me.y) < RULES.nadeR + 12); // run from a live grenade
    if (n) { this.go(me.x - n.x || 1, me.y - n.y); this.plan = null; }
    this.shutDoor(me);
    this.unstick(me);
    this.out.mx *= c.speed; this.out.my *= c.speed; this.out.a = this.aim;
    return this.out;
  }

  start(k, dur, extra) { this.plan = { k, end: this.now + dur, t0: this.now, step: 0, ...extra }; }
  think() {
    const { me, e, dist, los, ang } = this.ctx, c = this.c, R = Math.random;
    if (this.plan) return;
    if (!los && this.lost > c.wait && me.gr > 0 && me.gc <= 0 && dist > 70 && dist < 170 && Math.abs(angDiff(ang, this.aim)) < 0.2 && R() < c.nade) this.out.g = dist; // flush them out of a box
    const aimedAt = Math.abs(angDiff(e.a, Math.atan2(me.y - e.y, me.x - e.x))) < 0.25;
    const threat = los && e.w === SHOTGUN && e.cd < 0.2 && aimedAt && dist < 260;
    if (threat && R() < c.dodge * 0.5) this.strafe *= -1;
    const canWall = me.wood >= RULES.wallCost;
    if (los && canWall) {
      if ((me.cd > 0.2 || me.am === 0) && dist < 270 && R() < c.wall) return this.start('wall', 0.5);
      if (threat && dist > 110 && R() < c.wall * 0.45) return this.start('wall', 0.5);
      if (me.hp < 90 && me.wood >= 40 && R() < c.box) return this.start('box', 1.1);
    }
    if (!los && c.canEdit && me.cd < 0.12 && me.am > 1 && dist < 230) {
      const hit = castWalls(this.s.walls, me.x, me.y, e.x - me.x, e.y - me.y);
      if (hit && hit.w.own === this.id && hit.w.m === 7 && wallDist(hit.w, me.x, me.y) < 62 && this.seesWithout(hit.w) && R() < c.peek) return this.start('peek', 1.3 + c.hold + c.editT * 1.8, { key: hit.w.k });
    }
    if (!los && this.lost > c.smash) { // smash straight through their cover instead of walking round it
      const hit = castWalls(this.s.walls, me.x, me.y, e.x - me.x, e.y - me.y);
      if (hit && hit.w.own !== this.id && hit.w.own !== STONE && wallDist(hit.w, me.x, me.y) < 80 && R() < c.breach) return this.start('breach', 1.7, { key: hit.w.k });
    }
    if (los && dist > 200 && dist < 420 && canWall && R() < c.wall * 0.12) return this.start('wall', 0.5); // cover while pushing
  }

  turnTo(a, k = 1) {
    const d = angDiff(a, this.aim), m = this.c.turn * k * DT;
    this.aim += clamp(d * 0.35, -m, m); if (Math.abs(d) < 0.02) this.aim = a;
    return Math.abs(angDiff(a, this.aim));
  }
  go(x, y) { const l = Math.hypot(x, y) || 1; this.out.mx = x / l; this.out.my = y / l; }

  hold() { // stay put, watch the wall, let them make the first move
    const { me, ang, dist } = this.ctx; this.out.w = SHOTGUN; this.turnTo(ang + this.noise);
    const back = dist < 95 ? -0.7 : 0, sway = Math.sin(this.now * 1.7 + this.id) > 0.2 ? this.strafe * 0.4 : 0;
    this.out.mx = Math.cos(ang) * back - Math.sin(ang) * sway; this.out.my = Math.sin(ang) * back + Math.cos(ang) * sway;
  }
  fight() { // aim and shoot, no movement
    const { me, seen, dist, hand } = this.ctx, c = this.c;
    this.out.w = SHOTGUN;
    const off = this.turnTo(aimAt(me, seen.x, seen.y, this.s.walls) + this.noise);
    const tol = Math.atan2(RULES.hitR, dist) * 0.7 + 0.03;
    const onScreen = Math.abs(seen.x - me.x) < 140 && Math.abs(seen.y - me.y) < 86; // never from outside the player's screen
    if (me.am > 0 && hand && onScreen && dist < c.fireR && me.cd <= 0 && off < tol) { this.ready += DT; if (this.ready >= c.hold) { this.out.fire = true; this.ready = 0; } }
    else this.ready = Math.max(0, this.ready - DT * 0.5);
    this.out.ads = dist > 150 && hand && me.cd < 0.2;
  }
  duel() {
    const { me, dist, ang, hand } = this.ctx, c = this.c;
    this.fight(); if (!hand) this.strafe = 1; // wrong side of cover: slide right until the gun clears it
    const edge = 1 / Math.max(Math.abs(Math.cos(ang)) / 130, Math.abs(Math.sin(ang)) / 76); // stay where the player can see it
    const want = Math.min(edge, me.cd > 0.35 || me.am === 0 ? c.near + 45 : c.near); // back off while pumping, push when loaded
    const f = clamp((dist - want) / 40, -1, 1), s = this.strafe * (dist < 260 ? 0.95 : 0.35);
    this.go(Math.cos(ang) * f - Math.sin(ang) * s, Math.sin(ang) * f + Math.cos(ang) * s);
  }
  wall(p) { // one panel between me and them
    const { me, ang } = this.ctx, S = this.s, t = buildTarget(me, ang, false);
    this.out.w = BLUEPRINT;
    const err = placeError(S.walls, S.players, me, t, false);
    if (err === 'player') { this.go(-Math.cos(ang), -Math.sin(ang)); return; }
    if (err) { this.plan = null; return; }
    if (this.turnTo(ang, 2.5) < 0.3) this.out.fire = true;
    this.go(-Math.cos(ang) * 0.6 - Math.sin(ang) * this.strafe, -Math.sin(ang) * 0.6 + Math.cos(ang) * this.strafe);
  }
  box(p) { // four walls around the current cell, enemy side first
    const { me, ang } = this.ctx, S = this.s;
    const base = Math.round(ang / (Math.PI / 2)) * Math.PI / 2;
    this.out.w = BLUEPRINT;
    const cx = (Math.floor(me.x / TILE) + 0.5) * TILE, cy = (Math.floor(me.y / TILE) + 0.5) * TILE;
    if (Math.hypot(cx - me.x, cy - me.y) > 6) this.go(cx - me.x, cy - me.y);
    for (const d of [0, 1, -1, 2]) {
      const a = base + d * Math.PI / 2, t = buildTarget({ x: cx, y: cy }, a, false), err = placeError(S.walls, S.players, me, t, false);
      if (err === 'taken' || err === 'edge') continue;
      if (err === 'wood') break;
      if (this.turnTo(a, 3) < 0.25) this.out.fire = true;
      return;
    }
    this.plan = null;
  }
  /** Would there be a shot if this wall were opened? Stops pointless edits in front of stone. */
  seesWithout(w) {
    const { me, e, ang } = this.ctx, rest = new Map(this.s.walls); rest.delete(w.k);
    return lineClear(rest, handPos(me, ang, rest), e);
  }
  /** After walking through its own opening the bot closes it, so nobody follows. */
  shutDoor(me) {
    const D = this.door; if (!D) return; const w = this.s.walls.get(D.k), t = this.now;
    if (!w || w.own !== this.id || w.m === 7 || t - D.t > 5) { this.door = null; return; }
    const side = w.o ? me.x - w.x * TILE : me.y - w.y * TILE; if (Math.sign(side) === D.side || Math.abs(side) < 10) return;
    if (!D.at) D.at = t; this.editing = { k: w.k, m: 7 };
    if (t - D.at > this.c.editT * 0.6 && !this.out.edit) { this.out.edit = [w.k, 7]; this.door = null; }
  }
  peek(p) { // open one section, shoot through it, close it again
    const { me: body, e, hand: los, ang } = this.ctx, S = this.s, me = handPos(body, ang, S.walls), w = S.walls.get(p.key), t = this.now;
    if (!w || w.own !== this.id) { this.plan = null; return; }
    if (p.step === 0) {
      const dx = e.x - me.x, dy = e.y - me.y;
      const at = w.o ? me.y + dy * ((w.x * TILE - me.x) / (dx || 1)) - w.y * TILE : me.x + dx * ((w.y * TILE - me.y) / (dy || 1)) - w.x * TILE;
      p.sec = clamp(Math.floor(at / (TILE / 3)), 0, 2);
      const c = sectionCenter(w, p.sec); this.turnTo(Math.atan2(c.y - me.y, c.x - me.x));
      this.out.w = SHOTGUN; this.editing = { k: w.k, m: 7 & ~(1 << p.sec) };
      if (t - p.t0 > this.c.editT) { this.out.edit = [w.k, 7 & ~(1 << p.sec)]; p.step = 1; p.t1 = t; }
    } else if (p.step === 1) {
      this.fight();
      const c = sectionCenter(w, p.sec);
      if (!los) this.go(w.o ? 0 : c.x - me.x, w.o ? c.y - me.y : 0); // slide sideways until the gap lines up
      if (this.out.fire || t - p.t1 > 0.9) { p.step = 2; p.t2 = t; }
    } else {
      this.turnTo(this.ctx.ang);
      if (p.push === undefined) p.push = e.hp < 110 && body.hp >= e.hp && Math.random() < this.c.peek * 0.35; // ahead on health: leave it open and chase
      if (p.push) { this.door = { k: w.k, side: Math.sign(w.o ? body.x - w.x * TILE : body.y - w.y * TILE), t }; this.plan = null; return; }
      this.editing = { k: w.k, m: 7 };
      if (t - p.t2 > this.c.editT * 0.6) { this.out.edit = [w.k, 7]; this.plan = null; }
    }
  }

  breach(p) { const w = this.s.walls.get(p.key); if (!w || this.ctx.los) { this.plan = null; return; } this.chop(w); }

  // ---- getting around: cheapest route, where own walls cost an edit and enemy walls cost pickaxe hits
  edgeCost(w) {
    if (!w) return 1;
    if (w.m !== 7) return 1.4;
    if (w.own === this.id && this.c.canEdit) return 2.6;
    if (w.own === STONE) return 14; // walk round stone
    return this.lost > this.c.smash ? 2 + w.hp * 1.3 : 10;
  }
  edge(cx, cy, nx, ny) { return nx !== cx ? wallKey(1, Math.max(cx, nx), cy) : wallKey(0, cx, Math.max(cy, ny)); }
  findPath(ax, ay, bx, by) {
    const id = (x, y) => y * COLS + x, dist = new Float32Array(COLS * ROWS).fill(1e9), prev = new Int16Array(COLS * ROWS).fill(-1), done = new Uint8Array(COLS * ROWS);
    dist[id(ax, ay)] = 0;
    for (;;) {
      let u = -1, b = 1e9; for (let i = 0; i < dist.length; i++) if (!done[i] && dist[i] < b) { b = dist[i]; u = i; }
      if (u < 0 || u === id(bx, by)) break;
      done[u] = 1; const x = u % COLS, y = u / COLS | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
        const d = b + this.edgeCost(this.s.walls.get(this.edge(x, y, nx, ny))), v = id(nx, ny);
        if (d < dist[v]) { dist[v] = d; prev[v] = u; }
      }
    }
    const out = []; let v = id(bx, by);
    while (v >= 0 && v !== id(ax, ay)) { out.unshift({ x: v % COLS, y: v / COLS | 0 }); v = prev[v]; }
    return out;
  }
  flee() { // the storm is coming: get inside, still shooting if there is a shot
    const { los } = this.ctx; this.plan = null; const lost = this.lost; this.lost = 99;
    this.travel(W / 2, H / 2); const { mx, my, w } = this.out; this.lost = lost;
    if (los && w === SHOTGUN) { this.fight(); this.out.mx = mx; this.out.my = my; }
  }
  travel(gx, gy) {
    const { me, ang } = this.ctx, S = this.s, t = this.now;
    const cx = Math.floor(me.x / TILE), cy = Math.floor(me.y / TILE);
    if (t > this.pathT) { this.pathT = t + 0.25; this.path = this.findPath(cx, cy, Math.floor(gx / TILE), Math.floor(gy / TILE)); }
    while (this.path.length && this.path[0].x === cx && this.path[0].y === cy) this.path.shift();
    const n = this.path[0];
    this.out.w = SHOTGUN; this.turnTo(ang);
    if (!n || Math.abs(n.x - cx) + Math.abs(n.y - cy) !== 1) {
      if (!n) { const h = castWalls(S.walls, me.x, me.y, gx - me.x, gy - me.y); if (h) this.smash(h.w); else this.go(gx - me.x, gy - me.y); }
      this.pathT = Math.min(this.pathT, t + 0.05); return;
    }
    const w = S.walls.get(this.edge(cx, cy, n.x, n.y));
    if (!w) {
      const tx = (n.x + 0.5) * TILE, ty = (n.y + 0.5) * TILE; this.go(tx - me.x, ty - me.y);
      return;
    }
    if (w.m === 7) {
      if (w.own === this.id && this.c.canEdit) {
        const sec = clamp(Math.floor((w.o ? me.y - w.y * TILE : me.x - w.x * TILE) / (TILE / 3)), 0, 2), c = sectionCenter(w, sec); this.go(c.x - me.x, c.y - me.y); // open the part right in front
        this.turnTo(Math.atan2(c.y - me.y, c.x - me.x));
        this.editWait += DT; this.editing = { k: w.k, m: 7 & ~(1 << sec) };
        if (this.editWait > this.c.editT && me.cd < 0.3) { this.out.edit = [w.k, 7 & ~(1 << sec)]; this.editWait = 0; this.door = { k: w.k, side: Math.sign(w.o ? me.x - w.x * TILE : me.y - w.y * TILE), t }; }
      } else this.smash(w);
      return;
    }
    // through the nearest opening
    let best = null, bd = 1e9;
    for (let i = 0; i < 3; i++) if (!(w.m >> i & 1)) { const c = sectionCenter(w, i), d = Math.hypot(c.x - me.x, c.y - me.y); if (d < bd) { bd = d; best = c; } }
    const lat = w.o ? best.y - me.y : best.x - me.x, fwd = w.o ? Math.sign(w.x * TILE - me.x) : Math.sign(w.y * TILE - me.y);
    const depth = Math.abs(w.o ? w.x * TILE - me.x : w.y * TILE - me.y), f = Math.abs(lat) < 3 ? 1 : depth > 16 ? 0.5 : -0.4;
    w.o ? this.go(fwd * f, clamp(lat / 4, -1, 1)) : this.go(clamp(lat / 4, -1, 1), fwd * f);
  }
  smash(w) { if (this.lost > this.c.smash) this.chop(w); else this.hold(); }
  chop(w) {
    const { me } = this.ctx; let best = null, bd = 1e9;
    for (let i = 0; i < 3; i++) if (w.m >> i & 1) { const c = sectionCenter(w, i), d = Math.hypot(c.x - me.x, c.y - me.y); if (d < bd) { bd = d; best = c; } }
    if (!best) return;
    this.out.w = PICKAXE;
    if (bd > 24) this.go(best.x - me.x, best.y - me.y);
    if (this.turnTo(Math.atan2(best.y - me.y, best.x - me.x)) < 0.3 && bd < RULES.pickReach - 4) this.out.fire = true;
  }
  unstick(me) {
    const o = this.out;
    if (this.now < this.nudge) { this.go(...this.nudgeDir); return; }
    if (this.last && Math.hypot(o.mx, o.my) > 0.5 && !o.fire && Math.hypot(me.x - this.last.x, me.y - this.last.y) < 0.4) this.stuck += DT; else this.stuck = Math.max(0, this.stuck - DT * 2);
    this.last = { x: me.x, y: me.y };
    if (this.stuck > 0.5) { this.stuck = 0; const a = Math.random() * 6.28; this.nudgeDir = [Math.cos(a), Math.sin(a)]; this.nudge = this.now + 0.3; this.strafe *= -1; }
  }
}
