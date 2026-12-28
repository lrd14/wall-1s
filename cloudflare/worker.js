// Cloudflare version of server/server.js: serves the game and referees online matches.
// Every room is its own Durable Object, so both players always reach the same one.
import { DurableObject } from 'cloudflare:workers';
import { Authority } from '../public/js/authority.js';
import { makeCode, cleanCode } from '../public/js/net.js';

const AWAKE = 5000, MEET = 8000, SILENT = 30000, WAIT = 15 * 60000; // drop a player who sends nothing mid-match; close rooms nobody joins

export default {
  async fetch(req, env) {
    const url = new URL(req.url), q = url.searchParams;
    try {
      if (url.pathname === '/health') return Response.json(await selfTest(env, url));
      if (url.pathname !== '/ws') return new Response('Not found', { status: 404 });
      if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      const kind = q.get('kind'), given = cleanCode(q.get('code'));
      if (kind === 'quick') return await env.LOBBY.getByName('lobby').fetch(req);
      const code = kind === 'create' ? (given.length === 5 ? given : makeCode()) : kind === 'pair' ? String(q.get('code')).slice(0, 20) : given || '-';
      q.set('code', code);
      return await env.ROOMS.getByName(code).fetch(new Request(url, req));
    } catch (e) { console.error(e); return Response.json({ ok: false, error: String(e) }, { status: 500 }); }
  },
};

/** Two fake players use the queue, then two more play in a room, all inside the live server. See it at /health. */
async function selfTest(env, url) {
  const code = 'TEST-' + makeCode(), wait = ms => new Promise(r => setTimeout(r, ms)), socks = [];
  const open = async (stub, kind) => {
    const r = await stub.fetch(`${url.origin}/ws?kind=${kind}&code=${code}&map=0`, { headers: { Upgrade: 'websocket' } }), c = { got: [], n: 0 };
    if (!r.webSocket) throw new Error(`no socket, status ${r.status}`);
    r.webSocket.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.t === 's') c.n++; else { c.got.push(m.t); c.code = m.code; } });
    r.webSocket.accept(); socks.push(r.webSocket); return c;
  };
  const line = env.LOBBY.getByName(code), p = await open(line, 'quick'), q = await open(line, 'quick'); await wait(300);
  const queue = p.got.includes('go') && q.got.includes('go') && p.code === q.code;
  const room = env.ROOMS.getByName(code), a = await open(room, 'create'); await wait(100); const b = await open(room, 'join'); await wait(500);
  const n0 = b.n; await wait(1000); const updatesPerSecond = b.n - n0;
  for (const s of socks) try { s.close(1000); } catch { /* closed */ }
  return { ok: queue && a.got.includes('start') && b.got.includes('start') && updatesPerSecond > 20, queue, host: a.got, guest: b.got, updatesPerSecond };
}

const say = (ws, m) => { try { if (ws.readyState === 1) ws.send(JSON.stringify(m)); } catch { /* closing */ } };

/** The queue. Everyone who presses Find a match is connected to this one object, so nobody can be forgotten. */
export class Lobby extends DurableObject {
  line = new Set();
  async fetch() {
    const [client, ws] = Object.values(new WebSocketPair()); ws.accept();
    ws.seen = Date.now(); this.line.add(ws); say(ws, { t: 'wait', code: '' });
    const gone = () => this.line.delete(ws);
    ws.addEventListener('close', gone); ws.addEventListener('error', gone);
    ws.addEventListener('message', () => { ws.seen = Date.now(); this.pair(); }); // waiting players say hello every 2 s
    this.pair();
    return new Response(null, { status: 101, webSocket: client });
  }
  pair() {
    const now = Date.now(), awake = [];
    for (const ws of this.line) { if (now - ws.seen < AWAKE) awake.push(ws); else if (now - ws.seen > SILENT) { this.line.delete(ws); try { ws.close(1000); } catch { /* dead */ } } }
    while (awake.length > 1) {
      const code = 'Q-' + makeCode() + makeCode();
      for (const ws of awake.splice(0, 2)) { this.line.delete(ws); say(ws, { t: 'go', code }); }
    }
  }
}

export class Room extends DurableObject {
  socks = [null, null]; auth = null; pub = false; map = -1; code = ''; key = ''; clock = null;

