export const ACTIONS = [
  ['up', 'Move up', 'KeyW'], ['left', 'Move left', 'KeyA'], ['down', 'Move down', 'KeyS'], ['right', 'Move right', 'KeyD'],
  ['fire', 'Shoot / swing / place', 'Mouse0'], ['aim', 'Aim / ready blueprint', 'Mouse2'],
  ['blueprint', 'Build', 'KeyQ'], ['edit', 'Edit wall', 'KeyE'], ['shotgun', 'Shotgun', 'Digit1'], ['pickaxe', 'Pickaxe', 'KeyF'], ['reload', 'Reload', 'KeyR'], ['nade', 'Grenade', 'KeyG'],
  ['rotate', 'Rotate wall', 'KeyC'], ['confirm', 'Confirm edit', 'Enter'], ['reset', 'Reset wall', 'KeyT'], ['pause', 'Pause', 'Escape'],
];
/** The first key layout this game had. */
export const CLASSIC = { shotgun: 'KeyQ', pickaxe: 'KeyE', blueprint: 'KeyF', rotate: 'KeyR', edit: 'KeyG', reload: 'KeyC', nade: 'KeyV' };
const defaults = () => ({
  master: 80, sfx: 90, music: 45, sens: 100, capture: true, releaseConfirm: false, particles: 'high', shake: !matchMedia('(prefers-reduced-motion:reduce)').matches, touchSize: 100, touchX: 60, touchY: 50, swap: false, assist: true, touchHold: false, buzz: true,
  keys: 2, skin: 0, map: 0, binds: Object.fromEntries(ACTIONS.map(a => [a[0], a[2]])),
});
export const settings = defaults();
try { const s = JSON.parse(localStorage.getItem('splinterbox') || '{}'); /* saves from before used another key layout */ if (s.keys !== 2) delete s.binds; s.keys = 2; Object.assign(settings, s, { binds: { ...settings.binds, ...s.binds } }); } catch { /* storage blocked: defaults are fine */ }
export function save() { try { localStorage.setItem('splinterbox', JSON.stringify(settings)); } catch { /* same */ } }
export function resetBinds(classic) { settings.binds = { ...defaults().binds, ...(classic ? CLASSIC : {}) }; save(); }
export function keyName(c) { return ({ Mouse0: 'LMB', Mouse1: 'MMB', Mouse2: 'RMB', Escape: 'Esc', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'Space', ShiftLeft: 'L Shift', ControlLeft: 'L Ctrl' })[c] || String(c).replace(/^Key|^Digit/, ''); }
