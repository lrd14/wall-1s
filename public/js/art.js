// All art is painted here with canvas shapes: smooth blocks seen from straight above. No image files.
// Sizes are in world units. Each canvas holds RES screen pixels per unit, so sprites are shown at a scale of 1 / RES.
import { TILE, W, H, COLS, ROWS } from './sim.js';

export const RES = 8, PAD = TILE * 6;
export const TEAM = [{ main: '#38a1ff', dark: '#1666c0', light: '#a9d8ff' }, { main: '#ff4655', dark: '#b01f30', light: '#ffb0b0' }];
const FONT = 'Montserrat, Arial, sans-serif';

export function mk(w, h, res = RES) { const c = document.createElement('canvas'); c.width = Math.ceil(w * res); c.height = Math.ceil(h * res); const g = c.getContext('2d'); g.scale(res, res); g.lineJoin = g.lineCap = 'round'; return { c, g }; }
function rand(seed) { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** Lighten (f > 0) or darken (f < 0) a hex colour. */
export function tone(hex, f) { const n = parseInt(hex.slice(1), 16), k = v => Math.round(f > 0 ? v + (255 - v) * f : v * (1 + f)); return `rgb(${k(n >> 16)},${k(n >> 8 & 255)},${k(n & 255)})`; }
/** A block seen from above: dark rim, body, and a lighter top face. */
function block(g, x, y, w, h, col, r = 0.8, lift = 0.7) {
  g.fillStyle = 'rgba(10,6,14,.8)'; g.beginPath(); g.roundRect(x - 0.35, y - 0.35, w + 0.7, h + 0.7, r + 0.3); g.fill();
  g.fillStyle = tone(col, -0.28); g.beginPath(); g.roundRect(x, y, w, h, r); g.fill();
  g.fillStyle = col; g.beginPath(); g.roundRect(x + lift * 0.5, y + lift * 0.5, w - lift, h - lift, Math.max(0.2, r - 0.2)); g.fill();
}
const flat = (g, x, y, w, h, col, r = 0.3) => { g.fillStyle = col; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
const dot = (g, x, y, r, col) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
function turned(g, x, y, a, f) { g.save(); g.translate(x, y); g.rotate(a); f(); g.restore(); }

// ---------------------------------------------------------------- characters: head, torso, two arms, two legs. They face right.
export const SKINS = [
  { name: 'Drizzle', note: 'Raincoat. Never dry.', skin: '#f0b98f', top: '#f7c62f', arm: '#e0a91f', leg: '#e24a3f', hat: 'hood' },
  { name: 'Volt', note: 'Loud hair. Louder shotgun.', skin: '#c4875d', top: '#6d3fd8', arm: '#c4875d', leg: '#e9e6f2', hat: 'mohawk' },
  { name: 'Gasket', note: 'Built from spare parts.', skin: '#aeb9c9', top: '#f07a2e', arm: '#8d99ac', leg: '#4b566b', hat: 'robot' },
  { name: 'Marigold', note: 'Waters plants. Drops walls.', skin: '#f6cba6', top: '#3fa65a', arm: '#f6cba6', leg: '#7b5138', hat: 'flower' },
  { name: 'Sir Plank', note: 'Knight of the lumber yard.', skin: '#c9d2e0', top: '#a23b32', arm: '#c9d2e0', leg: '#6d7788', hat: 'helm' },
  { name: 'Nightcap', note: 'Up past bedtime.', skin: '#9474d6', top: '#25b7d3', arm: '#25b7d3', leg: '#f3e7c4', hat: 'nightcap' },
];
const DUMMY = { name: 'Dummy', skin: '#d9b98a', top: '#cda874', arm: '#cda874', leg: '#8d6a45', hat: 'target' };
export const ALL_SKINS = [...SKINS, DUMMY];
export const CS = 26;
const M = CS / 2;
const heads = {
  hood(g, s) { block(g, M - 4.2, M - 4, 8, 8, '#f7c62f', 2.6); flat(g, M + 2.2, M - 2.5, 1.7, 5, '#7a4630', 0.7); flat(g, M + 2.9, M - 2.3, 1.1, 4.6, s.skin, 0.5); flat(g, M - 3.4, M - 0.35, 5.4, 0.7, '#cf9a1c'); },
  mohawk(g, s) { block(g, M - 3.8, M - 3.8, 7.6, 7.6, s.skin, 2.4); block(g, M - 4.9, M - 1.2, 9.4, 2.4, '#35e3a0', 0.9); flat(g, M - 4, M - 0.3, 7.6, 0.5, '#b8ffe2'); },
  robot(g, s) { block(g, M - 3.8, M - 3.8, 7.6, 7.6, s.skin, 0.9); block(g, M - 1.4, M - 5, 2.8, 1.3, '#f07a2e', 0.4); block(g, M - 1.4, M + 3.7, 2.8, 1.3, '#f07a2e', 0.4); flat(g, M + 2.6, M - 2.8, 1.5, 5.6, '#141b2c', 0.5); flat(g, M + 3, M - 2, 0.7, 1.4, '#5ff0ff'); flat(g, M + 3, M + 0.6, 0.7, 1.4, '#5ff0ff'); dot(g, M - 0.8, M, 1.1, '#e2434f'); },
  flower(g, s) { block(g, M - 4.2, M - 4.3, 7.8, 8.6, '#f07fae', 2.6); flat(g, M + 2.8, M - 2, 1.1, 4, s.skin, 0.5); flat(g, M - 3.4, M - 0.3, 5.6, 0.6, '#c95a8a'); for (let i = 0; i < 5; i++) dot(g, M - 0.6 + Math.cos(i * 1.257) * 1.1, M - 2.6 + Math.sin(i * 1.257) * 1.1, 0.75, '#fff7e4'); dot(g, M - 0.6, M - 2.6, 0.7, '#ffb52e'); },
  helm(g) { block(g, M - 4, M - 4, 8, 8, '#c9d2e0', 2.2); flat(g, M + 2.6, M - 2.8, 0.9, 5.6, '#1a1420', 0.3); block(g, M - 5, M - 0.9, 6.4, 1.8, '#d8433c', 0.7); },
  nightcap(g, s) { block(g, M - 3.8, M - 4, 7.8, 8, '#f3e7c4', 2.4); block(g, M - 4.4, M - 3.1, 6.2, 6.2, '#25b7d3', 2); flat(g, M + 3, M - 1.9, 0.9, 3.8, s.skin, 0.4); turned(g, M - 3.6, M + 1.2, 2.5, () => block(g, 0, -1, 4, 2, '#1c98b2', 0.8)); dot(g, M - 7.1, M + 3.8, 1.5, '#0a060e'); dot(g, M - 7.1, M + 3.8, 1.2, '#f3e7c4'); },
  target(g) { dot(g, M, M, 4.4, '#0a060e'); dot(g, M, M, 4, '#ffffff'); dot(g, M, M, 2.9, '#e2434f'); dot(g, M, M, 1.8, '#ffffff'); dot(g, M, M, 0.8, '#e2434f'); },
};
/** f: 0 standing, 1 left foot forward, 2 right foot forward. */
export function charArt(i, f) {
  const s = ALL_SKINS[i], { c, g } = mk(CS, CS), d = [0, 2.6, -2.6][f];
  block(g, M - 2.6 + d, M - 4.6, 5, 4.2, s.leg, 0.6); block(g, M - 2.6 - d, M + 0.4, 5, 4.2, s.leg, 0.6);
  turned(g, M + 0.2, M - 6.4, 0.62, () => { block(g, -1.8, -2, 8.2, 4, s.arm, 0.7); flat(g, 5, -1.5, 1.4, 3, s.skin); });
  turned(g, M, M + 6.7, -0.05, () => { block(g, -1.8, -2, 7.2, 4, s.arm, 0.7); flat(g, 4, -1.5, 1.4, 3, s.skin); });
  block(g, M - 2.6, M - 4.7, 5.2, 9.4, s.top, 0.8);
  heads[s.hat](g, s); return c;
}

// ---------------------------------------------------------------- gear from above, pointing right, held at the canvas centre
export const IW = 52, IH = 26;
const X0 = IW / 2, Y0 = IH / 2;
const gear = {
  shotgun(g) {
    block(g, -8, -1.5, 7, 3, '#3a3f49', 0.7, 0.5); flat(g, -7.2, -0.3, 5.4, 0.5, '#5b626f');
    block(g, -1.4, -1.9, 7.4, 3.8, '#2b2f38', 0.5, 0.5); flat(g, -0.6, -1.1, 5.6, 0.6, '#555c69'); for (const x of [0, 2, 4]) flat(g, x, -2.6, 1.3, 0.9, '#d8433c', 0.2);
    block(g, 5.8, -1, 14.4, 2, '#1f2229', 0.4, 0.4); flat(g, 6.4, -0.55, 13, 0.4, '#6b7280'); dot(g, 19.4, 0, 0.35, '#ffb52e');
  },
  pump(g) { block(g, -3, -1.6, 6, 3.2, '#4a3527', 0.6, 0.5); for (const x of [-1.8, -0.3, 1.2]) flat(g, x, -1.2, 0.5, 2.4, '#2c1f17', 0.2); },
  pickaxe(g) {
    block(g, -6, -0.8, 17, 1.6, '#c98d4b', 0.5, 0.4); flat(g, -5.6, -0.7, 3.4, 1.4, '#3a2a20', 0.4);
    g.strokeStyle = 'rgba(10,6,14,.85)'; g.lineWidth = 3; const arc = () => { g.beginPath(); g.moveTo(7.6, -7.6); g.quadraticCurveTo(13.6, 0, 7.6, 7.6); g.stroke(); }; arc(); g.strokeStyle = '#7d8798'; g.lineWidth = 2; arc(); g.strokeStyle = '#c3cbd8'; g.lineWidth = 0.7; arc(); block(g, 9, -1.4, 3, 2.8, '#4b5261', 0.4, 0.4);
  },
  blueprint(g) {
    block(g, -4.5, -8, 10, 16, '#2c7fe0', 0.5, 0.4); g.strokeStyle = '#d6ebff'; g.lineWidth = 0.45; g.strokeRect(-2, -5, 5.5, 10); g.beginPath(); for (const y of [-1.7, 1.7]) { g.moveTo(-2, y); g.lineTo(3.5, y); } g.stroke();
    block(g, -5.2, -8.6, 11.4, 1.5, '#8cc4ff', 0.6, 0.3); block(g, -5.2, 7.1, 11.4, 1.5, '#8cc4ff', 0.6, 0.3);
  },
  nade(g) { dot(g, 0, 0.4, 3.9, '#0a060e'); dot(g, 0, 0.4, 3.5, '#3c5a34'); dot(g, -0.6, -0.3, 2.3, '#5a8049'); g.strokeStyle = '#2b4226'; g.lineWidth = 0.4; g.beginPath(); g.moveTo(-3.3, 0.4); g.lineTo(3.3, 0.4); g.moveTo(0, -3); g.lineTo(0, 3.8); g.stroke(); block(g, -1.1, -4.4, 2.2, 1.7, '#aeb6c4', 0.3, 0.3); turned(g, 0.8, -3.8, 0.7, () => block(g, 0, -0.5, 3.6, 1, '#cfd6e2', 0.3, 0.2)); },
  wood(g) { for (const [x, y] of [[-4, 2.6], [4, 2.6], [0, -3.6]]) { dot(g, x, y, 3.8, '#0a060e'); dot(g, x, y, 3.4, '#8a5a3a'); dot(g, x, y, 2.7, '#e0b27c'); g.strokeStyle = '#b98452'; g.lineWidth = 0.4; for (const r of [1.8, 0.9]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); } } },
};
export function itemArt(n) { const { c, g } = mk(IW, IH); g.translate(X0, Y0); gear[n](g); return c; }
/** Tightly cropped pictures for buttons: [canvas, width, height] in units. */
export function icon(n) {
  const [x, y, w, h] = { shotgun: [-9, -4, 31, 8], pickaxe: [-7, -9, 21, 18], blueprint: [-6, -9.5, 13, 19], nade: [-5, -5.5, 11, 11], wood: [-8.5, -8, 17, 15] }[n], k = mk(w, h, 12);
  k.g.translate(-x, -y); gear[n](k.g); if (n === 'shotgun') turned(k.g, 11, 0, 0, () => gear.pump(k.g)); return k.c;
}

// ---------------------------------------------------------------- walls, one texture per section. Upright walls use the same ones, turned.
const S3 = TILE / 3, LAP = 0.25;
export const WT = 8; // canvas height: the 6 unit wall plus room for its rim
/** i section, dmg 0-2, own 0 / 1 / 2 (2 = stone) */
export function wallArt(i, dmg, own) {
  const { c, g } = mk(S3 + LAP * 2, WT), r = rand(own * 31 + 7); g.translate(LAP - i * S3, WT / 2);
  const P = own === 2 ? { top: '#b4b9c1', mid: '#949aa5', low: '#6e747f' } : { top: '#c08a5e', mid: '#a06d47', low: '#77492f' };
  flat(g, -0.1, -3, TILE + 0.2, 6, '#120c10', 0.4); const gr = g.createLinearGradient(0, -2.6, 0, 2.6); gr.addColorStop(0, P.top); gr.addColorStop(0.55, P.mid); gr.addColorStop(1, P.low); flat(g, 0.3, -2.6, TILE - 0.6, 5.2, gr, 0.3);
  if (own === 2) { g.fillStyle = 'rgba(30,32,40,.65)'; for (const x of [9, 18, 27, 36, 45]) g.fillRect(x - 0.2, -2.6, 0.4, 5.2); for (let n = 0; n < 26; n++) dot(g, r() * TILE, r() * 5 - 2.5, 0.2 + r() * 0.35, r() < 0.5 ? 'rgba(255,255,255,.25)' : 'rgba(20,22,30,.25)'); }
  else {
    g.strokeStyle = 'rgba(60,32,18,.55)'; g.lineWidth = 0.22; for (let n = 0; n < 22; n++) { const x = r() * TILE, y = r() * 4.8 - 2.4; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 3 + r() * 6, y); g.stroke(); }
    flat(g, 4, -0.55, TILE - 8, 1.1, TEAM[own].main, 0.4); flat(g, 4, -0.55, TILE - 8, 0.4, TEAM[own].light, 0.2);
    for (const x of [0, TILE - 4.2]) { block(g, x + 0.25, -2.7, 3.7, 5.4, '#b98052', 0.4, 0.5); dot(g, x + 2.1, -1.2, 0.35, '#3a2417'); dot(g, x + 2.1, 1.2, 0.35, '#3a2417'); }
  }
  const q = rand(i * 13 + own * 3 + 5); g.strokeStyle = 'rgba(12,8,12,.9)'; g.lineWidth = 0.4 + dmg * 0.12;
  for (let n = 0; n < dmg * 2; n++) { let x = i * S3 + 3 + q() * 12, y = -2.8; g.beginPath(); g.moveTo(x, y); while (y < 2.8) { x += q() * 3 - 1.5; y += 1 + q(); g.lineTo(x, y); } g.stroke(); }
  if (dmg > 1) { g.globalCompositeOperation = 'destination-out'; for (const s of [-1, 1]) { const x = i * S3 + 5 + q() * 8; g.beginPath(); g.moveTo(x - 1.6, s * 4); g.lineTo(x, s * 1.5); g.lineTo(x + 1.9, s * 4); g.fill(); } }
  return c;
}

