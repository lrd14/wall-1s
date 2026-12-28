import assert from 'node:assert';
import { Sim, RULES, TILE, DT, pelletPattern, pelletDamage, buildTarget, aimAt, handPos, stormSize, stormGap, W, H, SHOTGUN, PICKAXE, BLUEPRINT, COLS, ROWS, slotInMap, castWalls } from '../public/js/sim.js';
import { Bot } from '../public/js/bot.js';
import { Authority } from '../public/js/authority.js';
import { MAPS, mapWalls } from '../public/js/maps.js';
const idle = o => ({ mx: 0, my: 0, a: 0, fire: false, ads: false, flip: false, w: 0, edit: null, ...o });
const live = () => { const s = new Sim(); while (s.phase !== 'play') s.step([[idle()], [idle({ a: Math.PI })]]); s.events = []; return s; };
const run = (s, n, a, b) => { for (let i = 0; i < n; i++) s.step([[idle(a)], [idle({ a: Math.PI, ...b })]]); };
const ok = (n, f) => { f(); console.log('ok  ' + n); };

ok('equal start: 200 hp, 500 wood, mirrored spawns', () => { const [a, b] = new Sim().players; assert.equal(a.hp, 200); assert.equal(b.hp, 200); assert.equal(a.wood, 500); assert.equal(b.wood, 500); assert.equal(a.x, W - b.x); assert.equal(a.y, b.y); });
ok('5 pellets, 200 max, falls with range', () => { assert.equal(pelletPattern(3, 0).length, 5); assert.equal(pelletDamage(10, 0) * 5, 200); assert(pelletDamage(300, 0) < pelletDamage(150, 0)); });
ok('one point-blank shot does 200, never more', () => { const s = live(), [a, b] = s.players; b.x = a.x + 26; b.y = a.y; s.step([[idle({ fire: true, a: aimAt(a, b.x, b.y, s.walls) })], [idle()]]); assert.equal(s.pellets.length + s.events.filter(e => e.t === 'hit').length, 5); run(s, 10); assert.equal(s.events.filter(e => e.t === 'hit').reduce((n, e) => n + e.d, 0), 200); assert.equal(b.hp, 0); assert.deepEqual(s.score, [1, 0]); });
ok('pellets hit separate targets', () => { const s = new Sim('practice'), p = s.players[0]; const [, d1, d2] = s.players; d2.dummy = d1.dummy = 'still'; p.x = 300; p.y = 300; s.walls.clear(); s.drill = []; d1.x = 480; d1.y = 288; d2.x = 480; d2.y = 312; const hit = new Set(); for (let i = 0; i < 400; i++) { s.step([[idle({ fire: true, a: aimAt(p, 480, 300, s.walls) })]]); d1.hp = d2.hp = 200; } s.events.filter(e => e.t === 'hit').forEach(e => hit.add(e.n + ':' + e.p)); const byShot = {}; for (const h of hit) { const [n, q] = h.split(':'); (byShot[n] ||= new Set()).add(q); } assert(Object.values(byShot).some(v => v.size === 2)); });
ok('0.8s between shots', () => { const s = live(); s.players[1].y = 20; let t = []; for (let i = 0; i < 200; i++) { s.step([[idle({ fire: true })], [idle()]]); for (const e of s.events) if (e.t === 'shot') t.push(s.tick); s.events = []; } assert(Math.abs((t[1] - t[0]) * DT - 0.8) < 0.04); });
ok('wall costs 10, 50 walls max, wood never negative', () => { const s = live(), p = s.players[0]; let n = 0; for (let y = 0; y < 7; y++) for (let x = 0; x < 10; x++) { p.x = (x + .5) * TILE; p.y = (y + .5) * TILE; p.bd = 0; if (s.tryBuild(p, 0, false)) n++; assert(p.wood >= 0); } assert.equal(n, 50); assert.equal(p.wood, 0); });
ok('no overlap, no build outside map', () => { const s = live(), p = s.players[0]; assert(s.tryBuild(p, 0)); p.bd = 0; assert(!s.tryBuild(p, 0)); assert.equal(p.wood, 490); p.x = TILE * .5; p.bd = 0; assert(!s.tryBuild(p, Math.PI)); });
ok('rotate changes orientation', () => { const p = { x: 100, y: 100 }; assert.notEqual(buildTarget(p, 0, false).o, buildTarget(p, 0, true).o); });
ok('exactly 3 pickaxe hits break a wall', () => { const s = live(), p = s.players[0]; p.x = TILE * 3 - 14; s.addWall(1, 3, Math.floor(p.y / TILE), 1); let hits = 0, broke = 0; for (let i = 0; i < 200 && !broke; i++) { s.step([[idle({ w: PICKAXE, fire: true })], [idle()]]); for (const e of s.events) { if (e.t === 'chop') hits++; if (e.t === 'break') broke = hits; } s.events = []; } assert.equal(broke, 3); });
ok('pickaxe never hurts players', () => { const s = live(), [a, b] = s.players; b.x = a.x + 20; run(s, 120, { w: PICKAXE, fire: true }); assert.equal(b.hp, 200); });
ok('only owner edits; mask checked; walk through opening', () => { const s = live(), [a, b] = s.players, w = s.addWall(1, 3, Math.floor(a.y / TILE), 0); b.x = a.x + 40; assert(!s.tryEdit(b, w.k, 5)); assert(!s.tryEdit(a, w.k, 0)); assert(!s.tryEdit(a, w.k, 9)); run(s, 90, { mx: 1 }); assert(a.x < 3 * TILE); assert(s.tryEdit(a, w.k, 5)); run(s, 25, { mx: 1 }); assert(a.x > 3 * TILE); assert(s.tryEdit(a, w.k, 7)); assert.equal(w.m, 7); });
ok('best of 5: first to 3, then reset', () => { const s = live(); let g = 0; while (s.phase !== 'over' && g++ < 9999) { if (s.phase === 'play') s.players[1].hp = 0; run(s, 1); } assert.deepEqual(s.score, [3, 0]); assert.equal(s.winner, 0); s.newMatch(); assert.deepEqual(s.score, [0, 0]); assert.equal(s.players[0].wood, 500); });
ok('round reset clears walls, wood, hp', () => { const s = live(); s.tryBuild(s.players[0], 0); s.players[1].hp = 0; run(s, 1); while (s.phase !== 'play') run(s, 1); assert.equal(s.walls.size, 0); assert.equal(s.players[0].wood, 500); assert.equal(s.players[1].hp, 200); });
ok('referee: flood of inputs gives no speed; junk ignored', () => {
  const go = per => { const A = new Authority(() => {}, undefined, null); while (A.sim.phase !== 'play') A.tick(); const x = A.sim.players[0].x; let q = 0; for (let i = 0; i < 90; i++) { const l = []; for (let j = 0; j < per; j++) l.push([++q, 5, 0, 0, 0, 0, 0]); A.receive(0, { l }); A.receive(1, { l: [['x'], null, [NaN]], e: 'z' }); A.tick(); } return A.sim.players[0].x - x; };
  const n = go(1), f = go(5); assert(f <= n * 1.25, `${f} vs ${n}`);
});
ok('maps: mirrored, walls in bounds, no spawn trapped, every cell reachable on foot', () => {
  MAPS.forEach((m, i) => {
    const ws = mapWalls(i), has = new Map(ws.map(w => [[w.o, w.x, w.y] + '', w.m])); assert(ws.length >= 10, m.name);
    for (const w of ws) { assert(slotInMap(w.o, w.x, w.y)); assert(has.has([w.o, w.o ? COLS - w.x : COLS - 1 - w.x, w.y] + '')); }
    const seen = new Set(['1,3']), q = [[1, 3]]; while (q.length) { const [x, y] = q.pop(); for (const [nx, ny, k] of [[x + 1, y, [1, x + 1, y]], [x - 1, y, [1, x, y]], [x, y + 1, [0, x, y + 1]], [x, y - 1, [0, x, y]]]) if (nx >= 0 && ny >= 0 && nx < COLS && ny < ROWS && has.get(k + '') !== 7 && !seen.has(nx + ',' + ny)) { seen.add(nx + ',' + ny); q.push([nx, ny]); } }
    assert.equal(seen.size, COLS * ROWS, m.name);
    const s = new Sim('duel', 1, i); assert(castWalls(s.walls, s.players[0].x, s.players[0].y, 700, 0), m.name + ': spawns must not see each other');
  });
});
ok('stone takes exactly 6 hits, cannot be edited, comes back next round', () => { const s = new Sim('duel', 1, 0); while (s.phase !== 'play') run(s, 1); const n = s.walls.size, p = s.players[0], w = s.walls.get('1,3,3'); p.x = 3 * TILE - 14; assert(!s.tryEdit(p, w.k, 5)); s.events = []; for (let i = 0; i < 600 && s.walls.has(w.k); i++) run(s, 1, { w: PICKAXE, fire: true }); assert.equal(s.events.filter(e => e.t === 'chop').length, 6); assert.equal(s.walls.size, n - 1); s.players[1].hp = 0; run(s, 1); while (s.phase !== 'play') run(s, 1); assert.equal(s.walls.size, n); });
ok("thin wall: only 2 px each side of the grid line stop a shot", () => { const s = live(); s.addWall(0, 4, 3, 0); for (const [d, hit] of [[1.5, true], [2.6, false]]) assert.equal(!!castWalls(s.walls, 180, 3 * TILE - d, 150, 0), hit); });
ok('arena is 7 tall, player is one wall section wide', () => { assert.equal(ROWS, 7); assert.equal(RULES.hitR * 2, TILE / 3); });
ok('right-hand peek: right side of a wall shoots while the body stays behind it, left side does not', () => {
  const shot = side => { const s = live(), [a, b] = s.players; a.x = 200; a.y = 189; b.x = 380; b.y = 189; const w = s.addWall(1, 5, 3, 1); w.m = 2; // only the middle section stands: y 180-198
    a.y = b.y = 189 + side * 13; const t = Math.abs(a.y - 189); assert(t > 9); const clear = q => !castWalls(s.walls, q.x, q.y, 100, 0); a.y = 189 + side * 5; return clear(handPos(a, 0, s.walls)); };
  assert(shot(1)); assert(!shot(-1));
  const s = live(), a = s.players[0]; s.addWall(0, 3, 3, 1); a.x = 190; a.y = 3 * TILE - 8; assert(handPos(a, 0, s.walls).y < 3 * TILE - RULES.wallHalf, 'hand never goes through a wall');
});
ok('storm: waits, closes to nothing, hurts only outside, ends every round', () => { assert.equal(stormSize(10), 1); assert(stormSize(40) < stormSize(20)); assert.equal(stormSize(85), 0); for (const q of [[20, H / 2], [W - 20, H / 2], [W / 2, 20], [W / 2, H - 20]]) assert(stormGap({ x: q[0], y: q[1] }, 0.6) < 0); assert(stormGap({ x: W / 2 + 80, y: H / 2 + 50 }, 0.32) > 0); const s = live(), [a, b] = s.players; b.x = W / 2; b.y = H / 2; run(s, 60 * 14); assert.equal(a.hp, 200); let n = 0; while (s.phase === 'play' && n++ < 9999) run(s, 1); assert.equal(s.score[1], 1); assert(n / 60 < 82); });
ok('5 shells, then reload one by one, shooting interrupts', () => { const s = live(), [a, b] = s.players; b.y = 20; s.time = 95; let n = 0; for (let i = 0; i < 60 * 3.9; i++) run(s, 1, { fire: true }); n = s.events.filter(e => e.t === 'shot' && e.p === 0).length; assert.equal(n, 5); assert.equal(a.am, 0); run(s, 80); assert(a.am >= 1 && a.am < 5); const m = a.am; run(s, 1, { fire: true }); assert.equal(a.am, m - 1); assert.equal(a.rl, 0); run(s, 1, { rel: true }); run(s, 60 * 3); assert.equal(a.am, 5); });
ok('grenade: 2 a round, over walls, wall blocks the blast, 85 max, breaks nearby walls', () => {
  const s = live(), [a, b] = s.players; a.x = 100; a.y = 189; b.x = 220; b.y = 189; s.addWall(1, 3, 3, 1); run(s, 1, { g: 120 }); assert.equal(a.gr, 1); run(s, 80); assert.equal(b.hp, 200 - RULES.nadeMax); assert.equal(a.hp, 200);
  const t = live(), [c, d] = t.players; c.x = 60; c.y = 189; d.x = 185; d.y = 189; t.addWall(1, 3, 3, 1); run(t, 1, { g: 82 }); run(t, 80); assert.equal(d.hp, 200, 'covered'); assert.equal(t.walls.get('1,3,3').hp, 1);
  run(t, 1, { g: 82 }); run(t, 80); assert.equal(t.walls.size, 0); assert.equal(c.gr, 0); run(t, 1, { g: 82 }); assert.equal(t.nades.length, 0);
});
ok('every bot level edits its wall to shoot, then closes it; no pointless edits at stone', () => {
  for (const lvl of ['easy', 'medium', 'hard']) {
    let peeks = 0, shut = 0; for (let n = 0; n < 20; n++) { const s = live(), [p, q] = s.players, B = new Bot(s, 1, lvl); p.x = 4.5 * TILE; p.y = q.y = 3.5 * TILE; q.x = 6.4 * TILE; const w = s.addWall(1, 6, 3, 1); let open = 0; for (let i = 0; i < 60 * 9 && s.phase === 'play'; i++) { p.hp = 200; s.step([[idle()], [B.input()]]); for (const e of s.events) if (e.t === 'edit' && e.k === w.k) { if (e.m !== 7) open = 1; else if (open === 2) { shut++; i = 9999; } } else if (e.t === 'shot' && open === 1) { open = 2; peeks++; } s.events = []; } }
    assert(peeks >= 12, `${lvl} peeks ${peeks}/20`); assert(shut >= 5, `${lvl} shuts ${shut}`); console.log(`    ${lvl}: ${peeks}/20 edit-and-shoot, ${shut} closed again`);
  }
  let bad = 0; for (let n = 0; n < 10; n++) { const s = live(), [p, q] = s.players, B = new Bot(s, 1, 'hard'); p.x = 4.5 * TILE; p.y = q.y = 3.5 * TILE; q.x = 6.4 * TILE; s.addWall(1, 6, 3, 1); for (let y = 0; y < ROWS; y++) s.addWall(1, 5, y, 2); for (let i = 0; i < 60; i++) { s.step([[idle()], [B.input()]]); for (const e of s.events) if (e.t === 'edit') bad++; s.events = []; } } assert.equal(bad, 0);
});
ok('bot waits behind cover before it swings', () => {
  for (const [lvl, min] of [['easy', 6], ['medium', 4.5], ['hard', 3]]) { let first = 1e9, swung = 0; for (let n = 0; n < 12; n++) { const s = live(), [p, q] = s.players, B = new Bot(s, 1, lvl); q.gr = 0; p.x = 3.5 * TILE; p.y = 3.5 * TILE; q.x = 6 * TILE; q.y = p.y; for (const [o, x, y] of [[1, 3, 3], [1, 4, 3], [0, 3, 3], [0, 3, 4]]) s.addWall(o, x, y, 0); const t0 = s.tick; for (let i = 0; i < 60 * 25; i++) { s.step([[idle()], [B.input()]]); if (s.events.some(e => e.t === 'swing')) { swung++; first = Math.min(first, (s.tick - t0) * DT); break; } s.events = []; } } assert(swung >= 10, lvl + ' still attacks in the end: ' + swung); assert(first >= min, `${lvl} swung after ${first}`); console.log(`    ${lvl}: earliest swing ${first.toFixed(1)}s`); }
});
const tally = {};
for (const [a, b] of [['hard', 'medium'], ['medium', 'easy'], ['hard', 'easy'], ['hard', 'hard']]) {
  const w = [0, 0], ev = {}; let rounds = 0, ticks = 0;
  for (let m = 0; m < 8; m++) { const s = new Sim('duel', m, m % 3), B = [new Bot(s, 0, a), new Bot(s, 1, b)]; while (s.phase !== 'over' && s.tick < 60 * 900) { s.step([[B[0].input()], [B[1].input()]]); for (const e of s.events) { const k = (e.p === 0 ? 'A.' : 'B.') + e.t; ev[k] = (ev[k] || 0) + 1; if (e.t === 'roundEnd') rounds++; } s.events = []; } w[0] += s.score[0]; w[1] += s.score[1]; ticks += s.tick; }
  console.log(`    bots ${a} vs ${b}: rounds ${w[0]}-${w[1]}, avg ${(ticks / 60 / rounds).toFixed(1)}s/round`, JSON.stringify(ev)); tally[a + b] = w;
}
assert(tally.hardmedium[0] > tally.hardmedium[1]); assert(tally.mediumeasy[0] > tally.mediumeasy[1]);
console.log('all good');
