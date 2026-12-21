'use strict';

const MEV_GAP = 600;
const MEV_NEAR = 12;
const MEV_STRIP = '.zv-spark, .ch-ticks, .ch-cols, .ch-blocks, .ch-hours';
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

function monEvStrip(strips) {
  let best = null, bt = Infinity;
  for (const s of strips) {
    const t = Number(s?.querySelector('i[data-t]')?.dataset.t);
    if (Number.isFinite(t) && t < bt) { bt = t; best = s; }
  }
  return best || strips[0] || null;
}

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
  let wrap = 0;
  const rowOf = cells.map((c, i) => (i && c.r.left < cells[i - 1].r.left - 0.5 ? ++wrap : wrap));
  const marks = [...by].map(([k, g]) => ({ g, x: cells[k].r.left + cells[k].r.width / 2, row: rowOf[k] }))
    .sort((a, b) => a.row - b.row || a.x - b.x);
  const out = [];
  for (const m of marks) {
    const prev = out.at(-1);
    if (prev && prev.row === m.row && m.x - prev.x1 < MEV_NEAR) {
      const a = prev.g, b = m.g;
      prev.g = monEvFinish({ from: Math.min(a.from, b.from), to: Math.max(a.to, b.to), items: [...a.items, ...b.items].sort((p, q) => p.ts - q.ts), parts: [...a.parts, ...b.parts] }, ev.runs);
      prev.x1 = m.x;
      prev.x = (prev.x0 + prev.x1) / 2;
    } else out.push({ ...m, x0: m.x, x1: m.x });
  }
  for (const m of out) {
    if (m.x0 === m.x1) continue;
    const row = cells.filter((c, i) => rowOf[i] === m.row).map((c) => c.r.left + c.r.width / 2);
    m.x = row.reduce((a, c) => Math.abs(c - m.x) < Math.abs(a - m.x) ? c : a, m.x0);
  }
  return out;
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
        return h('button', { type: 'button', class: 'ev-' + g.kind + (g.items.length > 1 ? ' many' : ''), style: `left:${Math.round(x - 4) - lr.left}px;top:${row * 24}px`,
          title: monEvWhen(g) + ' · ' + monEvTitle(g), 'aria-label': 'Правки ' + monEvWhen(g), 'aria-pressed': String(on),
          onclick: () => { st.sel = g.parts.length > 1 ? g : g.parts[0]; (st.select || st.redraw)(); } });
      }));
    st.guides?.();
  };
  const ro = new ResizeObserver(() => requestAnimationFrame(draw));
  const mo = new MutationObserver(() => requestAnimationFrame(draw));
  ro.observe(strip);
  mo.observe(strip, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
  lane._draw = draw;
  requestAnimationFrame(draw);
  return lane;
}

function monEvGuides(grid, st, laneSel = ':scope > .ev-lane', rowSel = ':scope > :is(.ch-ticks, .ch-cols, .ch-blocks)') {
  const box = h('div', { class: 'ev-guides', 'aria-hidden': 'true' });
  grid.append(box);
  st.guides = () => {
    if (!grid.isConnected) return;
    const lane = grid.querySelector(laneSel);
    const rows = [...grid.querySelectorAll(rowSel)];
    if (!lane || !rows.length) { box.replaceChildren(); return; }
    const gr = grid.getBoundingClientRect(), top = Math.round(lane.getBoundingClientRect().bottom), last = rows.at(-1), end = Math.round((last.matches(MEV_STRIP) ? last : last.querySelector(MEV_STRIP) || last).getBoundingClientRect().bottom);
    box.replaceChildren(...[...lane.querySelectorAll('button')].map((b) => {
      const r = b.getBoundingClientRect(), x = r.left + r.width / 2;
      const cls = b.className.split(' ')[0] + (b.getAttribute('aria-pressed') === 'true' ? ' on' : '');
      const left = Math.round(x - 1) - gr.left;
      return [h('i', { class: cls, style: `left:${left}px;top:${top - gr.top}px;height:${Math.max(0, end - top)}px` })];
    }).flat());
  };
}

const monEvLegend = () => h('div', { class: 'ev-legend' }, MEV_KINDS.map(([k, t]) => h('span', { class: 'ev-' + k }, h('i'), t)), newTag('mon:ev'));

function monEvList(groups, sel, pick) {
  const items = groups.slice().reverse();
  const lamp = (g) => g.broke.length ? 'bad' : g.kind === 'back' ? 'warn' : g.kind === 'in' ? 'info' : '';
  return h('section', { class: 'zy-box ev-list' }, h('div', { class: 'zy-h' }, h('h2', { text: 'Правки, ' + items.length })),
    items.map((g) => h('button', { type: 'button', class: 'ev-row' + (monEvIs(g, sel) ? ' on' : ''), 'aria-pressed': String(monEvIs(g, sel)), 'aria-label': 'Правки ' + monEvWhen(g), title: monEvTitle(g), onclick: () => pick(g) },
      h('time', { text: monEvWhen(g) }), h('i', { class: ('zlamp ' + lamp(g)).trim() }),
      h('div', {}, h('b', { text: monEvTitle(g) }), g.broke.length ? h('small', { text: 'После них перестали открываться: ' + [...new Set(g.broke.map((r) => r.site))].join(', ') }) : null))));
}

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
