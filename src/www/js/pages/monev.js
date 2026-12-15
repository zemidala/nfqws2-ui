'use strict';

const MEV_GAP = 600;
const MEV_BACK = /откат|восстановлен/;
const MEV_KINDS = [['in', 'правки через интерфейс'], ['back', 'есть откат или восстановление'], ['out', 'правки вне интерфейса']];

function monEvFinish(g, runs) {
  const back = g.items.filter((e) => MEV_BACK.test(e.note || '')).length;
  const broke = runs.filter((r) => r.from > g.from && r.from - g.to <= 3600);
  return { ...g, back, broke, kind: back ? 'back' : g.items.every((e) => e.source !== 'интерфейс') ? 'out' : 'in',
    files: [...new Set(g.items.map((e) => e.file))], key: g.from + '-' + g.to };
}

function monEvRuns(sites) {
  const out = [];
  for (const [site, hist] of Object.entries(sites)) {
    let start = null, prevOk = false;
    for (const x of [...hist].sort((a, b) => a[0] - b[0])) {
      if (!x[1] && prevOk && start == null) start = x[0];
      if (x[1] && start != null) { out.push({ site, from: start, to: x[0] }); start = null; }
      prevOk = !!x[1];
    }
    if (start != null) out.push({ site, from: start, to: null });
  }
  return out;
}

function monEvGroups(items, sites) {
  const runs = monEvRuns(sites);
  const from = Math.min(...Object.values(sites).map((s) => s[0]?.[0] ?? Infinity));
  const out = [];
  for (const e of items.filter((x) => x.ts >= from - 3600 && x.file !== '*').sort((a, b) => a.ts - b.ts)) {
    const g = out.at(-1);
    if (g && e.ts - g.to <= MEV_GAP) { g.items.push(e); g.to = e.ts; } else out.push({ from: e.ts, to: e.ts, items: [e] });
  }
  return { runs, groups: out.map((g) => monEvFinish(g, runs)) };
}

const monEvHm = (t) => fmtDate(t).slice(-5);
const monEvWhen = (g) => g.from === g.to ? fmtDate(g.from) : `${fmtDate(g.from)}–${monEvHm(g.to)}`;
const monEvTitle = (g) => g.items.length === 1 ? (g.items[0].note || 'изменён вне интерфейса')
  : plural(g.items.length, 'правка', 'правки', 'правок') + (g.back ? ', из них ' + plural(g.back, 'откат', 'отката', 'откатов') : '');
const monEvIs = (g, sel) => !!sel && (g.key === sel.key || (g.parts || []).some((p) => p.key === sel.key));
const monEvPick = (groups) => groups.slice().reverse().find((g) => g.broke.length) || groups.at(-1) || null;

function monEvPlace(strip, ev) {
  const sr = strip.getBoundingClientRect();
  const cells = [...strip.querySelectorAll('i[data-t]')].map((el) => ({ el, t: Number(el.dataset.t), r: el.getBoundingClientRect() }))
    .filter((c) => c.r.width && c.r.left >= sr.left - 0.5 && c.r.right <= sr.right + 0.5);
  if (!cells.length) return [];
  const by = new Map();
  for (const g of ev.groups) {
    let k = -1;
    for (let i = 0; i < cells.length; i++) if (cells[i].t <= g.to + 60) k = i;
    if (k < 0 || g.to < cells[0].t - 3600) continue;
    const prev = by.get(k);
    by.set(k, prev ? monEvFinish({ from: Math.min(prev.from, g.from), to: Math.max(prev.to, g.to), items: [...prev.items, ...g.items].sort((a, b) => a.ts - b.ts), parts: [...prev.parts, g] }, ev.runs)
      : { ...g, parts: [g] });
  }
  const tops = [...new Set(cells.map((c) => Math.round(c.r.top)))];
  return [...by].map(([k, g]) => ({ g, x: cells[k].r.left + cells[k].r.width / 2, row: tops.indexOf(Math.round(cells[k].r.top)) }));
}

