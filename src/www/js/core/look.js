'use strict';
// Interface: the look: theme and layout settings.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ============ оформление ============

const LOOK_DEFAULT = { mode: 'auto', layout: 'menu' };
const LOOK_COLORS = ['graphite', 'keenetic'];
function lookStored() {
  try { return JSON.parse(localStorage.getItem('nfqws-ui-look') || '{}') || {}; } catch { return {}; }
}
function getLook() {
  return { ...LOOK_DEFAULT, ...lookStored() };
}

function applyLook(look = getLook()) {
  document.getElementById('scheme-style')?.remove();
  try { localStorage.removeItem('nfqws-ui-scheme-css'); localStorage.removeItem('nfqws-ui-look-default'); } catch { /* no storage */ }
  document.documentElement.dataset.mode = look.mode;
  document.documentElement.dataset.layout = ['menu', 'tabs', 'site'].includes(look.layout) ? look.layout : 'menu';
  if (LOOK_COLORS.includes(look.colors)) document.documentElement.dataset.colors = look.colors; else delete document.documentElement.dataset.colors;
  document.documentElement.toggleAttribute('data-simple', !!look.simple);
  document.documentElement.toggleAttribute('data-navmini', !!look.navmini);
  document.documentElement.toggleAttribute('data-noanim', !!look.noanim);
}
function setLook(patch) {
  try { localStorage.setItem('nfqws-ui-look', JSON.stringify({ ...lookStored(), ...patch })); } catch { /* нет хранилища */ }
  applyLook();
}
applyLook();
