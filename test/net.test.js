// Two real clients, real server, fake 55 ms each way.
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
import { aimAt } from '../public/js/sim.js';
import { NetSession } from '../public/js/session.js';
const PORT = 3977, LAG = 55, wait = ms => new Promise(r => setTimeout(r, ms));
const HOST = process.env.HOST_URL || `ws://localhost:${PORT}`; // HOST_URL tests a server that is already running
const srv = process.env.HOST_URL ? null : spawn(process.execPath, ['server/server.js'], { env: { ...process.env, PORT, EMPTY_MAP: '1' }, stdio: 'ignore' });
await wait(600);
function client(join) {
  const ws = new WebSocket(`${HOST}/ws?${new URLSearchParams(join)}`), c = { msgs: [], inp: { mx: 0, my: 0, a: 0, fire: false, w: 0 } };
  const link = { every: 2, delay: 5, onmsg() {}, onleft() { c.left = true; }, send: m => setTimeout(() => ws.readyState === 1 && ws.send(JSON.stringify(m)), LAG), close: () => ws.close() };
  ws.on('open', () => ws.send(JSON.stringify({ t: 'join', ...join })));
  ws.on('message', r => setTimeout(() => { const m = JSON.parse(r); if (m.t === 's') link.onmsg(m); else { c.msgs.push(m); if (m.t === 'wait') c.code = m.code; if (m.t === 'left') link.onleft(); if (m.t === 'start') c.s = new NetSession(link); } }, LAG));
  let last = performance.now(), acc = 0; c.iv = setInterval(() => { const n = performance.now(); acc += n - last; last = n; while (acc > 1000 / 60) { acc -= 1000 / 60; if (c.s) { c.s.step({ edit: null, ...c.inp }); c.inp.edit = null; (c.ev ||= []).push(...c.s.drain()); } } }, 4);
  c.ws = ws; return c;
}
try {
  const a = client({ kind: 'create' }); await wait(400); assert.equal(a.code.length, 5);
  const b = client({ kind: 'join', code: a.code }); await wait(400);
  const c = client({ kind: 'join', code: a.code }); await wait(300); assert.match(c.msgs[0].m, /full/); clearInterval(c.iv); c.ws.close();
  b.inp.a = Math.PI; await wait(3400); assert.equal(a.s.view(1).phase, 'play');
  const x0 = a.s.view(1).players[0].x; let worst = 0;
  a.inp.mx = 1; const t = setInterval(() => { worst = Math.max(worst, Math.hypot(a.s.err.x, a.s.err.y)); }, 8);
  await wait(60); assert(a.s.view(1).players[0].x > x0, 'moves before the server could reply'); await wait(700); a.inp.mx = 0; await wait(600); clearInterval(t);
  const pa = a.s.view(1).players[0], pb = b.s.view(1).players[0]; assert(Math.hypot(pa.x - pb.x, pa.y - pb.y) < 1.5); console.log('ok  movement synced, worst correction', worst.toFixed(1), 'px; ping', Math.round(a.s.ping));
  a.inp.w = 2; a.inp.fire = true; await wait(50); assert.equal(a.s.walls.size, 1); a.inp.fire = false; await wait(400);
  assert.equal(b.s.walls.size, 1); assert.equal(b.s.view(1).players[0].wood, 490); assert.equal(a.s.view(1).players[0].wood, 490); console.log('ok  build shown at once, synced, 10 wood');
  const k = [...a.s.walls.keys()][0]; b.inp.edit = [k, 5]; await wait(400); assert.equal(a.s.walls.get(k).m, 7); a.inp.edit = [k, 5]; await wait(400); assert.equal(b.s.walls.get(k).m, 5); console.log('ok  owner edit synced, rival edit refused');
  b.inp.mx = -1; for (let i = 0; i < 60 && b.s.view(1).players[1].x - pa.x > 130; i++) await wait(50); b.inp.mx = 0; await wait(300);
  const v = a.s.view(1), [p, q] = v.players; a.inp.w = 0; a.inp.a = aimAt(p, q.x, q.y, a.s.walls); a.inp.fire = true; await wait(60); a.inp.fire = false; await wait(500);
  assert(b.s.view(1).players[1].hp < 200); assert.equal(a.s.view(1).players[1].hp, b.s.view(1).players[1].hp); console.log('ok  damage synced through the opening:', 200 - b.s.view(1).players[1].hp);
  assert.equal(a.ev.filter(e => e.t === 'shot').length, 1); assert.equal(b.ev.filter(e => e.t === 'shot').length, 1);
  a.ws.close(); clearInterval(a.iv); await wait(300); assert(b.s.left); console.log('ok  leave noticed'); clearInterval(b.iv); b.ws.close();
  if (!srv) { console.log('all good (the Cloudflare queue is checked by /health)'); process.exit(0); }
  const d = client({ kind: 'quick' }); await wait(200); const e = client({ kind: 'quick' }); await wait(500); assert(d.s && e.s); console.log('ok  matchmaking pairs two');
  clearInterval(d.iv); clearInterval(e.iv); d.ws.close(); e.ws.close(); console.log('all good');
} finally { srv?.kill(); }
process.exit(0);
