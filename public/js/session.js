// A session feeds the renderer. Local: runs the rules here. Net: predicts, then agrees with the referee.
import {
  Sim, RULES, SHOTGUN, PICKAXE, BLUEPRINT, DT, clamp, angDiff, movePlayer, collide, buildTarget, placeError, wallKey, unpackWalls,
} from './sim.js';
import { Bot } from './bot.js';

export class LocalSession {
  /** kind: 'bot' | 'practice' | 'demo' */
  constructor(kind, { level = 'medium', skin = 0, rivalSkin = 1, map = -1 } = {}) {
    this.kind = kind; this.me = 0; this.online = false;
    this.sim = new Sim(kind === 'practice' ? 'practice' : 'duel', (Math.random() * 1e6) | 0, map);
    this.sim.skins = [skin, rivalSkin];
    this.sim.players.forEach((p, i) => { p.skin = p.dummy ? 6 : this.sim.skins[i]; });
    this.bots = [];
    if (kind === 'bot') this.bots[1] = new Bot(this.sim, 1, level);
    if (kind === 'demo') { this.bots[0] = new Bot(this.sim, 0, 'hard'); this.bots[1] = new Bot(this.sim, 1, 'medium'); }
    this.prev = this.sim.players.map(p => ({ x: p.x, y: p.y })); this.paused = false;
  }
  step(inp) {
    if (this.paused) return;
    const S = this.sim;
    this.prev = S.players.map(p => ({ x: p.x, y: p.y }));
    const ins = [this.bots[0] ? this.bots[0].input() : inp];
    if (this.bots[1]) ins[1] = this.bots[1].input();
    S.step(ins.map(i => [i]));
    if (this.kind === 'demo' && S.phase === 'over') S.newMatch();
  }
  drain() { const e = this.sim.events; this.sim.events = []; return e; }
  view(alpha) {
    const S = this.sim;
    return {
      walls: S.walls, phase: S.phase, pt: S.pt, time: Math.ceil(S.time), score: S.score, round: S.round, roundWinner: S.roundWinner, winner: S.winner,
      me: 0, foeEdit: this.kind === 'bot' ? this.bots[1].editing : null, practice: S.practice, stats: S.stats, matchNo: S.matchNo, map: S.map, storm: S.storm,
      players: S.players.map((p, i) => {
        const q = this.prev[i] || p, far = Math.hypot(p.x - q.x, p.y - q.y) > 40;
        return { ...p, hist: null, x: far ? p.x : q.x + (p.x - q.x) * alpha, y: far ? p.y : q.y + (p.y - q.y) * alpha };
      }),
    };
  }
  rematch() { this.sim.newMatch(); }
  close() {}
}