function monEvLane(strip, ev, st, labels = []) {
  const lane = h('div', { class: 'ev-lane' });
  const draw = () => {
    if (!lane.isConnected || !strip.isConnected) { ro.disconnect(); mo.disconnect(); return; }
    const marks = monEvPlace(strip, ev);
    const rows = Math.max(1, labels.length, ...marks.map((m) => m.row + 1));
    lane.style.height = rows * 24 + 'px';
    const lr = lane.getBoundingClientRect();
    if (!marks.length) { lane.style.height = '24px'; lane.replaceChildren(h('span', { class: 'ev-none', text: 'Правок за это время не было' })); st.guides?.(); return; }
    lane.replaceChildren(...labels.map((t, i) => h('span', { class: 'ev-day', style: `top:${i * 24}px`, text: t })),
      ...marks.map(({ g, x, row }) => {
        const on = monEvIs(g, st.sel);
        return h('button', { type: 'button', class: 'ev-' + g.kind + (g.items.length > 1 ? ' many' : ''), style: `left:${Math.round(x - lr.left) - 4}px;top:${row * 24}px`,
          title: monEvWhen(g) + ' · ' + monEvTitle(g), 'aria-label': 'Правки ' + monEvWhen(g), 'aria-pressed': String(on),
          onclick: () => { st.sel = g.parts.length > 1 ? g : g.parts[0]; st.redraw(); } });
      }));
    st.guides?.();
  };
  const ro = new ResizeObserver(() => requestAnimationFrame(draw));
  const mo = new MutationObserver(() => requestAnimationFrame(draw));
  ro.observe(strip);
  mo.observe(strip, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
  requestAnimationFrame(draw);
  return lane;
}

function monEvGuides(grid, st) {
  const box = h('div', { class: 'ev-guides', 'aria-hidden': 'true' });
  grid.append(box);
  st.guides = () => {
    if (!grid.isConnected) return;
    const lane = grid.querySelector(':scope > .ev-lane');
    const rows = [...grid.querySelectorAll(':scope > :is(.ch-ticks, .ch-cols, .ch-blocks)')];
    if (!lane || !rows.length) { box.replaceChildren(); return; }
    const gr = grid.getBoundingClientRect(), top = lane.getBoundingClientRect().bottom, end = rows.at(-1).getBoundingClientRect().bottom;
    box.replaceChildren(...[...lane.querySelectorAll('button')].map((b) => {
      const r = b.getBoundingClientRect();
      return h('i', { class: b.className.split(' ')[0] + (b.getAttribute('aria-pressed') === 'true' ? ' on' : ''),
        style: `left:${Math.round(r.left + r.width / 2 - gr.left)}px;top:${Math.round(top - gr.top)}px;height:${Math.max(0, Math.round(end - top))}px` });
    }));
  };
}

const monEvLegend = () => h('div', { class: 'ev-legend' }, MEV_KINDS.map(([k, t]) => h('span', { class: 'ev-' + k }, h('i'), t)), newTag('mon:ev'));

function monEvCard(g) {
  const lampOf = (e) => MEV_BACK.test(e.note || '') ? 'warn' : e.source === 'интерфейс' ? 'info' : '';
  const row = (when, lamp, title, sub) => h('div', { class: 'ev-row' }, h('time', { text: when }), h('i', { class: ('zlamp ' + lamp).trim() }), h('div', {}, h('b', { text: title }), sub));
  const sites = [...new Set(g.broke.map((r) => r.site))];
  const items = g.items.slice().reverse();
  return h('section', { class: 'zy-box ev-box' },
    h('div', { class: 'zy-h' }, h('h2', { text: 'Правки ' + monEvWhen(g) }), h('span', { text: monEvTitle(g) })),
    sites.length ? row(fmtDate(Math.min(...g.broke.map((r) => r.from))), 'bad', 'Перестали открываться: ' + sites.join(', '), h('small', { text: 'в течение часа после этих правок' })) : null,
    items.slice(0, 8).map((e) => row(fmtDate(e.ts), lampOf(e), e.note || 'изменён вне интерфейса', h('small', {}, h('code', { text: e.file })))),
    h('div', { class: 'ev-foot' },
      h('span', { text: items.length > 8 ? `Показаны последние 8 из ${items.length}` : plural(g.files.length, 'файл', 'файла', 'файлов') + ': ' + g.files.join(', ') }),
      btn('Открыть «Откат и копии»', () => go(PAGES.hist[0]), 'small')));
}
