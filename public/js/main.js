// Menus, HUD and the glue between them, the scene and a session.
import { RULES, STORM, stormGap } from './sim.js';
import { LocalSession, NetSession } from './session.js';
import { Arena } from './scene.js';
import { Input } from './input.js';
import { TouchPad } from './touch.js';
import { settings, save, resetBinds, ACTIONS, keyName } from './settings.js';
import * as Art from './art.js';
import { MAPS, mapWalls } from './maps.js';
import * as Audio from './audio.js';
import { goOnline, cleanCode, hosted } from './net.js';

const $ = id => document.getElementById(id), B = document.body;
const set = (el, t) => { if (el.textContent !== t) el.textContent = t; };
const bodies = Art.ALL_SKINS.map((_, i) => [0, 1, 2].map(f => Art.charArt(i, f)));
const paint = (c, src) => { c.width = src.width; c.height = src.height; c.getContext('2d').drawImage(src, 0, 0); };

const app = {
  playing: false, paused: false, session: null, kind: '', msgT: 0,
  ready(scene) { this.scene = scene; this.input.handlers = { press: (a, c) => scene.press(a, c), release: a => scene.release(a), pause: () => this.pause(), blur: () => { if (!this.session?.online) this.pause(); } }; this.demo(); },
  demo() { this.stop(); this.session = new LocalSession('demo', { skin: settings.skin, rivalSkin: (settings.skin + 1 + Math.random() * 4 | 0) % 6 }); this.scene.setSession(this.session); show('main'); },
  stop() { this.session?.close(); this.playing = this.paused = false; this.input.stop(); B.className = 'menu'; },
  begin(session, kind) {
    this.stop(); this.kind = kind; this.session = session; this.playing = true; this.scene.setSession(session); this.lastPhase = ''; this.wasLeft = false;
    B.className = 'play' + (this.input.isTouch ? ' touch' : '') + (kind === 'practice' ? ' prac' : '') + (settings.swap ? ' swap' : ''); document.activeElement?.blur(); big(''); this.input.start(); if (this.input.isTouch && innerHeight > innerWidth) { this.hint('Phone sideways is easier'); this.tipT += 1800; }
    
    $('kit').querySelectorAll('kbd').forEach((k, i) => set(k, keyName(settings.binds[['shotgun', 'pickaxe', 'blueprint', 'nade'][i]])));
  },
  pause() {
    if (!this.playing || this.paused || B.classList.contains('ended')) return;
    this.paused = true; if (!this.session.online) this.session.paused = true; this.input.stop(); B.classList.add('paused'); set($('pause').querySelector('h2'), this.session.online ? 'Match still running' : 'Paused'); show('pause');
  },
  resume() { this.paused = false; this.session.paused = false; B.classList.remove('paused'); this.input.start(); },
  hint(t) { set($('tip'), t); this.tipT = performance.now() + 1400; },
  hurt(storm) { $('ouch').classList.toggle('zap', !!storm); $('ouch').classList.add('on'); setTimeout(() => $('ouch').classList.remove('on'), 90); },
  go() { if (!this.playing) return; big('Fight!'); Audio.play('go'); this.msgT = performance.now() + 700; },

  frame(v) { // once per rendered frame
    if (!this.playing) return;
    const now = performance.now(), S = this.session;
    if (S.left && !this.wasLeft) { this.wasLeft = true; return this.finish(v, 'Rival left', 'No rematch: they are gone.', false); }
    if (!v) { big('Get ready'); return; }
    const me = v.players[v.me], foe = v.players[1 - v.me], pr = v.practice;
    const w = (id, hp) => { const s = Math.round(hp / 2) + '%'; if ($(id).style.width !== s) $(id).style.width = s; };
    w('hpA', me.hp); w('hpMe', me.hp); w('hpB', foe.hp); set($('hpN'), String(me.hp)); set($('woodN'), pr ? '∞' : String(me.wood));
    B.classList.toggle('low', me.hp <= 60); B.classList.toggle('nowood', !pr && me.wood < RULES.wallCost);
    set($('score'), pr ? 'Practice' : `${v.score[v.me]}-${v.score[1 - v.me]}`); set($('time'), pr ? 'No timer' : Math.floor(v.time / 60) + ':' + String(v.time % 60).padStart(2, '0')); const el = RULES.roundTime - v.time, wait = STORM[1][0] - el; // storm status under the clock
    set($('roundN'), pr ? '' : v.phase !== 'play' ? 'Round ' + v.round : wait > 0 ? `Storm in ${wait}` : 'Storm closing'); $('clock').classList.toggle('storm', !pr && v.phase === 'play' && wait <= 0);
    if (!pr && v.phase === 'play' && wait <= 0 && this.stormy !== v.round + ':' + v.matchNo) { this.stormy = v.round + ':' + v.matchNo; Audio.play('storm'); big('Storm closing!'); this.msgT = now + 1300; }
    pips('pipA', pr ? -1 : v.score[v.me]); pips('pipB', pr ? -1 : v.score[1 - v.me]);
    document.querySelectorAll('.slot[data-w]').forEach((s, i) => { s.classList.toggle('on', i === me.w); }); set($('ammo'), me.am + '/' + RULES.shells); set($('nadeN'), pr ? '∞' : String(me.gr)); $('slNade').classList.toggle('on', !!this.scene.aimNade); B.classList.toggle('noammo', !me.am);
    document.querySelector('.slot u').style.height = Math.round(me.cd / RULES.fireDelay * 100) + '%';
    set($('net'), v.online ? (S.stale ? 'Connection lost…' : `Connected\n${v.ping} ms`) : '');
    if (pr) { const q = v.stats, e = this.scene.lastEdit; set($('stats'), `Accuracy ${q.pellets ? Math.round(q.hits / q.pellets * 100) : 0}%\nBest shot ${q.best}\nLast shot ${q.cur || 0}\nEdits ${q.edits}${e ? `\nLast edit ${e.toFixed(2)}s` : ''}`); } else set($('stats'), '');
    if (this.input.isTouch) this.pad.frame(v); set($('youN'), this.input.isTouch ? 'You ' + me.hp : 'You');
    // tips
    if (now > (this.tipT || 0)) {
      const E = this.scene.edit, k = a => keyName(settings.binds[a]), T = this.input.isTouch; let t = '';
      if (!pr && v.phase === 'play' && v.storm !== null && stormGap(me, v.storm) < 0) t = 'Get out of the storm!';
      else if (T && this.input.touch.sel) t = this.scene.canEdit ? 'Slide to pick wall, let go to edit' : 'No wall of yours in reach';
      else if (E) t = T ? 'Tap parts to remove, then OK' : `${k('fire')} pick sections · ${k('edit')} or ${k('confirm')} confirm · ${k('aim')} reset`;
      else if (this.scene.aimNade) t = T ? 'Pull further to throw further, let go' : `Let go of ${k('nade')} to throw`;
      else if (!pr && me.w === 0 && !me.am) t = 'Reloading…';
      else if (me.w === 2 && this.scene.buildErr === 'wood') t = 'Out of wood';
      else if (pr && me.w === 2) t = T ? 'Hold build and swipe around' : `${k('fire')} place · ${k('rotate')} rotate · ${k('edit')} edit`;
      else if (pr && v.stats.shots === 0) t = T ? 'Left thumb moves. Drag shotgun to aim, let go to shoot.' : `${k('shotgun')} shotgun · ${k('pickaxe')} pickaxe · ${k('blueprint')} blueprint · ${k('edit')} edit wall`;
      set($('tip'), t);
    }
    // big messages
    if (v.phase === 'count') { const n = String(Math.max(1, Math.ceil(v.pt))); if (n !== this.cd || this.lastPhase !== 'count') { this.cd = n; big(n, v.score[0] === 2 && v.score[1] === 2 ? 'Last round' : v.round === 1 && MAPS[v.map] ? MAPS[v.map].name : 'Round ' + v.round); Audio.play('beep'); } }
    else if (v.phase === 'end' && this.lastPhase !== 'end') { const r = v.roundWinner; big(r < 0 ? 'Draw' : r === v.me ? 'Round won' : 'Round lost', `${v.score[v.me]} – ${v.score[1 - v.me]}`); this.msgT = 0; }
    else if (v.phase === 'play' && (this.msgT < now || this.lastPhase !== 'play' && this.msgT < now)) big('');
    if (v.phase === 'over' && !B.classList.contains('ended')) { const win = v.winner === v.me; this.finish(v, win ? 'You win!' : 'You lose', '', true); Audio.play(win ? 'win' : 'lose'); }
    if (v.phase !== 'over' && B.classList.contains('ended') && !S.left) { B.classList.remove('ended'); if (this.paused) this.paused = false; this.input.start(); } // rematch began
    if (v.phase === 'over' && v.online && !S.left) set($('oNote'), S.rm === v.matchNo ? 'Waiting for rival…' : v.foeReady ? 'Rival wants a rematch' : '');
    this.lastPhase = v.phase;
  },
  finish(v, title, note, can) {
    this.input.stop(); B.classList.remove('paused'); B.classList.add('ended'); big('');
    const w = v ? (v.winner >= 0 ? v.winner : v.me) : 0, p = v?.players[w];
    set($('oTitle'), title); set($('oScore'), v ? `${v.score[v.me]} – ${v.score[1 - v.me]}` : ''); set($('oNote'), note); $('again').hidden = !can; $('again').disabled = false;
    this.oSkin = p ? p.skin : settings.skin; show('over'); (can ? $('again') : $('oMenu')).focus({ preventScroll: true });
  },
};
function pips(id, n) { const el = $(id); if (el.dataset.n === String(n)) return; el.dataset.n = n; el.innerHTML = n < 0 ? '' : '<s></s>'.repeat(3); [...el.children].forEach((c, i) => c.classList.toggle('on', i < n)); }
let bigNow = '';
function big(t, sub = '') { const k = t + '|' + sub; if (k === bigNow) return; bigNow = k; const el = $('big'); el.textContent = t; if (sub) { const s = document.createElement('small'); s.textContent = sub; el.append(s); } el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
function show(id) { document.querySelectorAll('.screen').forEach(s => { s.hidden = s.id !== id; }); B.classList.toggle('deep', !['main', 'pause', 'over'].includes(id)); }

// ------------------------------------------------------------ menus
app.input = new Input($('game')); app.pad = new TouchPad(app);
const click = (el, f) => el.addEventListener('click', e => { Audio.unlock(); Audio.play('ui'); f(e); });
const home = () => show(app.playing ? 'pause' : 'main');
document.querySelectorAll('[data-go]').forEach(b => click(b, () => {
  const g = b.dataset.go;
  if (g === 'practice') app.begin(new LocalSession('practice', { skin: settings.skin }), 'practice');
  else { if (g === 'settings') drawSettings(); if (g === 'how') drawHow(); if (g === 'online') resetOnline(); show(g); }
}));
document.querySelectorAll('.lvl').forEach(b => click(b, () => { let r; do r = Math.random() * 6 | 0; while (r === settings.skin); app.begin(new LocalSession('bot', { level: b.dataset.l, map: settings.map, skin: settings.skin, rivalSkin: r }), 'bot'); }));
click($('resume'), () => app.resume()); click($('leave'), () => app.demo()); click($('pSet'), () => { drawSettings(); show('settings'); }); click($('pHow'), () => { drawHow(); show('how'); });
click($('setBack'), home); click($('howBack'), home); click($('oMenu'), () => app.demo());
click($('again'), () => { app.session.rematch(); if (app.session.online) $('again').disabled = true; });
addEventListener('keydown', e => { if (e.code === 'Escape' && !e.defaultPrevented && app.paused && !capture) { if (!$('pause').hidden) app.resume(); else home(); } });

// map picker, shared by the bot and private room screens
document.querySelectorAll('.maps').forEach(el => [...MAPS.keys(), -1].forEach(i => {
  const b = document.createElement('button'), c = document.createElement('canvas'), n = document.createElement('b'); b.type = 'button'; b.dataset.m = i;
  paint(c, Art.mapArt(i < 0 ? [] : mapWalls(i), i < 0));
  n.textContent = i < 0 ? 'Random' : MAPS[i].name; b.append(c, n); el.append(b); click(b, () => { settings.map = i; save(); drawMaps(); });
}));
function drawMaps() { document.querySelectorAll('.maps button').forEach(b => { const on = +b.dataset.m === settings.map; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); document.querySelectorAll('.mapNote').forEach(p => set(p, MAPS[settings.map]?.note || 'New map each match.')); }
drawMaps();

// characters
function skin(d) { settings.skin = (settings.skin + d + 6) % 6; save(); const s = Art.SKINS[settings.skin]; set($('skN'), s.name); set($('skD'), s.note); if (d && app.session?.kind === 'demo') { app.session.sim.skins[0] = settings.skin; app.session.sim.players[0].skin = settings.skin; } }
click($('skL'), () => skin(-1)); click($('skR'), () => skin(1)); skin(0);
const pad = Art.padArt(0), gun = Art.itemArt('shotgun'), pump = Art.itemArt('pump');
setInterval(() => { // the chosen character on a spawn pad, turning slowly, same view as in game
  const t = performance.now(), a = Math.PI / 2 + Math.sin(t / 1400) * 1.1, f = [1, 0, 2, 0][Math.floor(t / 170) % 4];
  const draw = (c, i) => { const g = c.getContext('2d'), put = (im, x, y, w, h) => g.drawImage(im, x - w / 2, y - h / 2, w, h); g.setTransform(Art.RES * 1.3, 0, 0, Art.RES * 1.3, 0, 0); g.clearRect(0, 0, 40, 40); g.save(); g.translate(20, 20); g.scale(0.86, 0.86); put(pad, 0, 0, 44, 44); g.restore(); g.translate(20, 17); g.rotate(a); put(bodies[i][f], 0, 0, Art.CS, Art.CS); put(gun, 3, RULES.handR, Art.IW, Art.IH); put(pump, 14, RULES.handR, Art.IW, Art.IH); };
  if (!$('main').hidden) draw($('hero'), settings.skin); if (!$('over').hidden) draw($('oHero'), app.oSkin || 0);
}, 33);

// online
let search = null;
function resetOnline(err = '') { search?.cancel(); search = null; $('lobby').hidden = false; $('waiting').hidden = true; set($('nErr'), err); set($('nNote'), hosted() ? 'Rival needs this page open too. Share it with them first.' : ''); }
function find(kind, code) {
  resetOnline(); $('lobby').hidden = true; $('waiting').hidden = false; set($('wText'), 'Connecting…'); set($('wCode'), '');
  search = goOnline(kind, code, settings.map, {
    status(t, c = '') { set($('wText'), t); set($('wCode'), c); set($('copy'), 'Copy code'); },
    start(link) { search = null; app.begin(new NetSession(link, { skin: settings.skin }), 'online'); },
    error(t) { search = null; resetOnline(t); },
  });
}
click($('quick'), () => find('quick')); click($('create'), () => find('create'));
$('joinF').addEventListener('submit', e => { e.preventDefault(); Audio.unlock(); const c = cleanCode($('code').value); c.length === 5 ? find('join', c) : set($('nErr'), 'Codes have 5 letters or numbers.'); });
click($('copy'), () => navigator.clipboard?.writeText($('wCode').textContent).then(() => set($('copy'), 'Copied'), () => {}));
click($('oBack'), () => { resetOnline(); show('main'); });

// settings
let capture = null;
const applyVol = () => Audio.setVolumes({ master: settings.master / 100, sfx: settings.sfx / 100, music: settings.music / 100 });
function drawSettings() {
  const L = $('setL'); L.textContent = '';
  const head = t => { const h = document.createElement('h3'); h.textContent = t; L.append(h); };
  const row = (label, ...els) => { const d = document.createElement('label'), s = document.createElement('span'); d.className = 'set'; s.textContent = label; d.append(s, ...els); L.append(d); };
  const range = (label, k, min, max, unit = '') => { const i = document.createElement('input'), o = document.createElement('output'); i.type = 'range'; i.min = min; i.max = max; i.step = 5; i.value = settings[k]; o.textContent = settings[k] + unit; i.oninput = () => { settings[k] = +i.value; o.textContent = i.value + unit; applyVol(); save(); }; i.onchange = () => Audio.play('ui'); row(label, i, o); };
  const flag = (label, k, on = 'On', offT = 'Off', get = () => settings[k], put = v => { settings[k] = v; }) => { const b = document.createElement('button'); const d = () => { b.textContent = get() ? on : offT; b.classList.toggle('on', !!get()); }; b.type = 'button'; b.onclick = e => { e.preventDefault(); put(!get()); d(); save(); }; d(); row(label, b); };
  head('Sound'); range('Master volume', 'master', 0, 100); range('Sound effects', 'sfx', 0, 100); range('Music', 'music', 0, 100);
  head('Graphics'); flag('Particles', 'particles', 'High', 'Low', () => settings.particles === 'high', v => { settings.particles = v ? 'high' : 'low'; }); flag('Screen shake', 'shake');
  const fs = document.createElement('button'); fs.type = 'button'; const isFs = () => !!document.fullscreenElement; fs.textContent = isFs() ? 'On' : 'Off'; fs.classList.toggle('on', isFs());
  fs.onclick = async e => { e.preventDefault(); try { isFs() ? await document.exitFullscreen() : await document.documentElement.requestFullscreen(); fs.textContent = isFs() ? 'On' : 'Off'; fs.classList.toggle('on', isFs()); } catch { fs.textContent = 'Blocked'; } }; row('Fullscreen', fs);
  if (app.input.isTouch) {
    head('Touch'); range('Button size', 'touchSize', 70, 140, '%'); range('Buttons in from side', 'touchX', 0, 160); range('Buttons up', 'touchY', 0, 140); flag('Left-handed', 'swap'); flag('Aim assist', 'assist'); flag('Shoot while dragging', 'touchHold'); flag('Edit in one tap', 'releaseConfirm'); flag('Vibration', 'buzz');
    L.addEventListener('input', () => app.pad.style()); L.addEventListener('click', () => app.pad.style());
  } else { head('Mouse'); flag('Capture mouse', 'capture'); range('Sensitivity', 'sens', 20, 300, '%'); flag('Confirm edit on release', 'releaseConfirm'); }
  $('ctl').hidden = app.input.isTouch;
  drawBinds();
}
function drawBinds() {
  const el = $('binds'); el.textContent = '';
  for (const [k, label] of ACTIONS) { const d = document.createElement('div'), b = document.createElement('button'); d.className = 'bind'; d.append(label, b); b.textContent = keyName(settings.binds[k]); b.onclick = () => { if (capture) return; capture = k; b.textContent = 'Press…'; b.classList.add('wait'); }; el.append(d); }
}
function bindTo(code) { const old = settings.binds[capture]; for (const k in settings.binds) if (settings.binds[k] === code) settings.binds[k] = old; settings.binds[capture] = code; save(); setTimeout(() => { capture = null; drawBinds(); }, 0); }
addEventListener('keydown', e => { if (capture) { e.preventDefault(); e.stopImmediatePropagation(); bindTo(e.code); } }, true);
addEventListener('mousedown', e => { if (capture) { e.preventDefault(); e.stopImmediatePropagation(); addEventListener('click', x => { x.stopImmediatePropagation(); x.preventDefault(); }, { capture: true, once: true }); bindTo('Mouse' + e.button); } }, true);
click($('bindReset'), () => { resetBinds(); drawBinds(); }); click($('bindOld'), () => { resetBinds(true); drawBinds(); });

// how to play
function drawHow() {
  const k = a => keyName(settings.binds[a]), T = app.input.isTouch;
  const cards = [
    ['shotgun', 'Shotgun', 'shotgun', `${k('fire')} to shoot. 5 pellets, 200 damage max. Closer hurts more. ${k('aim')} tightens aim. 5 shells, ${k('reload')} reloads one by one.`],
    ['blueprint', 'Build', 'blueprint', `${k('fire')} to place, hold to spam. ${k('rotate')} rotates. 10 wood each, 50 walls a round.`],
    ['blueprint', 'Edit', 'edit', `Point at your wall. ${k('fire')} removes sections, ${k('edit')} again confirms. ${k('aim')} resets.`],
    ['nade', 'Grenade', 'nade', `Hold to aim, let go to throw. Goes over walls. 2 a round. A wall between you and the blast saves you.`],
    ['pickaxe', 'Pickaxe', 'pickaxe', 'Wood breaks in 3 hits, stone in 6. Cannot hurt players.'],
  ];
  if (T) { cards.length = 0; cards.push(
    ['shotgun', 'Shoot', '', 'Drag shotgun button to aim. Let go to shoot. Quick tap aims by itself. Slide back to middle to cancel.'],
    ['blueprint', 'Build', '', 'Tap blueprint once to take it out. Then hold it: turbo build. Swipe around while holding to box up. 10 wood each.'],
    ['blueprint', 'Edit', '', 'Hold Edit: wall lights up. Slide toward another to pick it. Let go, tap parts to remove, then OK. Quick tap takes nearest.'],
    ['nade', 'Grenade', '', 'Drag to aim, pull further to throw further, let go. Goes over walls. 2 a round.'],
    ['pickaxe', 'Pickaxe', '', 'Hold it. Hits nearest wall. Wood 3 hits, stone 6.']); }
  const el = $('howC'); el.textContent = '';
  for (const [ic, t, key, p] of cards) { const d = document.createElement('div'), c = document.createElement('canvas'), h = document.createElement('h3'), q = document.createElement('p'), kb = document.createElement('kbd'); paint(c, Art.icon(ic)); kb.textContent = key ? k(key) : ''; h.append(t + ' '); h.append(kb); q.textContent = p; d.append(c, h, q); el.append(d); }
  const d = document.createElement('div'), h = document.createElement('h3'), q = document.createElement('p'); h.textContent = T ? 'Move and win' : 'Win'; q.textContent = (T ? 'Left thumb anywhere on left side moves. ' : `${k('up')}${k('left')}${k('down')}${k('right')} to move. `) + 'First to 3 rounds wins. Storm comes in from all sides after 15 seconds and hurts. Gun sits on your right side: peek right of walls to stay hidden.'; d.append(h, q); el.append(d);
}

// HUD art and touch buttons
document.querySelectorAll('.slot[data-w]').forEach((s, i) => { const c = s.querySelector('canvas'); paint(c, Art.icon(['shotgun', 'pickaxe', 'blueprint'][i])); s.addEventListener('pointerdown', e => { e.preventDefault(); app.scene.press(['shotgun', 'pickaxe', 'blueprint'][i]); }); });
paint($('icW'), Art.icon('wood')); paint($('slNade').querySelector('canvas'), Art.icon('nade'));
document.querySelectorAll('#tc [data-w]').forEach(b => paint(b.querySelector('canvas'), Art.icon(['shotgun', 'pickaxe', 'blueprint', 'nade'][b.dataset.w])));
addEventListener('pointerdown', () => Audio.unlock());
applyVol();
window.__app = app;

Promise.all([600, 800].map(w => document.fonts.load(w + ' 20px Montserrat'))).finally(() => new Phaser.Game({
  type: Phaser.AUTO, parent: 'game', width: 640, height: 360, antialias: true, roundPixels: false, backgroundColor: '#558d44', banner: false,
  scale: { mode: Phaser.Scale.NONE }, audio: { noAudio: true }, input: { mouse: false, touch: false, keyboard: false }, scene: new Arena(app),
}));
