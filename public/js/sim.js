// Pure game rules. No DOM, no network. Runs in the browser and on the Node server.
import { MAPS, mapWalls } from './maps.js';
export const TILE = 54, COLS = 11, ROWS = 7;
export const W = TILE * COLS, H = TILE * ROWS;
export const TPS = 60, DT = 1 / TPS;

export const RULES = {
  hp: 200, wood: 500, wallCost: 10, wallHits: 3, stoneHits: 6,
  speed: 100, adsSpeed: 0.6, accel: 16,
  bodyR: 6, hitR: 9, wallHalf: 2,
  handR: 7, // the gun sits this far to the player's right
  pellets: 5, pelletDmg: 40, pelletSpeed: 1300, range: 320, fullDmgRange: 70, minFalloff: 0.2,
  spread: 0.1, adsSpread: 0.065, fireDelay: 0.8,
  swingTime: 0.36, swingHitAt: 0.1, pickReach: 40,
  buildDelay: 0.05, editReach: 88,
  shells: 5, shellTime: 0.42, // reload goes in one shell at a time and shooting interrupts it
  nades: 2, nadeRange: 175, nadeFly: 0.5, nadeFuse: 1.2, nadeR: 46, nadeMax: 85, nadeMin: 25, nadeWall: 2,
  winsNeeded: 3, roundTime: 95, countdown: 3, roundEnd: 2.8,
};
export const STONE = 2; // owner id of map walls: nobody can edit them
export const SHOTGUN = 0, PICKAXE = 1, BLUEPRINT = 2;

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
/** Storm: [seconds into the round, share of the arena still safe]. All four sides move in together. */
export const STORM = [[0, 1], [15, 1], [50, 0.32], [60, 0.32], [80, 0]];
export const STORM_TICK = 0.5, stormDamage = t => t < 60 ? 3 : 6; // health lost per tick outside
export function stormSize(t) { for (let i = 1; i < STORM.length; i++) { const [a, r] = STORM[i - 1], [b, q] = STORM[i]; if (t < b) return r + (q - r) * (t - a) / (b - a); } return 0; }
/** Pixels between a player and the nearest storm wall. Negative = standing in the storm. */
export const stormGap = (p, size) => Math.min(W / 2 * size - Math.abs(p.x - W / 2), H / 2 * size - Math.abs(p.y - H / 2));
export const wallKey = (o, x, y) => o + ',' + x + ',' + y; // o: 0 horizontal, 1 vertical

function rng(seed) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Five pellets on an ellipse: wide across the aim line, short along it. */
export function pelletPattern(seed, aim, ads) {
  const r = rng(seed + 1), rot = r() * Math.PI * 2, a = ads ? RULES.adsSpread : RULES.spread, out = [];
  for (let i = 0; i < RULES.pellets; i++) {
    const t = rot + i * Math.PI * 2 / RULES.pellets, k = 0.85 + r() * 0.15;
    out.push({ ang: aim + Math.cos(t) * a * k, off: 8 + Math.sin(t) * 6 * k });
  }
  return out;
}

export function pelletDamage(dist, offset) {
  const R = RULES;
  const fall = dist <= R.fullDmgRange ? 1
    : 1 - (1 - R.minFalloff) * Math.min(1, (dist - R.fullDmgRange) / (R.range - R.fullDmgRange));
  const o = offset / R.hitR, acc = o <= 0.5 ? 1 : 1 - (o - 0.5) * 0.5;
  return Math.max(1, Math.min(R.pelletDmg, Math.round(R.pelletDmg * fall * acc)));
}

