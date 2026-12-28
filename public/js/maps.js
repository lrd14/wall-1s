// Stone layouts. Only the left half (plus the centre line) is listed; the right half is mirrored, so both sides are equal.
// Entry: [o, x, y, mask?]  o: 0 = lies along the top of cell x,y   1 = stands on the left of cell x,y   mask 5 = doorway in the middle
import { COLS } from './sim.js';
export const MAPS = [
  { name: 'Crossroads', note: 'Open. Best for learning.', half: [
    [1, 3, 3], [0, 5, 3], [0, 5, 4], [0, 3, 2], [1, 4, 1], [0, 3, 5], [1, 4, 5]] },
  { name: 'Twin Houses', note: 'Two rooms with doors.', half: [
    [0, 3, 1], [0, 4, 1], [0, 3, 3, 5], [0, 4, 3], [1, 3, 1, 5], [1, 3, 2], [1, 5, 1], [1, 5, 2, 5], [1, 4, 3], [1, 3, 5], [0, 5, 5]] },
  { name: 'Long Lanes', note: 'Three lanes. Flank a lot.', half: [
    [0, 2, 2], [0, 3, 2], [0, 4, 2, 5], [0, 1, 5], [0, 3, 5, 5], [0, 4, 5], [1, 4, 3], [1, 5, 4], [1, 4, 0], [1, 3, 6]] },
];
const flip = m => (m & 2) | (m & 1) << 2 | m >> 2;
/** Every stone wall of a map: [{o, x, y, m}] */
export function mapWalls(i) {
  const out = new Map();
  for (const [o, x, y, m = 7] of MAPS[i]?.half || []) {
    out.set([o, x, y] + '', { o, x, y, m });
    const mx = o ? COLS - x : COLS - 1 - x; if (!out.has([o, mx, y] + '')) out.set([o, mx, y] + '', { o, x: mx, y, m: o ? m : flip(m) });
  }
  return [...out.values()];
}
