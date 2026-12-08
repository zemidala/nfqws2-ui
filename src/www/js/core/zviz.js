'use strict';

const ZV_RANK = { none: 0, z: 1, ok: 2, warn: 3, stack: 4, bar: 5 };
const zvBadness = (x) => x.w ?? (x.k === 'stack' ? 1 - x.v : x.v || 0);
const zvMerge = (a, b) => {
  const worse = ZV_RANK[b.k] > ZV_RANK[a.k] || (b.k === a.k && zvBadness(b) > zvBadness(a));
  return { ...(worse ? b : a), t: [a.t, b.t].filter(Boolean).join('\n') };
};
const zvCol = (x, H) => x.k === 'stack' ? h('i', { title: x.t || null }, h('s', { style: `height:${Math.min(Math.round(x.v * H), H - 4)}px` }))
  : x.k === 'z' || x.k === 'none' ? h('i', { class: x.k, title: x.t || null })
  : h('i', { class: x.k, style: `height:${Math.max(Math.round(H / 3), Math.round(x.v * H))}px`, title: x.t || null });

function zvFit(s) {
  const all = s._zv;
  s.style.paddingRight = '0px';
  s.replaceChildren();
  const cap = s.nextElementSibling;
  const isCap = cap && (cap.classList.contains('zv-cap') || cap.classList.contains('ch-axis'));
  if (isCap) { cap.style.marginLeft = ''; cap.style.width = ''; }
  const B = s.clientWidth;
  if (!B || !all.length) return;
  let best = null, most = null;
  for (let k = 1; k <= 12 && !best; k++) {
    const m = Math.ceil(all.length / k);
    const g = m > 48 ? 1 : 2;
    const cw = Math.floor((B - (m - 1) * g) / m);
    if (cw < 2) continue;
    const c = { k, g, cw, used: m * cw + (m - 1) * g };
    if (c.used >= 0.75 * B) best = c;
    else if (!most || c.used > most.used) most = c;
  }
  best ||= most || { k: all.length, g: 1, cw: B, used: B };
  const items = [];
  for (let i = all.length; i > 0; i -= best.k) items.unshift(all.slice(Math.max(0, i - best.k), i).reduce(zvMerge));
  s.style.setProperty('--g', best.g + 'px');
  s.style.setProperty('--cw', best.cw + 'px');
  const H = Math.round(s.clientHeight);
  s.replaceChildren(...items.map((x) => zvCol(x, H)));
  const r = s.getBoundingClientRect().right;
  s.style.paddingRight = (r - Math.floor(r)).toFixed(2) + 'px';
  if (isCap) {
    cap.style.marginLeft = Math.round(s.firstElementChild.getBoundingClientRect().left - s.getBoundingClientRect().left) + 'px';
    if (cap.classList.contains('ch-axis')) cap.style.width = best.used + 'px';
  }
}

const zvWidth = new WeakMap();
const zvObserver = new ResizeObserver((es) => es.forEach(({ target }) => {
  if (!target.isConnected) { zvObserver.unobserve(target); zvWidth.delete(target); return; }
  const w = Math.round(target.getBoundingClientRect().width);
  if (zvWidth.get(target) === w) return;
  if (target._zstrip) zvStrip(target); else zvFit(target);
  zvWidth.set(target, w);
}));

function zvStrip(s) {
  const cs = getComputedStyle(s), n = s.children.length;
  const W = s.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const g = parseFloat(cs.columnGap) || 0;
  if (!n || W <= 0) return;
  const w = Math.max(2, Math.floor((W - (n - 1) * g) / n));
  for (const i of s.children) i.style.width = w + 'px';
}
function zFitStrip(s) {
  s._zstrip = true;
  zvObserver.observe(s);
  return s;
}

function zSpark(items, cls = '') {
  const s = h('div', { class: ('zv-spark ' + cls).trim(), 'aria-hidden': 'true' });
  s._zv = items;
  zvObserver.observe(s);
  return s;
}

const zSparkCap = (from, to = 'сейчас') => h('div', { class: 'zv-cap' }, h('span', { text: from }), h('span', { text: to }));

const zvAgoWords = (min) => {
  if (min < 120) return plural(Math.max(1, Math.round(min)), 'минуту', 'минуты', 'минут') + ' назад';
  if (min < 2880) return plural(Math.round(min / 60), 'час', 'часа', 'часов') + ' назад';
  return plural(Math.round(min / 1440), 'день', 'дня', 'дней') + ' назад';
};

const zvCheckCol = (ok, n, tip) => !n ? { k: 'none', t: tip }
  : ok === n ? { k: 'ok', v: 1, t: tip } : { k: 'stack', v: ok / n, t: tip };