/** Solid rectangles for the sections that remain. Bit 0 = left/top, 1 = middle, 2 = right/bottom. */
export function wallRects(w) {
  if (w._m === w.m) return w._r;
  const s = TILE / 3, h = RULES.wallHalf, r = [];
  for (let i = 0; i < 3; i++) {
    if (!(w.m >> i & 1)) continue;
    let j = i; while (j < 2 && w.m >> (j + 1) & 1) j++;
    const a = i * s, b = (j + 1) * s, X = w.x * TILE, Y = w.y * TILE;
    r.push(w.o ? { x0: X - h, x1: X + h, y0: Y + a, y1: Y + b } : { x0: X + a, x1: X + b, y0: Y - h, y1: Y + h });
    i = j;
  }
  w._m = w.m; w._r = r;
  return r;
}
export const wallCenter = w => w.o ? { x: w.x * TILE, y: (w.y + 0.5) * TILE } : { x: (w.x + 0.5) * TILE, y: w.y * TILE };
export function sectionCenter(w, i) {
  const d = (i + 0.5) * TILE / 3;
  return w.o ? { x: w.x * TILE, y: w.y * TILE + d } : { x: w.x * TILE + d, y: w.y * TILE };
}
/** Distance from a point to the wall's full line (openings ignored). */
export function wallDist(w, px, py) {
  const X = w.x * TILE, Y = w.y * TILE;
  const cx = w.o ? X : clamp(px, X, X + TILE), cy = w.o ? clamp(py, Y, Y + TILE) : Y;
  return Math.hypot(px - cx, py - cy);
}

function segRect(x, y, dx, dy, r) { // entry t in 0..1, or -1
  let t0 = 0, t1 = 1;
  if (Math.abs(dx) < 1e-9) { if (x < r.x0 || x > r.x1) return -1; }
  else { let a = (r.x0 - x) / dx, b = (r.x1 - x) / dx; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); }
  if (Math.abs(dy) < 1e-9) { if (y < r.y0 || y > r.y1) return -1; }
  else { let a = (r.y0 - y) / dy, b = (r.y1 - y) / dy; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); }
  return t0 <= t1 ? t0 : -1;
}
/** First wall hit by a segment: {t, w} or null. */
export function castWalls(walls, x, y, dx, dy) {
  let best = null;
  for (const w of walls.values()) for (const r of wallRects(w)) {
    const t = segRect(x, y, dx, dy, r);
    if (t >= 0 && (!best || t < best.t)) best = { t, w };
  }
  return best;
}
/** Segment against circle: {t, off} or null. off = how far from dead centre. */
export function castCircle(x, y, dx, dy, cx, cy, R) {
  const L = Math.hypot(dx, dy) || 1e-9, ux = dx / L, uy = dy / L, fx = cx - x, fy = cy - y;
  const along = fx * ux + fy * uy, off = Math.abs(fx * uy - fy * ux);
  if (off > R) return null;
  const half = Math.sqrt(R * R - off * off), enter = along - half;
  if (along + half < 0 || enter > L) return null;
  return { t: Math.max(0, enter) / L, off };
}

/** Shots leave from the right shoulder, so peeking round the right side of a wall shows less of you. Never reaches through a wall. */
export function handPos(p, aim, walls) {
  const nx = -Math.sin(aim), ny = Math.cos(aim), R = RULES.handR, h = castWalls(walls, p.x, p.y, nx * (R + 2), ny * (R + 2));
  const d = h ? Math.max(0, h.t * (R + 2) - 2) : R;
  return { x: p.x + nx * d, y: p.y + ny * d, d };
}
/** Aim angle that sends a shot from the right hand through a point. */
export function aimAt(p, x, y, walls) {
  const a = Math.atan2(y - p.y, x - p.x), D = Math.max(16, Math.hypot(x - p.x, y - p.y));
  return a - Math.asin(Math.min(0.9, handPos(p, a, walls).d / D));
}

