'use strict';

const ZV_RANK = { none: 0, z: 1, ok: 2, warn: 3, stack: 4, bar: 5 };
const zvBadness = (x) => x.w ?? (x.k === 'stack' ? 1 - x.v : x.v || 0);
const zvMerge = (a, b) => {
  const worse = ZV_RANK[b.k] > ZV_RANK[a.k] || (b.k === a.k && zvBadness(b) > zvBadness(a));
  return { ...(worse ? b : a), t: [a.t, b.t].filter(Boolean).join('\n'), ts: a.ts ?? b.ts };
};
const zvCol = (x, H) => x.k === 'stack' ? h('i', { title: x.t || null, 'data-t': x.ts ?? null }, h('s', { style: `height:${Math.min(Math.round(x.v * H), H - 4)}px` }))
  : x.k === 'z' || x.k === 'none' ? h('i', { class: x.k, title: x.t || null, 'data-t': x.ts ?? null })
  : h('i', { class: x.k, style: `height:${Math.max(Math.round(H / 3), Math.round(x.v * H))}px`, title: x.t || null, 'data-t': x.ts ?? null });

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
  zvSpread(s);
  if (isCap) { cap.style.marginLeft = '0px'; if (cap.classList.contains('ch-axis')) cap.style.width = '100%'; }
}

function zvSpread(strip) {
  const items = [...strip.children], n = items.length;
  if (!n) return;
  strip.style.gap = '0px';
  strip.style.justifyContent = 'flex-start';
  items.forEach((el) => { el.style.marginLeft = '0px'; });
  const sr = strip.getBoundingClientRect(), off = Math.ceil(sr.left) - sr.left, room = Math.floor(sr.right) - Math.ceil(sr.left);
  const w = Math.round(items[0].getBoundingClientRect().width), gaps = Math.max(0, room - n * w);
  items.forEach((el, i) => {
    el.style.marginLeft = i ? (n > 1 ? Math.floor(i * gaps / (n - 1)) - Math.floor((i - 1) * gaps / (n - 1)) : 0) + 'px' : off.toFixed(3) + 'px';
  });
}