// ---------------------------------------------------------------- effects
const glow = (g, x, y, r, stops) => { const k = g.createRadialGradient(x, y, 0, x, y, r); stops.forEach(([p, c]) => k.addColorStop(p, c)); g.fillStyle = k; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
export function flashArt(f) {
  const { c, g } = mk(30, 26), k = [1, 0.8, 0.5][f]; g.translate(6, 13); glow(g, 3, 0, 9 * k, [[0, 'rgba(255,240,170,.9)'], [1, 'rgba(255,150,30,0)']]);
  for (const [R, col] of [[1, '#ff9d2e'], [0.62, '#fff3b8']]) { g.fillStyle = col; g.beginPath(); for (let i = 0; i <= 14; i++) { const a = i / 14 * 6.283, l = (i % 2 ? 3 : 8 + 9 * Math.max(0, Math.cos(a))) * R * k; g.lineTo(Math.cos(a) * l, Math.sin(a) * l * 0.8); } g.fill(); } return c;
}
export function boomArt(f, fire) {
  const S = fire ? 100 : 72, { c, g } = mk(S, S, 5), t = f / 5, r = rand(9), C = S / 2, col = fire ? ['255,240,180', '255,140,40', '70,60,66'] : ['255,255,255', '120,210,255', '110,90,255'];
  glow(g, C, C, C * (0.45 + t * 0.5), [[0, `rgba(${col[t < 0.5 ? 0 : 2]},${0.95 - t * 0.85})`], [0.6, `rgba(${col[1]},${0.8 - t * 0.7})`], [1, `rgba(${col[1]},0)`]]);
  for (let n = 0; n < 26; n++) { const a = r() * 6.28, d = C * (0.15 + t * 0.75) * (0.4 + r() * 0.6), z = (1 - t) * (2 + r() * 4); if (z > 0.3) turned(g, C + Math.cos(a) * d, C + Math.sin(a) * d, a, () => flat(g, -z / 2, -z / 2, z, z, `rgba(${col[n % 3 === 2 && !fire ? 1 : n % 3]},${1 - t * 0.6})`, 0.3)); }
  return c;
}
export const DW = 9, DH = 13;
export function digitsArt(col) { const { c, g } = mk(DW * 10, DH); g.font = `800 11px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 2.2; g.strokeStyle = '#0d0910'; g.fillStyle = col; for (let i = 0; i < 10; i++) { g.strokeText(i, i * DW + DW / 2, DH / 2 + 0.5); g.fillText(i, i * DW + DW / 2, DH / 2 + 0.5); } return c; }
export function shadowArt() { const { c, g } = mk(26, 26); glow(g, 13, 13, 12.5, [[0, 'rgba(0,0,0,.75)'], [0.65, 'rgba(0,0,0,.6)'], [1, 'rgba(0,0,0,0)']]); return c; }
export function cursorArt(kind) {
  const { c, g } = mk(14, 14); g.translate(7, 7);
  const draw = (col, w) => { g.strokeStyle = g.fillStyle = col; g.lineWidth = w; g.beginPath(); if (kind === 0) for (let i = 0; i < 4; i++) { const x = Math.cos(i * 1.5708), y = Math.sin(i * 1.5708); g.moveTo(x * 2.6, y * 2.6); g.lineTo(x * 5, y * 5); } else if (kind === 1) g.arc(0, 0, 3.6, 0, 7); else g.roundRect(-4, -4, 8, 8, 1.4); g.stroke(); g.beginPath(); g.arc(0, 0, w * 0.55, 0, 7); g.fill(); };
  draw('rgba(0,0,0,.75)', 1.7); draw('#ffffff', 0.9); return c;
}

// ---------------------------------------------------------------- ground
/** One tile of plank floor. */
export function floorArt(v) {
  const { c, g } = mk(TILE, TILE), r = rand(v * 17 + 3), n = 6, w = TILE / n;
  for (let i = 0; i < n; i++) {
    const f = r() * 0.14 - 0.07; flat(g, i * w, 0, w + 0.1, TILE, tone('#744a35', f), 0); g.strokeStyle = `rgba(48,26,18,${0.22 + r() * 0.16})`; g.lineWidth = 0.28;
    for (let q = 0; q < 5; q++) { const x = i * w + 1 + r() * (w - 2), y = r() * TILE * 0.7; g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + r() - 0.5, y + 6, x + r() - 0.5, y + 12, x, y + 10 + r() * 22); g.stroke(); }
    if (r() < 0.35) { const x = i * w + 2.5 + r() * 4, y = 8 + r() * 38; g.fillStyle = 'rgba(52,28,20,.5)'; g.beginPath(); g.ellipse(x, y, 0.8, 1.5, 0, 0, 7); g.fill(); }
    flat(g, i * w - 0.22, 0, 0.44, TILE, 'rgba(30,15,12,.75)', 0);
  }
  g.strokeStyle = 'rgba(20,10,10,.55)'; g.lineWidth = 0.9; g.strokeRect(0, 0, TILE, TILE); g.strokeStyle = 'rgba(255,214,170,.13)'; g.lineWidth = 0.4; g.strokeRect(0.8, 0.8, TILE - 1.6, TILE - 1.6);
  return c;
}
export const GRASS = TILE * 2;
export function grassArt() { // two by two checker of soft grass
  const { c, g } = mk(GRASS, GRASS, 5), r = rand(5);
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) flat(g, x * TILE, y * TILE, TILE + 0.2, TILE + 0.2, (x + y) & 1 ? '#5f9a4b' : '#558d44', 0);
  for (let n = 0; n < 900; n++) flat(g, r() * GRASS, r() * GRASS, 0.8 + r() * 1.6, 0.5, r() < 0.5 ? 'rgba(150,205,110,.22)' : 'rgba(35,75,35,.2)', 0.2); return c;
}
export function padArt(i) { const { c, g } = mk(44, 44), T = TEAM[i]; block(g, 1.5, 1.5, 41, 41, '#33303a', 3, 1); g.strokeStyle = T.main; g.lineWidth = 1.6; g.beginPath(); g.roundRect(5.5, 5.5, 33, 33, 2); g.stroke(); g.strokeStyle = T.light; g.lineWidth = 0.5; g.stroke(); return c; }
const PROPS = {
  tree(g, r) { const R = 20; glow(g, 26, 26, 25, [[0, 'rgba(0,0,0,.5)'], [0.8, 'rgba(0,0,0,.4)'], [1, 'rgba(0,0,0,0)']]); for (const [k, col] of [[1, '#2f6a35'], [0.78, '#3d8242'], [0.5, '#54a054'], [0.24, '#73bd68']]) for (let i = 0; i < 7; i++) { const a = i * 0.9 + r() * 0.5, d = R * k * 0.34; dot(g, 24 + Math.cos(a) * d - (1 - k) * 3, 24 + Math.sin(a) * d - (1 - k) * 3, R * k * 0.68, col); } },
  crate(g) { flat(g, 11, 11, 32, 32, 'rgba(0,0,0,.45)', 1); block(g, 8, 8, 30, 30, '#9a6b45', 1, 1); for (let i = 1; i < 5; i++) flat(g, 10, 8 + i * 6, 26, 0.5, 'rgba(50,28,18,.7)'); turned(g, 23, 23, 0.785, () => block(g, -18, -2, 36, 4, '#b98052', 0.4, 0.5)); for (const [x, y, w, h] of [[8, 8, 30, 4], [8, 34, 30, 4], [8, 8, 4, 30], [34, 8, 4, 30]]) block(g, x, y, w, h, '#b98052', 0.4, 0.5); },
  rock(g) { flat(g, 15, 16, 26, 20, 'rgba(0,0,0,.4)', 8); block(g, 12, 13, 26, 20, '#8b919c', 7, 2); block(g, 16, 15, 15, 12, '#a9afb9', 4, 1); },
};
export const PS = 50, PROP_KINDS = Object.keys(PROPS);
export function propArt(k) { const { c, g } = mk(PS, PS, 6); PROPS[k](g, rand(4)); return c; }
/** Where the scenery stands, outside the arena. */
export function propSpots() {
  const r = rand(21), out = []; for (let n = 0; n < 600 && out.length < 46; n++) { const x = r() * (W + PAD * 2) - PAD, y = r() * (H + PAD * 2) - PAD; if (x > -38 && x < W + 38 && y > -38 && y < H + 38) continue; if (out.some(o => Math.hypot(o.x - x, o.y - y) < 52)) continue; const t = r(); out.push({ x, y, k: t < 0.55 ? 'tree' : t < 0.8 ? 'crate' : 'rock', a: Math.floor(r() * 4) * Math.PI / 2 }); } return out;
}
/** Small plan of a map for the menus. */
export function mapArt(walls, random) {
  const { c, g } = mk(COLS + 0.6, ROWS + 0.6, 26); flat(g, 0, 0, COLS + 0.6, ROWS + 0.6, '#1a1215', 0.4); g.translate(0.3, 0.3);
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) flat(g, x + 0.03, y + 0.03, 0.94, 0.94, (x + y) & 1 ? '#7a4f39' : '#6d4431', 0.05);
  dot(g, 1.5, ROWS / 2, 0.36, TEAM[0].main); dot(g, COLS - 1.5, ROWS / 2, 0.36, TEAM[1].main);
  g.strokeStyle = '#e8ebf0'; g.lineWidth = 0.22; for (const w of walls) for (let i = 0; i < 3; i++) if (w.m >> i & 1) { g.beginPath(); w.o ? (g.moveTo(w.x, w.y + i / 3), g.lineTo(w.x, w.y + (i + 1) / 3)) : (g.moveTo(w.x + i / 3, w.y), g.lineTo(w.x + (i + 1) / 3, w.y)); g.stroke(); }
  if (random) { flat(g, 0, 0, COLS, ROWS, 'rgba(15,10,14,.6)', 0.2); g.fillStyle = '#fff'; g.font = `800 5px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('?', COLS / 2, ROWS / 2 + 0.3); } return c;
}