export function collide(p, walls) {
  const R = RULES.bodyR;
  for (let it = 0; it < 3; it++) {
    let moved = false;
    for (const w of walls.values()) for (const r of wallRects(w)) {
      const nx = clamp(p.x, r.x0, r.x1), ny = clamp(p.y, r.y0, r.y1);
      const dx = p.x - nx, dy = p.y - ny, d2 = dx * dx + dy * dy;
      if (d2 >= R * R) continue;
      if (d2 > 1e-6) { const d = Math.sqrt(d2), k = (R - d) / d; p.x += dx * k; p.y += dy * k; }
      else if (w.o) p.x = p.x < w.x * TILE ? r.x0 - R : r.x1 + R;
      else p.y = p.y < w.y * TILE ? r.y0 - R : r.y1 + R;
      moved = true;
    }
    if (!moved) break;
  }
  p.x = clamp(p.x, R + 2, W - R - 2); p.y = clamp(p.y, R + 2, H - R - 2);
}
/** Movement for one input. Shared by server and client prediction, so both agree. */
export function movePlayer(p, inp, walls) {
  let mx = inp.mx, my = inp.my; const l = Math.hypot(mx, my);
  if (l > 1) { mx /= l; my /= l; }
  const s = RULES.speed * (inp.ads && p.w === SHOTGUN ? RULES.adsSpeed : 1), k = Math.min(1, RULES.accel * DT);
  p.vx += (mx * s - p.vx) * k; p.vy += (my * s - p.vy) * k;
  p.x += p.vx * DT; p.y += p.vy * DT;
  collide(p, walls);
}

/** Grid slot in front of the player. flip (rotate key) turns the piece a quarter turn. */
export function buildTarget(p, aim, flip) {
  const cx = Math.floor(p.x / TILE), cy = Math.floor(p.y / TILE), ax = Math.cos(aim), ay = Math.sin(aim);
  const horizAim = Math.abs(ax) >= Math.abs(ay);
  if (horizAim) {
    const ex = ax > 0 ? cx + 1 : cx;
    if (!flip) {
      const yy = p.y + ay / Math.abs(ax) * Math.abs(ex * TILE - p.x);
      return { o: 1, x: ex, y: clamp(Math.floor(yy / TILE), cy - 1, cy + 1) };
    }
    return { o: 0, x: ax > 0 ? cx + 1 : cx - 1, y: ay > 0 ? cy + 1 : cy };
  }
  const ey = ay > 0 ? cy + 1 : cy;
  if (!flip) {
    const xx = p.x + ax / Math.abs(ay) * Math.abs(ey * TILE - p.y);
    return { o: 0, x: clamp(Math.floor(xx / TILE), cx - 1, cx + 1), y: ey };
  }
  return { o: 1, x: ax > 0 ? cx + 1 : cx, y: ay > 0 ? cy + 1 : cy - 1 };
}
export function slotInMap(o, x, y) {
  return o ? x >= 1 && x < COLS && y >= 0 && y < ROWS : x >= 0 && x < COLS && y >= 1 && y < ROWS;
}
/** '' when the wall can go there, otherwise why not. */
export function placeError(walls, players, p, t, freeWood) {
  if (!slotInMap(t.o, t.x, t.y)) return 'edge';
  if (walls.has(wallKey(t.o, t.x, t.y))) return 'taken';
  if (!freeWood && p.wood < RULES.wallCost) return 'wood';
  for (const q of players) if (!q.dead && wallDist(t, q.x, q.y) < 3) return 'player';
  return '';
}
/** Own wall the player is pointing at, close enough to edit. */
export function editTarget(walls, p, aim, pid) {
  let best = null, bs = 1e9;
  for (const w of walls.values()) {
    if (w.own !== pid) continue;
    const d = wallDist(w, p.x, p.y); if (d > RULES.editReach) continue;
    const c = wallCenter(w), a = Math.abs(angDiff(Math.atan2(c.y - p.y, c.x - p.x), aim));
    if (a > 1.2) continue;
    const s = d + a * 60; if (s < bs) { bs = s; best = w; }
  }
  return best;
}
export function lineClear(walls, a, b) { return !castWalls(walls, a.x, a.y, b.x - a.x, b.y - a.y); }

const SPAWNS = [{ x: TILE * 1.5, y: H / 2, a: 0 }, { x: W - TILE * 1.5, y: H / 2, a: Math.PI }];
export const DRILL_WALLS = [[1, 3, 5], [1, 4, 5], [1, 5, 5], [0, 6, 6], [0, 7, 6]];