const zvWidth = new WeakMap();
const zvObserver = new ResizeObserver((es) => es.forEach(({ target }) => {
  if (!target.isConnected) { zvObserver.unobserve(target); zvWidth.delete(target); return; }
  const w = Math.round(target.getBoundingClientRect().width);
  if (zvWidth.get(target) === w) return;
  if (target._zshare) target._zshare(target); else if (target._zstrip) zvStrip(target); else zvFit(target);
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

function zvSnap(box) {
  const els = [...box.querySelectorAll(box._zsnap)];
  els.forEach((e) => { e.style.translate = ''; });
  const at = els.map((e) => e.getBoundingClientRect());
  els.forEach((e, i) => {
    const dx = Math.round(at[i].left) - at[i].left, dy = Math.round(at[i].top) - at[i].top;
    if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) e.style.translate = `${dx.toFixed(2)}px ${dy.toFixed(2)}px`;
  });
}
const zvSnapped = new Set();
let zvSnapFrame = 0;
const zvSnapAll = () => {
  cancelAnimationFrame(zvSnapFrame);
  zvSnapFrame = requestAnimationFrame(() => zvSnapped.forEach((b) => { if (b.isConnected) zvSnap(b); else { zvSnapped.delete(b); zvSnapObserver.unobserve(b); } }));
};
const zvSnapObserver = new ResizeObserver(zvSnapAll);
document.fonts?.addEventListener('loadingdone', zvSnapAll);
function zSnap(box, sel) {
  box._zsnap = sel;
  zvSnapped.add(box);
  zvSnapObserver.observe(box);
  const main = document.getElementById('main');
  if (main) zvSnapObserver.observe(main);
  document.fonts?.ready.then(zvSnapAll);
  return box;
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

const ZR_PAYLOAD = { tls_client_hello: 'ClientHello', quic_initial: 'QUIC Initial', http_req: 'HTTP-запрос' };
const ZR_SEND = /^LUA: (\w+): sending (.*?)(?: :)? (\d+)-(\d+) len=(\d+)(?: seqovl=(\d+))?(?: : (.*))?$/;
const ZR_FAKE = /^LUA: fake: /;
const zrLabel = (fn, what) => {
  if (/^before_host/.test(what)) return ['до имени', 'real'];
  if (/^fake host/.test(what)) return ['ложное имя', 'fake'];
  if (/^real host/.test(what)) return ['имя сайта', 'host'];
  if (/^after_host/.test(what)) return ['после имени', 'real'];
  const m = what.match(/^(fake )?(?:real )?part (\d+)/);
  if (m) return [(m[1] ? 'ложный кусок ' : 'кусок ') + m[2], m[1] ? 'fake' : 'real'];
  return [fn === 'tcpseg' ? 'сегмент' : what, 'real'];
};
const zrAscii = (rest) => { const m = (rest || '').match(/^(?:[0-9A-F]{2} )+\s(.*)$/); return m && !m[1].includes('...') ? m[1].trim() : null; };

function zRulerParse(lines) {
  const start = lines.findIndex((l) => ZR_SEND.test(l) || ZR_FAKE.test(l));
  if (start < 0) return null;
  let len = 0, type = '';
  for (let i = start; i >= 0 && (!len || !type); i--) {
    const lm = !len && lines[i].match(/^(?:TCP|UDP): len=(\d+)/); if (lm) len = Number(lm[1]);
    const tm = !type && lines[i].match(/payload_type=(\w+)/); if (tm) type = tm[1];
  }
  const conn = (from) => {
    for (let i = from; i >= 0; i--) { const m = lines[i].match(/^IP[46]: .* sport=(\d+)(?: .*? seq=(\d+))?/); if (m) return m[1] + ':' + (m[2] || ''); }
    return '';
  };
  const group = (from) => {
    const p = [];
    let host = null, fn = null, i = from;
    while (i > 0 && !lines[i - 1].startsWith('packet:')) i--;
    for (; i < lines.length && !lines[i].startsWith('packet:'); i++) {
      const l = lines[i];
      const hm = l.match(/^LUA: \w+: resolved host range: (\d+) (\d+)/);
      if (hm) host = [Number(hm[1]), Number(hm[2])];
      if (ZR_FAKE.test(l)) { p.push({ name: 'ложный пакет', kind: 'fake', whole: true }); fn = fn || 'fake'; continue; }
      const m = l.match(ZR_SEND);
      if (!m) continue;
      fn = m[1];
      const [name, kind] = zrLabel(m[1], m[2]);
      p.push({ name, kind, a: Number(m[3]), b: Number(m[4]), ovl: Number(m[6] || 0), text: kind !== 'real' && /host/.test(m[2]) ? zrAscii(m[7]) : null });
    }
    if (p.length && !p.some((x) => !x.whole)) p.push({ name: 'сам пакет, целиком', kind: 'real', a: 0, b: len ? len - 1 : 0, all: true });
    return { p, host, fn, end: i };
  };
  const g = group(start);
  if (!g.p.length) return null;
  len = len || Math.max(...g.p.map((x) => (x.b ?? 0) + 1));
  const sig = (q) => q.map((x) => x.whole ? 'f' : `${x.a}-${x.b}`).join(' ');
  const key = conn(start);
  let repeats = 0;
  for (let i = g.end; i < lines.length; i++) {
    if (!(ZR_SEND.test(lines[i]) || ZR_FAKE.test(lines[i]))) continue;
    const k = group(i);
    if (k.p.length && conn(i) === key && sig(k.p) === sig(g.p)) repeats++;
    i = k.end;
  }
  return { len, type: ZR_PAYLOAD[type] || 'Пакет', fn: g.fn, host: g.host, pieces: g.p, repeats };
}

function zRulerSum(r) {
  const fakes = r.pieces.filter((x) => x.kind === 'fake');
  const real = r.pieces.length - fakes.length;
  const hostP = r.pieces.find((x) => x.kind === 'host');
  const fakeName = fakes.find((x) => x.text)?.text;
  const code = (t) => h('code', { text: t });
  if (r.fn === 'hostfakesplit' && hostP) {
    return [`${r.type} ушёл ${plural(r.pieces.length, 'куском', 'кусками', 'кусками')}. Имя сайта `, hostP.text ? code(hostP.text) : null,
      ` отправлено между ${fakes.length === 2 ? 'двумя ложными именами' : plural(fakes.length, 'ложным именем', 'ложными именами', 'ложными именами')}`, fakeName ? ' ' : null, fakeName ? code(fakeName) : null, '.'];
  }
  if (r.pieces.every((x) => x.whole || x.all)) return [`Перед пакетом ${fakes.length === 1 ? 'ушёл ложный' : 'ушли ' + plural(fakes.length, 'ложный', 'ложных', 'ложных')}, сам ${r.type} ушёл целиком.`];
  const reals = r.pieces.filter((x) => x.kind !== 'fake');
  const cuts = [...new Set(reals.filter((x) => x.a > 0).map((x) => x.a))].sort((a, b) => a - b);
  const back = reals.some((x, i) => i && x.a < reals[i - 1].a);
  return [`${r.type} ушёл ${plural(real, 'куском', 'кусками', 'кусками')}${back ? ' в обратном порядке' : ''}`
    + (cuts.length ? `, ${cuts.length === 1 ? 'разрез на байте' : 'разрезы на байтах'} ${cuts.join(', ').replace(/, (\d+)$/, ' и $1')}` : '')
    + (fakes.length ? `, ${plural(fakes.length, 'ложный кусок', 'ложных куска', 'ложных кусков')}` : '') + '.'];
}

// The first packet the strategy cut, as a byte ruler: a row per piece in send order, the bar on its bytes (NFQ-L378, stage 2)
function zRuler(lines) {
  const r = zRulerParse(lines || []);
  if (!r) return null;
  const pc = (b) => (b / r.len * 100).toFixed(3) + '%';
  const band = r.host ? `--g: linear-gradient(90deg, transparent ${pc(r.host[0])}, var(--zr-band) ${pc(r.host[0])}, var(--zr-band) ${pc(r.host[1] + 1)}, transparent ${pc(r.host[1] + 1)})` : null;
  const rows = r.pieces.map((x, i) => h('div', { class: 'zr-r ' + x.kind },
    h('span', { class: 'zr-n', text: String(i + 1) }),
    h('span', { class: 'zr-l' }, h('span', { text: x.name }), ...(x.text ? [h('code', { text: x.text })] : [])),
    h('span', { class: 'zr-t', style: band },
      h('i', { style: x.whole ? 'left:0;width:100%' : `left:${pc(x.a)};width:${pc(x.b - x.a + 1)}` }, ...(x.ovl ? [h('s')] : []))),
    h('span', { class: 'zr-b', text: (x.whole ? 'весь' : x.a === x.b ? String(x.a) : `${x.a}–${x.b}`) + (x.ovl ? ` +${x.ovl}` : '') })));
  const axis = h('div', { class: 'zr-ax' }, h('span', { text: '0' }),
    ...(r.host ? [h('em', { style: `left:${pc((r.host[0] + r.host[1] + 1) / 2)}`, text: 'имя' })] : []), h('span', { text: String(r.len - 1) }));
  return h('section', { class: 'zy-box zr-box' },
    h('div', { class: 'zy-h' }, h('h2', { text: 'Как ушёл первый пакет' }), h('span', { text: `${r.type}, ${plural(r.len, 'байт', 'байта', 'байт')}, ${r.fn}` })),
    h('div', { class: 'zr-rows' }, ...rows, axis),
    h('div', { class: 'zr-sum' }, h('span', {}, ...zRulerSum(r).filter((x) => x != null)),
      ...(r.repeats ? [h('span', { class: 'zr-rep' }, h('i', { class: 'zlamp warn' }), `Ядро отправляло этот пакет повторно ${r.repeats === 1 ? 'ещё раз' : 'ещё ' + plural(r.repeats, 'раз', 'раза', 'раз')}: ответа не было.`)] : [])));
}

const ZS_MIN = 4, ZS_GAP = 2, ZS_COL = 320, ZS_COLGAP = 32;
function zsFitBar(bar) {
  const kids = [...bar.children];
  const ns = kids.map((k) => Number(k.dataset.n));
  const W = bar.clientWidth - ZS_GAP * (kids.length - 1);
  const tot = ns.reduce((a, b) => a + b, 0);
  if (W <= 0 || !tot) return;
  const exact = ns.map((n) => n / tot * W);
  const w = exact.map((x) => Math.max(ZS_MIN, Math.floor(x)));
  let over = w.reduce((a, b) => a + b, 0) - W;
  while (over > 0) { const i = w.indexOf(Math.max(...w)); w[i]--; over--; }
  const rem = exact.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; over < 0; k++, over++) w[rem[k % rem.length][1]]++;
  kids.forEach((k, i) => { k.style.width = w[i] + 'px'; });
}
function zsFitBox(box) {
  const cs = getComputedStyle(box);
  const W = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  if (box.children.length < 2 || W < 2 * ZS_COL + ZS_COLGAP) { box.style.gridTemplateColumns = '100%'; return; }
  const a = Math.floor((W - ZS_COLGAP) / 2);
  box.style.gridTemplateColumns = `${a}px ${W - ZS_COLGAP - a}px`;
}

// Share bars above the tiles (NFQ-L378, stage 3): a column per measure, pieces of whole pixels, at least 4 px each.
// A measure is { title, sub, segs: [[tone, label, count, group]] }; zero pieces are left out
function zShares(dims) {
  dims = dims.map((d) => ({ ...d, segs: d.segs.filter((x) => x[2] > 0) })).filter((d) => d.segs.length);
  if (!dims.length) return null;
  const col = (d) => {
    const bar = h('div', { class: 'zs-bar', role: 'img', 'aria-label': `${d.title}: ${d.segs.map((x) => `${x[1]} ${x[2]}`).join(', ')}` },
      d.segs.map(([c, , n]) => h('i', { class: c, 'data-n': String(n) })));
    bar._zshare = zsFitBar;
    zvObserver.observe(bar);
    const lg = [];
    d.segs.forEach(([c, t, n, g], i) => {
      if (g && g !== d.segs[i - 1]?.[3]) lg.push(h('em', { text: g }));
      lg.push(h('span', {}, h('i', { class: c }), t + ' ', h('b', { text: String(n) })));
    });
    return h('div', { class: 'zs-d' }, h('div', { class: 'zs-h' }, h('b', { text: d.title }), ...(d.sub ? [h('span', { text: d.sub })] : [])),
      bar, h('div', { class: 'zs-lg' }, lg));
  };
  const box = h('section', { class: 'zy-box zs-box', 'data-whole': '1' }, dims.map(col));
  box._zshare = zsFitBox;
  zvObserver.observe(box);
  return box;
}
