// Referee for one online match. The Node server runs it; on the hosted page the room's creator runs it.
import { Sim, clamp } from './sim.js';
const num = (v, d = 0) => Number.isFinite(v) ? v : d;

export class Authority {
  constructor(send, now = () => Date.now(), map = -1) {
    this.send = send; this.now = now; this.log = [];
    this.sim = new Sim('duel', 1, map);
    this.peers = [0, 1].map(() => ({ q: [], seq: 0, ack: 0, credit: 8, ev: 0, c: 0, at: 0, rm: 0, seen: this.now() }));
  }
  /** Client packet: {l: [[seq,mx,my,aim,flags,weapon,viewTick,editKey,editMask,grenadeDistance]], e, c, r, k}. Nothing in it is trusted. */
  receive(pid, m) {
    const P = this.peers[pid]; if (!P || !m || typeof m !== 'object') return;
    P.seen = this.now();
    if (Array.isArray(m.l)) for (const a of m.l.slice(0, 40)) {
      if (!Array.isArray(a) || !Number.isInteger(a[0]) || a[0] <= P.seq || a[0] > P.seq + 600) continue;
      P.seq = a[0];
      const f = num(a[4]) | 0;
      P.q.push({
        seq: a[0], mx: clamp(num(a[1]), -1, 1), my: clamp(num(a[2]), -1, 1), a: num(a[3]) % 7,
        fire: !!(f & 1), ads: !!(f & 2), flip: !!(f & 4), rel: !!(f & 8), g: clamp(num(a[9]), 0, 200), w: clamp(num(a[5]) | 0, 0, 2), vt: num(a[6]),
        edit: typeof a[7] === 'string' ? [a[7], num(a[8])] : null,
      });
    }
    while (P.q.length > 16) { P.ack = P.q.shift().seq; }
    if (num(m.e) > P.ev) P.ev = m.e;
    if (Number.isFinite(m.c) && m.c !== P.c) { P.c = m.c; P.at = this.now(); }
    if (Number.isInteger(m.r)) P.rm = m.r;
    if (Number.isInteger(m.k)) { const k = clamp(m.k, 0, 5); this.sim.skins[pid] = k; this.sim.players[pid].skin = k; }
  }
  tick() {
    const S = this.sim, inputs = [];
    for (let i = 0; i < 2; i++) {
      // One input per tick. Extra ones only repay ticks the player missed, so sending faster gives no speed.
      const P = this.peers[i], l = []; let n = 1;
      if (!P.q.length) P.credit = Math.min(20, P.credit + 1);
      else if (P.q.length > 2 && P.credit > 0) { n = 2; P.credit--; }
      while (n-- && P.q.length) { const q = P.q.shift(); P.ack = q.seq; q.lag = q.vt ? clamp(S.tick + 1 - q.vt, 0, 14) : 0; l.push(q); }
      inputs[i] = l;
    }
    S.step(inputs);
    if (S.phase === 'over' && this.peers.every(p => p.rm === S.matchNo)) S.newMatch();
    for (const e of S.events) { e.k0 = S.tick; this.log.push(e); }
    S.events = [];
    while (this.log.length && this.log[0].k0 < S.tick - 120) this.log.shift();
    if (S.tick % 2 === 0) this.broadcast();
  }
  broadcast() {
    const s = this.sim.pack(), rm = this.peers.map(p => p.rm);
    this.peers.forEach((P, i) => this.send(i, {
      t: 's', me: i, s, a: P.ack, v: this.log.filter(e => e.i > P.ev).slice(-24), c: P.c, h: this.now() - P.at, rm,
    }));
  }
}