  async fetch(req) {
    const q = new URL(req.url).searchParams, kind = q.get('kind');
    // A private room is remembered on disk, so the host can leave the page to send the code and come back.
    if (!this.code) {
      const r = await this.ctx.storage.get('room');
      if (r && r.until > Date.now() && !this.code) { this.code = r.code; this.key = r.key; this.map = r.map; }
    }
    const [client, ws] = Object.values(new WebSocketPair()); ws.accept();
    const refuse = m => { this.send(ws, { t: 'err', m }); ws.close(1000); };
    const host = this.socks[0], key = q.get('key') || '';
    if (this.auth) refuse(kind === 'join' ? 'That room is full.' : 'Try again.'); // exactly two players
    else if (kind === 'pair') { // sent here by the queue
      if (this.pub && host) { this.listen(ws, 1); this.begin(); }
      else if (this.code) refuse('Try again.');
      else { this.pub = true; this.code = q.get('code'); this.hold(ws); }
    } else if (kind === 'create') {
      if (this.pub || (this.code && this.key !== key)) refuse('Try again.');
      else {
        if (!this.code) { const map = Number(q.get('map') ?? -1); this.code = q.get('code'); this.key = key; this.map = [0, 1, 2].includes(map) ? map : -1; }
        if (host) { this.socks[0] = null; try { host.close(1000); } catch { /* dead already */ } }
        this.hold(ws);
        const until = Date.now() + WAIT; this.ctx.storage.put('room', { code: this.code, key: this.key, map: this.map, until }); this.ctx.storage.setAlarm(until);
        if (this.socks[1]) this.begin();
      }
    } else if (!this.code || this.pub) refuse('No room with that code.');
    else if (this.socks[1]) refuse('That room is full.');
    else { this.listen(ws, 1); if (host) this.begin(); else this.send(ws, { t: 'away' }); }
    return new Response(null, { status: 101, webSocket: client });
  }
  async alarm() { if (!this.auth) { this.socks.forEach(s => s && this.send(s, { t: 'err', m: 'Nobody came. Try again.' })); this.end(); } }
  /** First player in: show them the code and wait. */
  hold(ws) {
    this.listen(ws, 0); clearTimeout(this.clock); if (!this.pub) this.send(ws, { t: 'wait', code: this.code });
    if (this.pub) this.clock = setTimeout(() => { this.send(ws, { t: 'again' }); this.end(ws); }, MEET); // the other one vanished: back to the queue
  }
  send(ws, m) { say(ws, m); }

  listen(ws, pid) {
    this.socks[pid] = ws; ws.count = 0;
    ws.addEventListener('message', ev => {
      if (++ws.count > 200 || typeof ev.data !== 'string' || ev.data.length > 8192) return; // per-second flood limit
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m?.t === 'in') this.auth?.receive(pid, m);
    });
    const gone = () => { if (this.socks[pid] !== ws) return; if (this.auth || this.pub) this.end(ws); else this.socks[pid] = null; };
    ws.addEventListener('close', gone); ws.addEventListener('error', gone);
  }
  begin() {
    clearTimeout(this.clock); if (!this.pub) { this.ctx.storage.delete('room'); this.ctx.storage.deleteAlarm(); }
    const auth = this.auth = new Authority((pid, m) => this.send(this.socks[pid], m), undefined, this.env.EMPTY_MAP ? null : this.map);
    this.socks.forEach((s, i) => this.send(s, { t: 'start', me: i }));
    let last = Date.now(), acc = 0, sec = last;
    this.clock = setInterval(() => {
      const n = Date.now(); acc = Math.min(acc + n - last, 200); last = n;
      while (acc >= 1000 / 60) { acc -= 1000 / 60; auth.tick(); }
      if (n - sec < 1000) return;
      sec = n; for (const s of this.socks) s.count = 0;
      const i = auth.peers.findIndex(p => n - p.seen > SILENT); if (i >= 0) this.end(this.socks[i]);
    }, 8);
  }
  /** Close the room. The player still here is told the other one left. */
  end(left) {
    clearInterval(this.clock); clearTimeout(this.clock);
    const socks = this.socks; this.socks = [null, null]; this.auth = null;
    for (const s of socks) { if (!s) continue; if (s !== left) this.send(s, { t: 'left' }); try { s.close(1000); } catch { /* already closed */ } }
    if (!this.pub) this.ctx.storage.delete('room');
    this.pub = false; this.code = this.key = '';
  }
}