export class Sim {
  /** map: index into MAPS, -1 for a random one each match, null for an empty field */
  constructor(mode = 'duel', seed = 1, map = null) {
    this.mapPick = map;
    this.mode = mode; this.practice = mode === 'practice';
    this.tick = 0; this.seed = seed; this.matchNo = 0;
    this.events = []; this.evId = 0; this.walls = new Map(); this.pellets = []; this.nades = []; this.nadeId = 0;
    this.players = []; this.skins = [0, 1];
    this.newMatch();
  }
  emit(e) { e.i = ++this.evId; this.events.push(e); }

  newMatch() { this.matchNo++; this.score = [0, 0]; this.round = 0; this.winner = -1; this.map = this.mapPick === -1 ? Math.random() * MAPS.length | 0 : this.mapPick; this.newRound(); }
  newRound() {
    this.round++; this.walls.clear(); this.pellets = []; this.nades = []; this.roundWinner = -1; this.storm = this.practice ? null : STORM[0][1]; this.stormT = 0;
    const mk = (i, x, y, a) => ({
      id: i, x, y, vx: 0, vy: 0, a, hp: RULES.hp, wood: RULES.wood, w: SHOTGUN, dead: false,
      cd: 0, sw: 0, swHit: 0, bd: 0, am: RULES.shells, rl: 0, gr: RULES.nades, gc: 0, shots: this.players[i]?.shots || 0, skin: this.skins[i] || 0, hist: [], respawn: 0,
    });
    this.players = SPAWNS.map((s, i) => mk(i, s.x, s.y, s.a));
    if (this.practice) {
      this.players[1] = Object.assign(mk(1, TILE * 6.5, TILE * 1.5, Math.PI), { dummy: 'still' });
      this.players[2] = Object.assign(mk(2, TILE * 9.5, H / 2, Math.PI), { dummy: 'move' });
      this.stats = { shots: 0, pellets: 0, hits: 0, best: 0, edits: 0 };
      this.drill = DRILL_WALLS.map(([o, x, y]) => ({ k: wallKey(o, x, y), o, x, y, t: 0 }));
      this.phase = 'play'; this.pt = 0; this.time = 0;
    } else { this.phase = 'count'; this.pt = RULES.countdown; this.time = RULES.roundTime; if (this.map !== null) for (const w of mapWalls(this.map)) this.addWall(w.o, w.x, w.y, STONE).m = w.m; }
    this.emit({ t: 'round', n: this.round });
  }

  addWall(o, x, y, own) {
    const w = { k: wallKey(o, x, y), o, x, y, own, m: 7, hp: own === STONE ? RULES.stoneHits : RULES.wallHits };
    this.walls.set(w.k, w);
    for (const q of this.players) if (!q.dead) collide(q, this.walls);
    return w;
  }

