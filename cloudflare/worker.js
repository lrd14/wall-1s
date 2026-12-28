// Cloudflare version of server/server.js: serves the game and referees online matches.
// Every room is its own Durable Object, so both players always reach the same one.
import { DurableObject } from 'cloudflare:workers';
import { Authority } from '../public/js/authority.js';
import { makeCode, cleanCode } from '../public/js/net.js';

const SILENT = 30000, WAIT = 15 * 60000; // drop a player who sends nothing mid-match; close rooms nobody joins

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname !== '/ws') return new Response('Not found', { status: 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const kind = url.searchParams.get('kind');
    let code;
    if (kind === 'quick') code = await env.LOBBY.getByName('lobby').match();
    else if (kind === 'create') code = makeCode();
    else code = cleanCode(url.searchParams.get('code')) || '-';
    url.searchParams.set('code', code);
    return env.ROOMS.getByName(code).fetch(new Request(url, req));
  },
};

/** Remembers the one public room that is waiting for a second player. */
export class Lobby extends DurableObject {
  async match() {
    const open = await this.ctx.storage.get('open');
    if (open) { await this.ctx.storage.delete('open'); return open; }
    const code = makeCode(); await this.ctx.storage.put('open', code); return code;
  }
  async wait(code) { await this.ctx.storage.put('open', code); }
  async drop(code) { if (await this.ctx.storage.get('open') === code) await this.ctx.storage.delete('open'); }
}

export class Room extends DurableObject {
  socks = []; auth = null; pub = false; map = -1; code = ''; clock = null;

  async fetch(req) {
    const q = new URL(req.url).searchParams, kind = q.get('kind');
    const [client, ws] = Object.values(new WebSocketPair()); ws.accept();
    const refuse = m => { this.send(ws, { t: 'err', m }); ws.close(1000); };
    if (this.auth) refuse(kind === 'join' ? 'That room is full.' : 'Try again.'); // exactly two players
    else if (this.socks.length) {
      if (kind === 'create' || (kind === 'quick') !== this.pub) refuse('Try again.'); else this.enter(ws);
    } else if (kind === 'create' || kind === 'quick') {
      const map = Number(q.get('map') ?? -1);
      this.code = q.get('code'); this.pub = kind === 'quick'; this.map = !this.pub && [0, 1, 2].includes(map) ? map : -1;
      this.listen(ws, 0); this.send(ws, { t: 'wait', code: this.code });
      this.clock = setTimeout(() => { this.send(ws, { t: 'err', m: 'Nobody came. Try again.' }); this.end(); }, WAIT);
      if (this.pub) await this.env.LOBBY.getByName('lobby').wait(this.code);
    } else refuse('No room with that code.');
    return new Response(null, { status: 101, webSocket: client });
  }
  send(ws, m) { try { if (ws.readyState === 1) ws.send(JSON.stringify(m)); } catch { /* closing */ } }

  listen(ws, pid) {
    this.socks[pid] = ws; ws.count = 0;
    ws.addEventListener('message', ev => {
      if (++ws.count > 200 || typeof ev.data !== 'string' || ev.data.length > 8192) return; // per-second flood limit
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m?.t === 'in') this.auth?.receive(pid, m);
    });
    const gone = () => { if (this.socks[pid] === ws) this.end(ws); };
    ws.addEventListener('close', gone); ws.addEventListener('error', gone);
  }
  enter(ws) {
    clearTimeout(this.clock); this.listen(ws, 1);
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
    const socks = this.socks, waiting = this.pub && !this.auth; this.socks = []; this.auth = null;
    for (const s of socks) { if (s !== left) this.send(s, { t: 'left' }); try { s.close(1000); } catch { /* already closed */ } }
    if (waiting) this.ctx.waitUntil(this.env.LOBBY.getByName('lobby').drop(this.code));
  }
}