export class NetSession {
  /** link: {send(msg), close(), delay, onmsg, onleft} */
  constructor(link, { skin = 0 } = {}) {
    this.kind = 'online'; this.online = true; this.link = link; this.skin = skin; this.me = 0;
    this.walls = new Map(); this.pend = []; this.seq = 0; this.evs = []; this.lastEv = 0; this.lastK = -1; this.buf = []; this.off = null;
    this.err = { x: 0, y: 0 }; this.ping = 0; this.rm = 0; this.S = null; this.n = 0; this.last = performance.now(); this.left = false;
    link.onmsg = m => this.onSnap(m);
    link.onleft = () => { this.left = true; };
  }
  get stale() { return performance.now() - this.last > 1500; }
  onSnap(m) {
    const s = m.s; if (!s || s.k <= this.lastK) return;
    const now = performance.now(); this.last = now; this.lastK = s.k; this.me = m.me; this.rms = m.rm;
    const o = s.k - now * 0.06; this.off = this.off === null || Math.abs(o - this.off) > 20 ? o : this.off + (o - this.off) * 0.08;
    if (m.c) { const rtt = Math.max(0, now - m.c - m.h); this.ping = this.ping ? this.ping * 0.9 + rtt * 0.1 : rtt; }
    const fresh = !this.S || this.S.rd !== s.rd || this.S.mn !== s.mn;
    const pr = this.P; this.S = s;
    const rows = s.p.map((r, id) => ({ id, x: r[0], y: r[1], vx: r[2], vy: r[3], a: r[4], hp: r[5], wood: r[6], w: r[7], cd: r[8], sw: r[9], dead: !!r[10], skin: r[11], shots: r[12], am: r[13], rl: r[14], gr: r[15] }));
    this.buf.push({ k: s.k, p: rows[1 - this.me] }); if (this.buf.length > 40) this.buf.shift();
    if (fresh) { this.walls.clear(); this.buf = this.buf.slice(-1); this.pend = []; }
    // walls: server truth, plus my own placements and edits still in flight
    const seen = unpackWalls(s.w, this.walls);
    for (const [k, w] of this.walls) if (!seen.has(k) && !(w.pend > now)) this.walls.delete(k);
    for (const w of this.walls.values()) if (w.em && w.emT > now) { if (w.m === w.em) w.em = 0; else w.m = w.em; }
    // me: rewind to the server, replay what it has not seen yet
    const me = rows[this.me], ox = pr ? pr.x : me.x, oy = pr ? pr.y : me.y;
    this.pend = this.pend.filter(i => i.seq > m.a);
    this.P = me;
    if (s.ph === 'play' && !me.dead) for (const i of this.pend) movePlayer(me, i, this.walls);
    if (pr && !fresh) {
      const ex = ox + this.err.x - me.x, ey = oy + this.err.y - me.y;
      this.err = Math.hypot(ex, ey) > 48 ? { x: 0, y: 0 } : { x: ex, y: ey };
      me.w = pr.w; me.cd = Math.max(me.cd, pr.cd); me.sw = pr.sw; me.bd = pr.bd || 0; me.am = Math.max(0, me.am - Math.max(0, pr.shots - me.shots)); me.shots = Math.max(me.shots, pr.shots);
    } else { this.err = { x: 0, y: 0 }; me.bd = 0; }
    for (const e of m.v || []) if (e.i > this.lastEv) {
      this.lastEv = e.i;
      if (e.p === this.me && ['shot', 'switch', 'swing', 'build', 'edit'].includes(e.t)) continue; // already shown
      this.evs.push(e);
    }
    this.prevP = { x: me.x, y: me.y };
  }
  step(inp) {
    this.n++;
    if (!this.S) { this.flush(); return; }
    const P = this.P, S = this.S, now = performance.now();
    this.prevP = { x: P.x, y: P.y };
    P.cd = Math.max(0, P.cd - DT); P.sw = Math.max(0, P.sw - DT); P.bd = Math.max(0, P.bd - DT);
    this.err.x *= 0.85; this.err.y *= 0.85;
    const i = { ...inp, seq: ++this.seq, vt: Math.round(this.viewTick(now)) };
    this.pend.push(i); if (this.pend.length > 60) this.pend.shift();
    if (P.w !== i.w) { P.w = i.w; this.evs.push({ t: 'switch', p: this.me, w: i.w }); }
    if (S.ph === 'play' && !P.dead) {
      movePlayer(P, i, this.walls);
      if (i.edit) { const w = this.walls.get(i.edit[0]); if (w && w.own === this.me) { w.m = w.em = i.edit[1]; w.emT = now + 500; this.evs.push({ t: 'edit', p: this.me, k: w.k, m: w.m }); } }
      if (i.fire) this.predict(P, i, now);
    }
    this.flush();
  }
  predict(P, i, now) {
    if (P.w === SHOTGUN) {
      if (P.cd > 0 || P.am <= 0) return;
      P.cd = RULES.fireDelay; P.shots++; P.am--; P.rl = 0;
      this.evs.push({ t: 'shot', p: this.me, x: P.x, y: P.y, a: i.a, s: P.shots * 31 + this.me * 7 + this.S.mn * 101, z: i.ads ? 1 : 0 });
    } else if (P.w === PICKAXE && P.sw <= 0) { P.sw = RULES.swingTime; this.evs.push({ t: 'swing', p: this.me }); }
    else if (P.w === BLUEPRINT && P.bd <= 0) {
      const t = buildTarget(P, i.a, i.flip), other = this.buf[this.buf.length - 1]?.p;
      if (placeError(this.walls, [P, other].filter(Boolean), { wood: this.wood() }, t)) return;
      P.bd = RULES.buildDelay; const k = wallKey(t.o, t.x, t.y);
      this.walls.set(k, { k, ...t, own: this.me, m: 7, hp: RULES.wallHits, pend: now + 600 }); collide(P, this.walls);
      this.evs.push({ t: 'build', p: this.me, k });
    }
  }
  wood() { let n = 0; const now = performance.now(); for (const w of this.walls.values()) if (w.pend > now) n++; return Math.max(0, this.P.wood - n * RULES.wallCost); }
  flush() {
    if (this.n % this.link.every) return;
    const r = v => Math.round(v * 1000) / 1000;
    this.link.send({
      t: 'in', e: this.lastEv, c: Math.round(performance.now()), r: this.rm, k: this.skin,
      l: this.pend.slice(-20).map(i => { const a = [i.seq, r(i.mx), r(i.my), r(i.a), (i.fire ? 1 : 0) | (i.ads ? 2 : 0) | (i.flip ? 4 : 0) | (i.rel ? 8 : 0), i.w, i.vt]; if (i.edit || i.g) a.push(i.edit ? i.edit[0] : 0, i.edit ? i.edit[1] : 0); if (i.g) a.push(Math.round(i.g)); return a; }),
    });
  }
  viewTick(now) { return now * 0.06 + (this.off || 0) - this.link.delay; }
  drain() { const e = this.evs; this.evs = []; return e; }
  view(alpha) {
    const S = this.S; if (!S) return null;
    const P = this.P, q = this.prevP || P, tk = this.viewTick(performance.now());
    let a = this.buf[0], b = a; for (const f of this.buf) { b = f; if (f.k >= tk) break; a = f; }
    const u = b.k > a.k ? clamp((tk - a.k) / (b.k - a.k), 0, 1) : 1, A = a.p, B = b.p, latest = this.buf[this.buf.length - 1].p;
    const foe = { ...B, id: 1 - this.me, hp: latest.hp, dead: latest.dead, x: A.x + (B.x - A.x) * u, y: A.y + (B.y - A.y) * u, a: A.a + angDiff(B.a, A.a) * u };
    const self = { ...P, id: this.me, wood: this.wood(), x: q.x + (P.x - q.x) * alpha + this.err.x, y: q.y + (P.y - q.y) * alpha + this.err.y };
    const players = []; players[this.me] = self; players[1 - this.me] = foe;
    return {
      walls: this.walls, phase: S.ph, pt: S.pt, time: S.tm, score: S.sc, round: S.rd, roundWinner: S.rw, winner: S.wn, me: this.me, players, matchNo: S.mn, map: S.mp, storm: S.sr,
      online: true, ping: Math.round(this.ping), foeReady: this.rms && this.rms[1 - this.me] === S.mn,
    };
  }
  rematch() { if (this.S) this.rm = this.S.mn; }
  close() { this.link.close(); }
}