  /** Every important action is checked here, never on the client. */
  applyInput(p, inp) {
    p.a = inp.a;
    if (inp.w !== p.w && inp.w >= 0 && inp.w <= 2) { p.w = inp.w; p.rl = 0; this.emit({ t: 'switch', p: p.id, w: p.w }); }
    if (this.phase !== 'play' || p.dead) return;
    movePlayer(p, inp, this.walls);
    if (inp.edit) this.tryEdit(p, inp.edit[0], inp.edit[1]);
    if (inp.rel) this.startReload(p);
    if (inp.g > 0) this.throwNade(p, inp.a, inp.g);
    if (!inp.fire) return;
    if (p.w === SHOTGUN) this.tryShoot(p, inp);
    else if (p.w === PICKAXE) { if (p.sw <= 0) { p.sw = RULES.swingTime; p.swHit = RULES.swingHitAt; this.emit({ t: 'swing', p: p.id }); } }
    else this.tryBuild(p, inp.a, inp.flip);
  }
  startReload(p) { if (p.w === SHOTGUN && p.rl <= 0 && p.am < RULES.shells) { p.rl = RULES.shellTime; return true; } return false; }
  stepReload(p) {
    if (p.dead || p.dummy || p.w !== SHOTGUN) return;
    if (p.rl <= 0) { if (p.am === 0 && p.cd <= 0) this.startReload(p); return; } // empty gun reloads by itself
    p.rl -= DT; if (p.rl > 0) return;
    p.am++; p.rl = p.am < RULES.shells ? RULES.shellTime : 0; this.emit({ t: 'shell', p: p.id, n: p.am });
  }
  /** Lobbed over walls to a point, then a short fuse. */
  throwNade(p, a, dist) {
    if (p.gr <= 0 || p.gc > 0) return false;
    if (!this.practice) p.gr--; p.gc = 0.8;
    const d = clamp(dist, 24, RULES.nadeRange), q = { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d }; collide(q, this.walls);
    const n = { id: ++this.nadeId, own: p.id, x: q.x, y: q.y, t: 0 }; this.nades.push(n);
    this.emit({ t: 'nade', p: p.id, n: n.id, x0: Math.round(p.x), y0: Math.round(p.y), x: Math.round(q.x), y: Math.round(q.y) });
    return true;
  }
  stepNades() {
    this.nades = this.nades.filter(n => { n.t += DT; if (n.t < RULES.nadeFuse) return true; this.explode(n); return false; });
  }
  explode(n) {
    const R = RULES; this.emit({ t: 'boom', n: n.id, x: Math.round(n.x), y: Math.round(n.y) });
    for (const q of this.players) { // a wall between you and the blast saves you
      const d = Math.hypot(q.x - n.x, q.y - n.y) - R.hitR; if (q.dead || d > R.nadeR || castWalls(this.walls, n.x, n.y, q.x - n.x, q.y - n.y)) continue;
      const dmg = Math.min(q.hp, Math.round(R.nadeMax + (R.nadeMin - R.nadeMax) * clamp(d / R.nadeR, 0, 1))); q.hp -= dmg;
      this.emit({ t: 'hit', p: q.id, b: n.own, d: dmg, x: Math.round(q.x), y: Math.round(q.y), n: 'g' + n.id });
    }
    for (const w of [...this.walls.values()]) {
      if (wallDist(w, n.x, n.y) > R.nadeR * 0.75) continue; const c = wallCenter(w), s = w.own === STONE ? 1 : 0; w.hp -= R.nadeWall;
      this.emit({ t: 'chop', p: -1, k: w.k, x: Math.round(c.x), y: Math.round(c.y), s }); if (w.hp <= 0) { this.walls.delete(w.k); this.emit({ t: 'break', p: -1, k: w.k, m: w.m, s }); }
    }
  }
  tryShoot(p, inp) {
    if (p.cd > 0 || p.am <= 0) return false;
    p.cd = RULES.fireDelay; p.shots++; p.am--; p.rl = 0;
    const seed = p.shots * 31 + p.id * 7 + this.matchNo * 101;
    const lag = clamp(Math.round(inp.lag || 0), 0, 14);
    const g = handPos(p, inp.a, this.walls);
    for (const q of pelletPattern(seed, inp.a, inp.ads))
      this.pellets.push({ x: g.x, y: g.y, ox: g.x, oy: g.y, ux: Math.cos(q.ang), uy: Math.sin(q.ang), first: q.off, go: 0, own: p.id, lag, shot: p.shots });
    if (this.stats) { this.stats.shots++; this.stats.pellets += RULES.pellets; this.stats.cur = 0; }
    this.emit({ t: 'shot', p: p.id, x: Math.round(g.x), y: Math.round(g.y), a: +inp.a.toFixed(3), s: seed, z: inp.ads ? 1 : 0 });
    return true;
  }
  tryBuild(p, aim, flip) {
    if (p.bd > 0) return false;
    const t = buildTarget(p, aim, flip);
    if (placeError(this.walls, this.players, p, t, this.practice)) return false;
    if (!this.practice) p.wood = Math.max(0, p.wood - RULES.wallCost);
    p.bd = RULES.buildDelay;
    const w = this.addWall(t.o, t.x, t.y, p.id);
    this.emit({ t: 'build', p: p.id, k: w.k });
    return true;
  }
  tryEdit(p, k, m) {
    const w = this.walls.get(k);
    if (!w || w.own !== p.id || !(m >= 1 && m <= 7) || (m | 0) !== m || m === w.m) return false;
    if (wallDist(w, p.x, p.y) > RULES.editReach + 12) return false;
    w.m = m;
    for (const q of this.players) if (!q.dead) collide(q, this.walls);
    if (this.stats) this.stats.edits++;
    this.emit({ t: 'edit', p: p.id, k, m });
    return true;
  }
  pickHit(p) {
    const R = RULES.pickReach;
    let h = null; // a small fan, so near misses still count
    for (const d of [0, 0.3, -0.3]) { h = castWalls(this.walls, p.x, p.y, Math.cos(p.a + d) * R, Math.sin(p.a + d) * R); if (h) { h.a = p.a + d; break; } }
    if (!h) return;
    const x = Math.round(p.x + Math.cos(h.a) * R * h.t), y = Math.round(p.y + Math.sin(h.a) * R * h.t);
    h.w.hp--;
    this.emit({ t: 'chop', p: p.id, k: h.w.k, x, y, s: h.w.own === STONE ? 1 : 0 });
    if (h.w.hp <= 0) { this.walls.delete(h.w.k); this.emit({ t: 'break', p: p.id, k: h.w.k, m: h.w.m, s: h.w.own === STONE ? 1 : 0 }); }
  }

