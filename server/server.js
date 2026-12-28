// Serves the game and referees online matches over WebSocket.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Authority } from '../public/js/authority.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' };
const PORT = process.env.PORT || 3000;

const server = http.createServer(async (req, res) => {
  try {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, url === '/' ? 'index.html' : url);
    if (!file.startsWith(ROOT + path.sep)) throw 0;
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(body);
  } catch { res.writeHead(404); res.end('Not found'); }
});

const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const rooms = new Map(); // code -> {code, pub, socks: [a, b], auth}
const send = (ws, m) => { if (ws && ws.readyState === 1 && ws.bufferedAmount < 65536) ws.send(JSON.stringify(m)); };

function openRoom(ws, pub, map = -1) {
  let code; do code = Array.from({ length: 5 }, () => ABC[Math.random() * ABC.length | 0]).join(''); while (rooms.has(code));
  const r = { code, pub, map, socks: [ws], auth: null }; rooms.set(code, r); ws.room = r; ws.pid = 0;
  send(ws, { t: 'wait', code });
}
function enterRoom(ws, r) {
  ws.room = r; ws.pid = 1; r.socks[1] = ws;
  r.auth = new Authority((pid, m) => send(r.socks[pid], m), undefined, process.env.EMPTY_MAP ? null : r.map);
  r.socks.forEach((s, i) => send(s, { t: 'start', me: i }));
}
function leave(ws) {
  const r = ws.room; if (!r) return; ws.room = null; rooms.delete(r.code);
  for (const s of r.socks) if (s && s !== ws) { send(s, { t: 'left' }); s.room = null; }
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8192 });
wss.on('connection', ws => {
  ws.count = 0; ws.alive = true;
  ws.on('error', () => {});
  ws.on('pong', () => { ws.alive = true; });
  ws.on('close', () => leave(ws));
  ws.on('message', raw => {
    if (++ws.count > 200) return; // per-second flood limit
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'in') return ws.room?.auth?.receive(ws.pid, m);
    if (m.t !== 'join' || ws.room) return;
    if (m.kind === 'quick') { const r = [...rooms.values()].find(r => r.pub && !r.auth); return r ? enterRoom(ws, r) : openRoom(ws, true); }
    if (m.kind === 'create') return openRoom(ws, false, [0, 1, 2].includes(m.map) ? m.map : -1);
    const r = rooms.get(String(m.code || '').toUpperCase());
    if (!r) return send(ws, { t: 'err', m: 'No room with that code.' });
    if (r.auth) return send(ws, { t: 'err', m: 'That room is full.' }); // exactly two players
    enterRoom(ws, r);
  });
});
setInterval(() => { for (const ws of wss.clients) ws.count = 0; }, 1000);
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 10000);

let last = performance.now(), acc = 0;
setInterval(() => {
  const n = performance.now(); acc = Math.min(acc + n - last, 200); last = n;
  while (acc >= 1000 / 60) { acc -= 1000 / 60; for (const r of rooms.values()) if (r.auth) r.auth.tick(); }
}, 5);

server.listen(PORT, () => console.log(`Wall 1s on http://localhost:${PORT}`));
