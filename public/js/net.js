// Two ways online, same game packets:
//  - WebSocket to server/server.js or cloudflare/worker.js (the server is the referee)
//  - claude.ai room, when the page is hosted as an artifact (the room creator's browser is the referee)
import { Authority } from './authority.js';

const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const makeCode = () => Array.from({ length: 5 }, () => ABC[Math.random() * ABC.length | 0]).join('');
export const cleanCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

let roomP;
function getRoom() {
  if (!window.claude?.use) return Promise.resolve(null);
  return roomP ||= window.claude.use('room').catch(() => null);
}
export const hosted = () => !!window.claude?.use;

/** cb: {status(text, code), start(link), error(text)}. Returns {cancel}. */
/** map only matters for the player who makes a private room; quick matches use a random one. */
export function goOnline(kind, code, map, cb) { return hosted() ? viaRoom(kind, code, map, cb) : viaSocket(kind, code, map, cb); }

function viaSocket(kind, code, map, cb) {
  let live = false, dead = false, ws, waiting = false, retry, mode = kind;
  const key = makeCode() + makeCode();
  const hello = setInterval(() => { if (waiting && mode === 'quick' && ws?.readyState === 1) ws.send('{"t":"here"}'); }, 2000); // tells the queue this player is awake
  const stop = () => { dead = true; clearTimeout(retry); clearInterval(hello); ws?.close(); };
  const link = { every: 2, delay: 5, onmsg() {}, onleft() {}, send: m => { if (ws.readyState === 1 && ws.bufferedAmount < 20000) ws.send(JSON.stringify(m)); }, close: stop };
  const requeue = () => { const s = ws; ws = null; s?.close(); mode = 'quick'; code = ''; clearTimeout(retry); retry = setTimeout(open, 500); };
  const open = () => {
    const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws?' + new URLSearchParams({ kind: mode, code: code || '', map: map ?? -1, key });
    const s = ws = new WebSocket(url);
    s.onopen = () => s.send(JSON.stringify({ t: 'join', kind: mode, code, map }));
    s.onmessage = ev => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (dead || s !== ws) return;
      if (m.t === 's') link.onmsg(m);
      else if (m.t === 'wait') { waiting = true; if (kind === 'create') code = m.code; cb.status(kind === 'quick' ? 'Looking for a rival… Someone else must press Find a match too.' : 'Waiting for your friend…', kind === 'quick' ? '' : m.code); }
      else if (m.t === 'go') { mode = 'pair'; code = m.code; cb.status('Rival found!', ''); open(); s.close(); }
      else if (m.t === 'again') requeue();
      else if (m.t === 'away') { waiting = true; cb.status('Your friend left the game page. Waiting for them to come back…', ''); }
      else if (m.t === 'start') { live = true; clearInterval(hello); cb.start(link); }
      else if (m.t === 'left') link.onleft();
      else if (m.t === 'err') { if (mode === 'pair') return requeue(); stop(); cb.error(m.m); }
    };
    s.onclose = () => {
      if (dead || s !== ws) return;
      if (live) { dead = true; link.onleft(); }
      else if (mode === 'pair') requeue();
      else if (waiting) retry = setTimeout(open, 1000); // phones cut the connection when you switch apps: come back to the same room
      else { stop(); cb.error('Cannot reach the game server.'); }
    };
  };
  cb.status('Connecting…');
  try { open(); } catch { setTimeout(() => cb.error('No game server here.')); }
  return { cancel: stop };
}

/** 60 Hz clock that keeps running when the tab is in the background. */
function ticker(fn) {
  let last = performance.now(), acc = 0, worker, iv;
  const beat = () => { const n = performance.now(); acc = Math.min(acc + n - last, 250); last = n; while (acc >= 1000 / 60) { acc -= 1000 / 60; fn(); } };
  try {
    const url = URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),8)'], { type: 'text/javascript' }));
    worker = new Worker(url); worker.onmessage = beat; worker.onerror = () => { iv ||= setInterval(beat, 8); };
  } catch { iv = setInterval(beat, 8); }
  return () => { worker?.terminate(); clearInterval(iv); };
}