  stepPellets() {
    const keep = [];
    for (const b of this.pellets) {
      let L = RULES.pelletSpeed * DT + b.first; b.first = 0;
      L = Math.min(L, RULES.range - b.go);
      const dx = b.ux * L, dy = b.uy * L, wall = castWalls(this.walls, b.x, b.y, dx, dy);
      let hit = null;
      for (const q of this.players) {
        if (q.id === b.own || q.dead) continue;
        const h = b.lag && q.hist[(this.tick - b.lag) & 31] || q; // lag compensation: judge what the shooter saw
        const c = castCircle(b.x, b.y, dx, dy, h.x, h.y, RULES.hitR);
        if (c && (!hit || c.t < hit.t)) hit = { t: c.t, off: c.off, q };
      }
      if (hit && (!wall || hit.t <= wall.t)) {
        const x = b.x + dx * hit.t, y = b.y + dy * hit.t, q = hit.q;
        const d = Math.min(q.hp, pelletDamage(Math.hypot(x - b.ox, y - b.oy), hit.off));
        q.hp -= d;
        if (this.stats) { this.stats.hits++; this.stats.cur += d; this.stats.best = Math.max(this.stats.best, this.stats.cur); }
        this.emit({ t: 'hit', p: q.id, b: b.own, d, x: Math.round(x), y: Math.round(y), n: b.shot });
        continue;
      }
      if (wall) continue;
      b.x += dx; b.y += dy; b.go += L;
      if (b.go < RULES.range && b.x > 0 && b.y > 0 && b.x < W && b.y < H) keep.push(b);
    }
    this.pellets = keep;
  }