function viaRoom(kind, code, map, cb) {
  let off = [], over = false, room = null, lobby = null, stop = null;
  const cleanup = () => { over = true; off.forEach(f => f()); off = []; stop?.(); room?.leave().catch(() => {}); lobby?.presence({ q: null, inv: null }).catch(() => {}); };
  const fail = m => { if (over) return; cleanup(); cb.error(m); };
  const timers = []; const later = (f, ms) => { const t = setTimeout(f, ms); timers.push(t); off.push(() => clearTimeout(t)); };

  async function host(c) {
    room = await lobby.join('box-' + c.toLowerCase()); if (over) return room.leave();
    if (room.peers().some(p => p.presence.host)) return fail('That code is taken. Try again.');
    let guest = null, auth = null;
    room.presence({ host: 1, guest: null });
    const link = { every: 2, delay: 4, onmsg() {}, onleft() {}, close: cleanup, send: m => auth.receive(0, m) };
    off.push(room.onPeers(({ peers }) => {
      if (over) return;
      if (!guest) {
        const g = peers.find(p => !p.sameTab && p.kind === 'viewer' && p.presence.join); if (!g) return;
        guest = g.peer;
        auth = new Authority((pid, m) => { if (pid === 0) link.onmsg(m); else room.presence({ s: m }).catch(() => {}); }, () => performance.now(), kind === 'create' ? map : -1);
        room.presence({ guest });
        lobby.presence({ q: null, inv: null }).catch(() => {});
        cb.start(link); stop = ticker(() => auth.tick());
      } else {
        const g = peers.find(p => p.peer === guest);
        if (!g) { stop?.(); link.onleft(); } else if (g.presence.in) auth.receive(1, g.presence.in);
      }
    }, () => link.onleft()));
  }
  async function guest(c) {
    room = await lobby.join('box-' + c.toLowerCase()); if (over) return room.leave();
    let started = false;
    const link = { every: 2, delay: 7, onmsg() {}, onleft() {}, close: cleanup, send: m => room.presence({ in: m }).catch(() => {}) };
    const me = () => room.peers().find(p => p.sameTab)?.peer;
    room.presence({ join: 1 });
    off.push(room.onPeers(({ peers }) => {
      if (over) return;
      const h = peers.find(p => !p.sameTab && p.presence.host);
      if (!started) {
        if (!h || !h.presence.guest) return;
        if (h.presence.guest !== me()) return fail('That room is full.');
        started = true; cb.start(link);
      }
      if (!h) return link.onleft();
      if (h.presence.s) link.onmsg(h.presence.s);
    }, () => link.onleft()));
    later(() => { if (!started) fail('No room with that code.'); }, 9000);
  }
  function quick() {
    const t0 = Date.now(); let busy = false;
    lobby.presence({ q: t0 });
    const look = () => {
      if (over || busy) return;
      const all = lobby.peers().filter(p => p.kind === 'viewer' && Number.isFinite(p.presence.q)), me = lobby.peers().find(p => p.sameTab); if (!me) return;
      const inv = lobby.peers().find(p => !p.sameTab && p.presence.inv && p.presence.inv.to === me.peer);
      if (inv) { busy = true; lobby.presence({ q: null }); guest(cleanCode(inv.presence.inv.code)).catch(e => fail(why(e))); return; }
      all.sort((a, b) => a.presence.q - b.presence.q || (a.peer < b.peer ? -1 : 1));
      const i = all.findIndex(p => p.sameTab);
      if (i >= 0 && i % 2 === 0 && all[i + 1]) { // earlier in line: open the room and invite the next one
        busy = true; const c = makeCode(), to = all[i + 1].peer;
        host(c).then(() => lobby.presence({ inv: { to, code: c } })).catch(e => fail(why(e)));
      }
    };
    off.push(lobby.onPeers(look)); const iv = setInterval(look, 1000); off.push(() => clearInterval(iv));
  }
  const why = e => e?.code === 'not_permitted' || e?.code === 'not_granted' ? 'Online needs a signed-in player this page is shared with.' : 'Connection failed. Try again.';

  (async () => {
    cb.status('Connecting…');
    lobby = await Promise.race([getRoom(), new Promise(r => setTimeout(() => r(null), 15000))]);
    if (over) return;
    if (!lobby) return fail('Online needs a signed-in player this page is shared with.');
    for (let i = 0; i < 50 && !lobby.connected() && !over; i++) await new Promise(r => setTimeout(r, 100));
    if (over) return;
    if (kind === 'quick') { cb.status('Looking for a rival…'); quick(); }
    else if (kind === 'create') { const c = makeCode(); await host(c); if (!over) cb.status('Waiting for your friend…', c); }
    else { cb.status('Joining…'); await guest(code); }
  })().catch(e => fail(why(e)));
  return { cancel: cleanup };
}