  /** inputs[pid] = list of inputs to apply this tick (normally one). */
  step(inputs) {
    this.tick++;
    for (const p of this.players) {
      p.cd = Math.max(0, p.cd - DT); p.bd = Math.max(0, p.bd - DT); p.sw = Math.max(0, p.sw - DT); p.gc = Math.max(0, p.gc - DT); if (this.phase === 'play') this.stepReload(p);
      if (p.swHit > 0) { p.swHit -= DT; if (p.swHit <= 0 && !p.dead && p.w === PICKAXE && this.phase === 'play') this.pickHit(p); }
    }
    for (const p of this.players) {
      if (p.dummy) this.stepDummy(p);
      else for (const inp of inputs[p.id] || []) this.applyInput(p, inp);
      p.hist[this.tick & 31] = { x: p.x, y: p.y };
    }
    this.stepPellets(); this.stepNades();
    this.stepPhase();
  }
  stepDummy(p) {
    if (p.dead) { p.respawn -= DT; if (p.respawn <= 0) { p.dead = false; p.hp = RULES.hp; } return; }
    if (p.dummy === 'move') { const y = H / 2 + Math.sin(this.tick * DT * 1.1) * TILE * 2.6; p.vy = (y - p.y) / DT; p.y = y; collide(p, this.walls); }
  }
  kill(p, by) { p.dead = true; p.hp = 0; this.emit({ t: 'elim', p: p.id, b: by, x: Math.round(p.x), y: Math.round(p.y) }); }
  stepPhase() {
    if (this.practice) {
      for (const p of this.players) if (p.dummy && !p.dead && p.hp <= 0) { this.kill(p, 0); p.respawn = 1.5; }
      for (const d of this.drill) {
        if (this.walls.has(d.k)) { d.t = 0; continue; }
        d.t -= DT;
        if (d.t < -2.5 || this.tick < 3) if (!this.players.some(q => wallDist(d, q.x, q.y) < 12)) { this.addWall(d.o, d.x, d.y, 0); d.t = 0; }
      }
      return;
    }
    if (this.phase === 'count') { this.pt -= DT; if (this.pt <= 0) { this.phase = 'play'; this.emit({ t: 'go' }); } return; }
    if (this.phase === 'play') {
      this.time = Math.max(0, this.time - DT);
      this.stepStorm();
      const [a, b] = this.players;
      if (a.hp <= 0) this.kill(a, 1);
      if (b.hp <= 0) this.kill(b, 0);
      if (a.dead || b.dead) this.endRound(a.dead && b.dead ? -1 : a.dead ? 1 : 0);
      else if (this.time <= 0) this.endRound(a.hp === b.hp ? -1 : a.hp > b.hp ? 0 : 1);
      return;
    }
    if (this.phase === 'end') {
      this.pt -= DT;
      if (this.pt > 0) return;
      const w = this.score.findIndex(s => s >= RULES.winsNeeded);
      if (w >= 0) { this.phase = 'over'; this.winner = w; this.emit({ t: 'match', w }); } else this.newRound();
    }
  }
  stepStorm() {
    const t = RULES.roundTime - this.time; this.storm = stormSize(t); this.stormT += DT;
    if (this.stormT < STORM_TICK) return; this.stormT = 0;
    for (const p of this.players) if (!p.dead && stormGap(p, this.storm) < 0) { const d = Math.min(p.hp, stormDamage(t)); p.hp -= d; this.emit({ t: 'storm', p: p.id, d }); }
  }
  endRound(w) {
    if (w >= 0) this.score[w]++;
    this.roundWinner = w; this.phase = 'end'; this.pt = RULES.roundEnd; this.pellets = []; this.nades = [];
    this.emit({ t: 'roundEnd', w });
  }

  pack() {
    const r = v => Math.round(v * 100) / 100;
    let walls = '';
    for (const w of this.walls.values()) walls += w.o + w.x.toString(36) + w.y.toString(36) + w.own + w.m + w.hp;
    return {
      k: this.tick, ph: this.phase, pt: r(this.pt), tm: Math.ceil(this.time), sc: this.score, rd: this.round, rw: this.roundWinner, wn: this.winner, mn: this.matchNo, mp: this.map, sr: this.storm === null ? null : Math.round(this.storm * 1e4) / 1e4, w: walls,
      p: this.players.map(p => [r(p.x), r(p.y), r(p.vx), r(p.vy), r(p.a), p.hp, p.wood, p.w, r(p.cd), r(p.sw), p.dead ? 1 : 0, p.skin, p.shots, p.am, r(p.rl), p.gr]),
    };
  }
}
/** Read packed walls into an existing map, keeping objects that did not change. */
export function unpackWalls(s, walls) {
  const seen = new Set();
  for (let i = 0; i + 6 <= s.length; i += 6) {
    const o = +s[i], x = parseInt(s[i + 1], 36), y = parseInt(s[i + 2], 36), k = wallKey(o, x, y); seen.add(k);
    let w = walls.get(k); if (!w) walls.set(k, w = { k, o, x, y });
    w.own = +s[i + 3]; w.m = +s[i + 4]; w.hp = +s[i + 5]; w.pend = 0;
  }
  return seen;
}
