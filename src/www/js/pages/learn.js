'use strict';
// Interface: page: what the «learn» orchestrator has learned (approved mockup local/design/learn.html, variant A).
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ============ Что выучил роутер ============
// A row per site: the strategy the router takes now, how sure it is, successes / failures; a row opens to show every
// strategy of the profile, «Закрепить для сайта» and «Забыть». The module writes the file once a minute.

// hosts whose row is unfolded — kept outside the view: the page may be drawn again (state reload, the side rail)
const LEARN_OPEN = new Set();

const learnCur = (it) => it.strategies.find((s) => s.n === it.cur) || it.strategies[0];
const learnName = (s) => s.name || `стратегия ${s.n}`;

async function learnForget(it) {
  const all = !it;
  if (!await ask(all ? 'Забыть всё, что выучил роутер?\n\nПрофили с обучением начнут выбирать стратегии заново.' : `Забыть ${it.host}?\n\nДля этого сайта роутер начнёт выбирать стратегию заново.`, all ? 'Забыть всё' : 'Забыть', 'danger')) return null;
  return guarded(() => api('learn_forget', all ? {} : { key: it.key, host: it.host }), all ? 'Забыто' : `${it.host}: забыто`);
}

// a profile only for this site with the strategy the router has settled on — as «Применить» in the pick
async function learnPin(it) {
  const s = learnCur(it);
  if (!s?.steps.length) { toast('Стратегии этого профиля не нашлись — профиль изменили?', { err: true }); return; }
  await loadConf();
  const cur = S.conf.vars.NFQWS_ARGS_CUSTOM.trim() ? splitParts(tokensOf(S.conf.vars.NFQWS_ARGS_CUSTOM)) : [];
  const part = ['--filter-tcp=443', '--filter-l7=tls', `--hostlist-domains=${it.host}`, '--payload=tls_client_hello', ...s.steps];
  if (!await ask(`Закрепить для ${it.host}: ${learnName(s)}?\n\nПоявится отдельный профиль только для этого сайта, первым (#1); остальные профили сдвинутся на один номер.\n\nПосле сохранения nfqws2 перезапустится с проверкой: если сайты перестанут открываться или вы не подтвердите за 3 минуты, всё вернётся как было.`, 'Закрепить')) return;
  if (!await saveVars({ NFQWS_ARGS_CUSTOM: joinParts([part, ...cur]) }, `профиль для ${it.host}: выбор обучения`)) return;
  await safeRestart();
  go('#/settings/p1');
}

// learn profiles that get none of their connections, or not all of them: [title, text, profiles above]
function learnStarved() {
  return (S.state.profiles || []).filter((p) => p.desync.some((d) => d.fn === 'learn') && profShadowed(p)).map((p) => {
    if (!p.starved?.length) {
      const ids = [...new Set((p.taken || []).map((t) => t.by))];
      const by = ids.map((i) => { const q = prof(i); return q ? `#${i} «${profName(q)}»` : '#' + i; });
      return { p, kinds: 'соединений', by: ids, title: `Профиль #${p.index} «${profName(p)}»: обучение не получает соединений`,
        text: `${by.length > 1 ? 'Его порты забирают профили' : 'Его порты забирает профиль'} ${by.join(', ')} выше${p.state === 'excludes-only' ? ' — до него доходят только исключения этих профилей' : ''}. Новых записей не будет: таблица показывает то, что профиль успел получить раньше.` };
    }
    const kinds = [...new Set(p.starved.map((x) => STARVE_KIND[x.payload] || x.payload))].join(', ');
    return { p, kinds, by: [...new Set(p.starved.flatMap((x) => x.by))], title: `Профиль #${p.index} «${profName(p)}»: обучение не получает ${kinds}`,
      text: `${starvedText(p, S.state.profiles, false)}. Новых записей для ${kinds} не будет, пока эти соединения забирает профиль выше: таблица показывает то, что профиль успел получить раньше.` };
  });
}

async function viewLearn(main) {
  if (getLook().variant === 'z') return zViewLearn(main);
  const out = h('div', { class: 'stack' }, skel(1, 4));
  main.append(
    h('div', { class: 'vh' }, h('h1', { text: 'Что выучил роутер' })),
    h('p', { class: 'muted dns-lead', text: 'Профили с обучением сами выбирают стратегию для каждого сайта: запоминают, какая открывала его, и после неудач переходят на следующую по успеху. Старые результаты со временем весят меньше. Обновляется раз в минуту.' }),
    out);
  const open = LEARN_OPEN;
  let data = null;

  const pct = (x) => Math.round(x * 100);
  const barCls = (x) => x >= 0.7 ? '' : x >= 0.45 ? 'mid' : 'low';
  const bar = (score) => h('span', { class: 'lbar' }, h('i', { class: barCls(score), style: `width:${pct(score)}%` }));
  const curOf = learnCur;
  const tried = (s) => s.ok + s.fail > 0;
  const lastFail = (it) => Math.max(0, ...it.strategies.filter((s) => s.fail > 0 && s.last).map((s) => s.last));
  const stratName = learnName;

  async function forget(it) {
    const r = await learnForget(it);
    if (r) { data = r; draw(); }
  }
  const pin = learnPin;

  function row(it) {
    const s = curOf(it);
    const isOpen = open.has(it.host);
    const lf = lastFail(it);
    const toggle = () => { if (open.has(it.host)) open.delete(it.host); else open.add(it.host); draw(); };
    const main = h('tr', { 'data-key': it.key + ':' + it.host },
      h('td', { class: 'nm' }, h('button', { type: 'button', class: 'lex', 'aria-expanded': String(isOpen), 'aria-label': (isOpen ? 'Свернуть ' : 'Все стратегии ') + it.host, onclick: toggle }, icon(isOpen ? 'down' : 'chev')), h('span', { class: 'mono', text: it.host })),
      // no profile has these strategies any more (changed or removed): the record waits, the module will not use it
      h('td', { class: 'mono sm c-cur', 'data-h': 'Сейчас', text: stratName(s) + (it.profile ? '' : ' · профиль изменён') }),
      h('td', { class: 'c-sure', 'data-h': 'Уверенность' }, bar(s.score), ' ', h('span', { class: 'sm', text: pct(s.score) + ' %' })),
      h('td', { class: 'num hide-narrow', text: `${s.ok} / ${s.fail}` }),   // of the strategy taken now, as in the mockup
      h('td', { class: 'sm muted hide-narrow', text: lf ? fmtDate(lf) : '—' }),
      h('td', { class: 'num hide-narrow' }, btn('Забыть', () => forget(it), 'small ghost')));
    if (!isOpen) return [main];
    const more = h('tr', { class: 'lmore', 'data-key': 'more:' + it.key + ':' + it.host }, h('td', { colspan: 6 },
      h('div', { class: 'lstrat' }, it.strategies.map((x) => {
        const cur = x.n === it.cur;
        return [h('span', { class: cur ? 'cur' : '', text: String(x.n) }),
          h('span', { class: 'mono' + (cur ? ' cur' : ''), text: stratName(x) + (cur ? ' · сейчас' : '') }),
          bar(x.score),
          h('span', { class: 'sm' + (tried(x) ? '' : ' muted'), text: tried(x) ? `${x.ok} / ${x.fail}` : 'не пробовалась' })];
      })),
      h('div', { class: 'row', style: 'margin-top:var(--sp-3)' },
        btn('Закрепить для сайта', () => pin(it), 'small', null, { disabled: !s.steps.length }),
        btn('Забыть', () => forget(it), 'small ghost'),
        h('span', { class: 'sm muted grow', text: `«Закрепить» — отдельный профиль только для ${it.host} с этой стратегией, как «Применить» в подборе.` }))));
    return [main, more];
  }

  const starvedNotes = () => learnStarved().map((x) => keyed(notice('warn', x.title, x.text), 'starved:' + x.p.index));

  function draw() {
    if (!data) return;
    const items = data.items || [];
    if (!items.length) {
      // profiles that could switch: those with circular
      const circ = (S.state.conf_profiles || []).filter((p) => (p.desync || []).some((d) => d.fn === 'circular'));
      morphKids(out, [...starvedNotes(), keyed(panel(null, null,
        h('p', { text: 'Пока ничего не выучено.' }),
        h('p', { class: 'sm muted', text: 'Обучение работает в профилях, где вместо круговой смены стратегий (circular) стоит learn. Профиль с circular переводится одной кнопкой «Перевести на обучение» на его странице.' }),
        circ.length ? h('div', { class: 'row' }, circ.map((p) => btn(`#${p.index} «${profName(p)}»`, () => go('#/settings/p' + p.index), 'small', 'chev'))) : null,
        !data.module ? notice('warn', 'Модуля обучения на роутере нет', 'Файл nfqws-ui.lua не найден — переустановите nfqws2-ui.') : null), 'empty')]);
      return;
    }
    const profiles = [...new Set(items.map((x) => x.profile).filter(Boolean))].map((n) => { const p = prof(n); return `#${n}` + (p ? ` «${profName(p)}»` : ''); });
    morphKids(out, [...starvedNotes(), keyed(h('section', { class: 'panel' },
      h('div', { class: 'row' },
        h('span', { class: 'sm muted grow' }, plural(items.length, 'сайт', 'сайта', 'сайтов'), profiles.length ? ' · ' + (profiles.length > 1 ? 'профили ' : 'профиль ') + profiles.join(', ') : '',
          data.updated ? ' · обновлено ' + fmtAgo(routerNow() - data.updated) : ''),
        btn('Забыть всё', () => forget(null), 'small danger')),
      h('div', { class: 'scroll', 'data-whole': '' }, h('table', { class: 'tbl learn-tbl' },
        h('thead', {}, h('tr', {}, h('th', { text: 'Сайт' }), h('th', { text: 'Сейчас' }), h('th', { text: 'Уверенность' }),
          h('th', { class: 'num hide-narrow', text: 'Удачи / неудачи' }), h('th', { class: 'hide-narrow', text: 'Последняя неудача' }), h('th', { class: 'hide-narrow' }))),
        h('tbody', {}, items.flatMap(row))))), 'tbl')]);
  }

  async function load() {
    const r = await api('learn_get').catch((e) => { morphKids(out, [keyed(notice('bad', 'Не удалось получить', e.message), 'err')]); return null; });
    if (r) { data = r; draw(); }
  }
  await load();
  // the module writes once a minute: refresh while the page is open
  const t = setInterval(() => { if (!out.isConnected) { clearInterval(t); return; } load(); }, 60000);
}

// ============ Z: «Что выучил роутер» (mockup local/design/learn-v1.html, variant А) ============

const LN_CAT = {
  ok: ['ok', 'открывается'],
  fail: ['warn', 'были неудачи'],
  none: ['bad', 'ни одна не открывает'],
  new: ['skip', 'ещё не проверялся'],
};
const LN_LAMP = {
  ok: 'Текущая стратегия открывает сайт',
  warn: 'Были неудачи, но не у всех стратегий',
  bad: 'Ни одна стратегия профиля не открыла сайт',
  skip: 'Обучение ещё не проверяло этот сайт',
};
const LN_RUN = { ok: 'только удачи', warn: 'удачи и неудачи', bad: 'только неудачи', skip: 'не пробовалась' };
const lnTried = (s) => s.ok + s.fail > 0;
const lnKind = (s) => s.ok > 0 && s.fail > 0 ? 'warn' : s.ok > 0 ? 'ok' : s.fail > 0 ? 'bad' : 'skip';
const lnNum = (x) => String(Math.round(x * 10) / 10).replace('.', ',');
const lnPct = (x) => Math.round(x * 100);
const lnDay = (t) => fmtDate(t).slice(0, 5);
const lnIsIp = (host) => /^[0-9.:]+$/.test(host);
function lnCat(it) {
  const c = learnCur(it);
  if (!it.strategies.some(lnTried)) return 'new';
  if (c.ok > 0 && c.ok >= c.fail) return 'ok';
  if (it.strategies.every((s) => lnTried(s) && s.ok === 0)) return 'none';
  return 'fail';
}
const lnBar = (x) => h('span', { class: 'lbar' }, h('i', { class: x >= 0.7 ? '' : x >= 0.45 ? 'mid' : 'low', style: `width:${lnPct(x)}%` }));
const lnLink = (i, cls = 'small') => h('a', { class: 'btn ' + cls, href: '#/settings/p' + i }, icon('chev'), h('btn-l', {}, `Профиль #${i}`));

// the box of the sites table is as tall as the screen: its rows scroll inside, the search, the head and the legend stay
function lnFit(box) {
  if (!box.isConnected) return;
  const top = document.querySelector('header.top'), bot = document.querySelector('nav.bottom');
  const tH = top && ['sticky', 'fixed'].includes(getComputedStyle(top).position) ? Math.ceil(top.getBoundingClientRect().height) : 0;
  const bH = bot && getComputedStyle(bot).display !== 'none' ? Math.ceil(bot.getBoundingClientRect().height) : 0;
  box.style.height = Math.max(400, Math.floor((innerHeight - tH - bH - 32) / 2) * 2) + 'px';
  // the scrollbar runs along the rows only, not along the stuck table head
  const sc = box.querySelector(':scope > .scroll'), th = sc?.querySelector('thead');
  sc?.style.setProperty('--thead-h', (th && getComputedStyle(th).display !== 'none' ? Math.round(th.getBoundingClientRect().height) : 0) + 'px');
}

// a place in the page for blocks that are drawn again on refresh: they go straight into the page (its gaps stay), the table box stays put
const lnSlot = () => {
  const a = document.createComment('');
  let cur = [];
  return { a, get isConnected() { return a.isConnected; }, replaceChildren: (...n) => { cur.forEach((x) => x.remove()); cur = n.filter((x) => x && typeof x === 'object'); a.before(...cur); } };
};

async function zViewLearn(main) {
  const vdBox = lnSlot(), sharesBox = lnSlot(), tilesBox = lnSlot(), howBox = lnSlot(), emptyBox = lnSlot();
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Найти сайт', 'aria-label': 'Найти сайт', oninput: () => drawRows() });
  const body = h('tbody');
  const scroll = h('div', { class: 'scroll' }, h('table', { class: 'tbl ph-tbl' },
    h('thead', {}, h('tr', {}, h('th'), h('th', { text: 'Сайт' }), h('th', { text: 'Стратегии' }), h('th', { text: 'Последняя запись' }), h('th', { class: 'wide', text: 'Сейчас' }), h('th'))), body));
  const boxTitle = h('h2', { text: 'Сайты' });
  const tableBox = h('section', { class: 'zy-box ph-box ln-fit' },
    h('div', { class: 'zy-h' }, boxTitle),
    h('div', { class: 'ph-tools' }, search, h('span', { class: 'grow' }), btn('Забыть всё', () => forget(null), 'small danger', 'trash')),
    scroll,
    h('div', { class: 'zy-foot' },
      h('div', { class: 'ph-legend' }, h('span', { text: 'Стратегии профиля по номеру:' }),
        ['ok', 'warn', 'bad', 'skip'].map((k) => h('span', {}, h('span', { class: 'ph-runs' }, h('i', { class: k })), LN_RUN[k]))),
      h('p', { class: 'sm', text: 'Обновляется раз в минуту. «Закрепить» — отдельный профиль только для этого сайта с текущей стратегией, как «Применить» в подборе.' })));
  main.append(h('div', { class: 'vh' }, h('h1', { text: 'Что выучил роутер' })), vdBox.a, sharesBox.a, tilesBox.a, emptyBox.a, zSnap(tableBox, '.ph-runs, .lbar, .ln-site'), howBox.a);
  tableBox.hidden = true;
  vdBox.replaceChildren(skel(1, 3));
  const fit = () => { if (!main.isConnected) { removeEventListener('resize', fit); return; } if (!tableBox.hidden) lnFit(tableBox); };
  addEventListener('resize', fit);

  let data = null, items = [];

  async function forget(it) {
    const r = await learnForget(it);
    if (r) { data = r; draw(); }
  }

  function rowMore(it) {
    const s = learnCur(it);
    return h('tr', { class: 'lmore' }, h('td', { colspan: 6 },
      h('div', { class: 'lstrat' }, it.strategies.map((x) => {
        const cur = x.n === it.cur;
        return [h('span', { class: cur ? 'cur' : '', text: String(x.n) }),
          h('span', { class: 'mono' + (cur ? ' cur' : ''), text: learnName(x) + (cur ? ' · сейчас' : '') }),
          lnBar(x.score),
          h('span', { class: 'sm' + (lnTried(x) ? '' : ' muted'), text: lnTried(x) ? `${lnNum(x.ok)} / ${lnNum(x.fail)}` : 'не пробовалась' })];
      })),
      h('div', { class: 'row', style: 'margin-top:var(--sp-3)' },
        btn('Закрепить для сайта', () => learnPin(it), 'small', 'pin', { disabled: !s.steps.length }),
        btn('Забыть', () => forget(it), 'small ghost', 'trash'),
        h('span', { class: 'sm muted grow', text: `«Закрепить» — отдельный профиль только для ${it.host} с этой стратегией, как «Применить» в подборе.` }))));
  }

  // unfolding inserts or removes the row under it: the table is not drawn again, the scroll and the focus stay
  function toggle(it, tr, b) {
    const k = it.key + ':' + it.host;
    if (LEARN_OPEN.has(k)) { LEARN_OPEN.delete(k); if (tr.nextElementSibling?.classList.contains('lmore')) tr.nextElementSibling.remove(); }
    else { LEARN_OPEN.add(k); tr.after(rowMore(it)); }
    const o = LEARN_OPEN.has(k);
    b.setAttribute('aria-expanded', String(o));
    b.setAttribute('aria-label', (o ? 'Свернуть ' : 'Все стратегии ') + it.host);
    b.replaceChildren(icon(o ? 'down' : 'chev'));
    zvSnapAll();
  }

  function row(it) {
    const c = learnCur(it), k = LN_CAT[it.cat][0], lf = Math.max(0, ...it.strategies.filter((s) => s.fail > 0 && s.last).map((s) => s.last));
    const o = LEARN_OPEN.has(it.key + ':' + it.host);
    const opened = it.strategies.filter((s) => s.ok > 0).length;
    const tip = (s) => `${s.n}. ${learnName(s)}: ${LN_RUN[lnKind(s)]}` + (lnTried(s) ? `\nудач ${lnNum(s.ok)}, неудач ${lnNum(s.fail)}` : '') + (s.last ? `\nпоследняя запись ${fmtDate(s.last)}` : '') + (s.n === it.cur ? '\nстоит сейчас' : '');
    const ex = h('button', { type: 'button', class: 'lex', 'data-host': it.host, 'aria-expanded': String(o), 'aria-label': (o ? 'Свернуть ' : 'Все стратегии ') + it.host }, icon(o ? 'down' : 'chev'));
    const tr = h('tr', {},
      h('td', {}, phLamp(k, LN_LAMP[k])),
      h('td', {}, h('span', { class: 'ln-site' }, ex, h('a', { class: 'ph-site', href: pickHistHref(it.host), text: it.host }))),
      h('td', {}, h('span', { class: 'ph-runs' }, it.strategies.map((s) => h('i', { class: lnKind(s), title: tip(s) })))),
      h('td', { class: 'date', text: it.lastT ? fmtDate(it.lastT) : '—' }),
      h('td', {}, h('div', { class: 'ph-out' }, h('b', { class: 'ph-best', text: `${c.n}. ${learnName(c)}` + (it.profile ? '' : ' · профиль изменён') }),
        h('span', { class: 'ln-sure' }, lnBar(c.score), `уверенность ${lnPct(c.score)} %`),
        h('span', { text: `удач ${lnNum(c.ok)}, неудач ${lnNum(c.fail)}` + (lf ? `, последняя неудача ${fmtDate(lf)}` : '') }),
        h('span', { text: `${opened} из ${it.strategies.length} стратегий открывали сайт` }))),
      h('td', {}, h('div', { class: 'ph-acts' },
        it.cat === 'none' && !lnIsIp(it.host) ? h('a', { class: 'btn small', href: pickHref(it.host), title: `Подбор стратегии для ${it.host}` }, icon('play'), h('btn-l', {}, 'Подобрать')) : null,
        btn('', () => learnPin(it), 'small', 'pin', { title: 'Закрепить: отдельный профиль только для этого сайта с текущей стратегией', 'aria-label': 'Закрепить ' + it.host, disabled: !c.steps.length }),
        btn('', () => forget(it), 'small ghost', 'trash', { title: 'Забыть сайт', 'aria-label': 'Забыть ' + it.host }))));
    ex.addEventListener('click', () => toggle(it, tr, ex));
    return o ? [tr, rowMore(it)] : [tr];
  }

  function drawRows() {
    const q = search.value.trim().toLowerCase();
    const order = { none: 0, fail: 1, ok: 2, new: 3 };
    const list = items.filter((it) => !q || it.host.includes(q)).sort((a, b) => order[a.cat] - order[b.cat] || b.lastT - a.lastT || a.host.localeCompare(b.host));
    // a refresh keeps the focused button of the row (the scroll box is the same element and keeps its place)
    const f = document.activeElement, fHost = body.contains(f) ? f.closest('tr')?.querySelector('.lex')?.dataset.host : null;
    const fIdx = fHost ? [...f.closest('tr').querySelectorAll('button, a')].indexOf(f) : -1;
    body.replaceChildren(...(list.length ? list.flatMap(row) : [h('tr', {}, h('td', { colspan: 6, class: 'muted', text: 'Ничего не найдено.' }))]));
    if (fHost) body.querySelector(`.lex[data-host="${CSS.escape(fHost)}"]`)?.closest('tr').querySelectorAll('button, a')[fIdx]?.focus({ preventScroll: true });
    zvSnapAll();
  }

  function draw() {
    items = data.items || [];
    items.forEach((it) => { it.cat = lnCat(it); it.lastT = Math.max(0, ...it.strategies.map((s) => s.last || 0)); });
    const T = data.updated || routerNow();
    const starved = learnStarved();
    // the profile the page is about: the one with the most sites
    const cnt = new Map();
    items.forEach((it) => cnt.set(it.profile, (cnt.get(it.profile) || 0) + 1));
    const pn = [...cnt.entries()].filter(([n]) => n).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    const P = pn ? prof(pn) : null;
    const mine = items.filter((it) => it.profile === pn);
    const strats = (mine[0] || items[0])?.strategies || [];
    const nSites = plural(items.length, 'сайт', 'сайта', 'сайтов');
    const by = (k) => items.filter((it) => it.cat === k);

    if (!items.length) {
      const learnP = (S.state.profiles || []).filter((p) => p.desync.some((d) => d.fn === 'learn'));
      const circ = (S.state.conf_profiles || []).filter((p) => (p.desync || []).some((d) => d.fn === 'circular'));
      const st = starved[0];
      vdBox.replaceChildren(
        st ? zCheckVerdict('warn', `Профиль #${st.p.index}`, `Обучение не получает ${st.kinds}`, st.text.replace('таблица показывает то, что профиль успел получить раньше', 'выучить нечего'), st.by.map((i) => lnLink(i)))
          : learnP.length ? zCheckVerdict('skip', 'Обучение', 'Пока ничего не выучено', `Записи появятся, когда через ${learnP.length > 1 ? 'профили' : 'профиль'} ${learnP.map((p) => '#' + p.index).join(', ')} пройдут соединения.`, [])
          : zCheckVerdict('skip', 'Обучение', 'Ни один профиль не обучается', circ.length ? 'Обучение работает в профилях, где вместо circular стоит learn. Профиль с circular переводится одной кнопкой «Перевести на обучение» на его странице.' : 'Обучение работает в профилях, где вместо circular стоит learn. Сейчас в конфиге нет профилей ни с learn, ни с circular, так что переводить нечего.',
            circ.map((p) => lnLink(p.index))),
        ...starved.slice(st ? 1 : 0).map((x) => notice('warn', x.title, x.text)),
        !data.module ? notice('warn', 'Модуля обучения на роутере нет', 'Файл nfqws-ui.lua не найден — переустановите nfqws2-ui.') : '');
      sharesBox.replaceChildren();
      const w = (s, b, sp) => h('div', { class: 'dg-k' }, h('small', { text: s }), h('b', { text: b }), h('span', { text: sp }), h('span', { class: 'ph-runs' }, h('i', { class: 'skip', title: sp })));
      tilesBox.replaceChildren(h('div', { class: 'dg-kpi' }, w('Сайты', '0', 'ничего не выучено'), w('Стратегии', '—', learnP.length ? 'записей нет' : 'нет профиля с learn'),
        w('Не открываются', '0', 'появятся, если ни одна стратегия не откроет сайт'), w('Последняя запись', '—', 'записей нет')));
      emptyBox.replaceChildren(h('section', { class: 'zy-box' }, h('div', { class: 'zy-h' }, h('h2', { text: 'Сайты' })), h('div', { class: 'zf-form' },
        h('p', { text: 'Пока ничего не выучено.' }),
        h('p', { class: 'sm muted', text: 'Обучение работает в профилях, где вместо круговой смены стратегий (circular) стоит learn. Профиль с circular переводится одной кнопкой «Перевести на обучение» на его странице.' }))));
      tableBox.hidden = true;
      howBox.replaceChildren();
      return;
    }

    // verdict: does learning get its connections, then sites no strategy opens, then how long it has been quiet
    const none = by('none').sort((a, b) => b.lastT - a.lastT);
    const lastT = Math.max(...items.map((x) => x.lastT));
    const quiet = Math.floor((T - lastT) / 86400);
    const q = quiet >= 3 ? ` Последняя запись — ${lnDay(lastT)}, ${plural(quiet, 'день', 'дня', 'дней')} обучение ничего не записывало.` : '';
    const eye = pn ? `Профиль #${pn}, ${nSites}` : nSites;
    const st = starved.find((x) => x.p.index === pn) || starved[0];
    const vd = st ? zCheckVerdict('warn', st.p.index === pn ? eye : `Профиль #${st.p.index}`, `Обучение не получает ${st.kinds}`, st.text + q, st.by.map((i) => lnLink(i)))
      : none.length ? zCheckVerdict('bad', eye, `${none.map((x) => x.host).join(' и ')} не ${none.length > 1 ? 'открывают' : 'открывает'} ни одна из ${strats.length} стратегий`,
        `Роутер перепробовал все стратегии профиля, удач нет. Обучение будет крутить их дальше, но сайту нужна другая стратегия — её найдёт подбор${none.length > 1 ? ': кнопка «Подобрать» — в строке каждого сайта' : ''}.${q}`,
        none.length === 1 && !lnIsIp(none[0].host) ? [h('a', { class: 'btn primary', href: pickHref(none[0].host) }, icon('play'), h('btn-l', {}, 'Подобрать'))] : [])
      : zCheckVerdict(quiet >= 3 ? 'warn' : 'ok', pn ? `Профиль #${pn}` : nSites, quiet >= 3 ? `Обучение ${plural(quiet, 'день', 'дня', 'дней')} ничего не записывало` : 'Обучение работает', q.trim() || null, []);
    vdBox.replaceChildren(vd, ...starved.filter((x) => x !== st).map((x) => notice('warn', x.title, x.text)));

    // per strategy of the page's profile: totals over its sites
    const tot = strats.map((s) => {
      let ok = 0, fail = 0, on = 0, last = 0;
      mine.forEach((it) => { const x = it.strategies.find((y) => y.n === s.n); if (x) { ok += x.ok; fail += x.fail; last = Math.max(last, x.last || 0); } if (it.cur === s.n) on++; });
      return { n: s.n, name: learnName(s), ok, fail, on, last };
    });
    sharesBox.replaceChildren(zShares([
      { title: 'Сайты', sub: nSites, segs: ['ok', 'fail', 'none', 'new'].map((k) => [LN_CAT[k][0], LN_CAT[k][1], by(k).length]) },
      { title: 'На какой стратегии сейчас', sub: pn ? `профиль #${pn}` : null, segs: tot.map((s, i) => [['info', 'mid', 'skip'][i % 3], `стратегия ${s.n}`, s.on]) }]) || '');

    const tile = (lvl, label, value, sub, cells) => h('div', { class: 'dg-k ' + lvl }, h('small', { text: label }), h('b', { text: value }), h('span', { text: sub }), h('span', { class: 'ph-runs' }, cells));
    const wins = items.filter((it) => it.strategies.some((s) => s.ok > 0));
    const most = tot.length ? tot.reduce((a, b) => (b.on > a.on ? b : a)) : null;
    tilesBox.replaceChildren(zSnap(h('div', { class: 'dg-kpi' },
      tile(none.length ? 'bad' : 'ok', 'Не открываются', String(none.length), none.length ? 'ни одна стратегия профиля' : 'таких сайтов нет',
        none.length ? none.map((it) => h('i', { class: 'bad', title: `${it.host}: ${it.strategies.map((s) => `${s.n} — неудач ${lnNum(s.fail)}`).join(', ')}` }))
          : [h('i', { class: 'ok', title: 'Каждый проверенный сайт хоть одна стратегия открывала' })]),
      tile(wins.length ? '' : 'warn', 'Удачи', plural(wins.length, 'сайт', 'сайта', 'сайтов'), `из ${items.length}, где хоть одна стратегия открывала`,
        wins.length ? wins.map((it) => h('i', { class: 'ok', title: `${it.host}: ${it.strategies.filter((s) => s.ok > 0).map((s) => `${s.n} — удач ${lnNum(s.ok)}`).join(', ')}` }))
          : [h('i', { class: 'skip', title: 'Ни одной удачи не записано' })]),
      tile('', pn ? `Стратегии профиля #${pn}` : 'Стратегии', String(strats.length), most ? `больше всего на ${most.n}-й — ${plural(most.on, 'сайт', 'сайта', 'сайтов')}` : '',
        tot.map((s) => h('i', { class: lnKind(s), title: `${s.n}. ${s.name}: стоит у ${plural(s.on, 'сайта', 'сайтов', 'сайтов')}, удач ${lnNum(s.ok)}, неудач ${lnNum(s.fail)}` }))),
      tile(quiet >= 3 ? 'warn' : '', 'Последняя запись', lnDay(lastT), `${quiet >= 1 ? plural(quiet, 'день', 'дня', 'дней') + ' назад' : 'сегодня'}, у каждой стратегии своя`,
        tot.map((s) => h('i', { class: !s.last ? 'skip' : T - s.last < 3 * 86400 ? 'ok' : 'bad', title: `${s.n}. ${s.name}: ${s.last ? 'последняя запись ' + fmtDate(s.last) : 'записей нет'}` })))), '.ph-runs'));

    emptyBox.replaceChildren();
    boxTitle.textContent = `Сайты, ${items.length}`;
    tableBox.hidden = false;
    drawRows();
    lnFit(tableBox);

    // «Как работает»: the learn parameters of the profile in words (defaults as in nfqws2: fails 3, time 60, retrans 3)
    const lp = Object.fromEntries(((P?.desync || []).find((d) => d.fn === 'learn')?.params || '').split(':').filter(Boolean).map((x) => x.split('=')));
    const fails = Number(lp.fails) || 3, time = Number(lp.time) || 60, retrans = Number(lp.retrans) || 3, nld = Number(lp.nld) || 0;
    const line = (label, main2, small) => h('div', { class: 'cf-line top' }, h('span', { class: 'cf-lbl au', text: label }), h('div', { class: 'au-set grow' }, h('span', {}, ...[].concat(main2)), small ? h('small', {}, ...[].concat(small)) : null));
    const code = (t) => h('code', { text: t });
    const params = Object.entries(lp).map(([k, v]) => `${k}=${v}`).join(':');
    howBox.replaceChildren(pn ? h('section', { class: 'zy-box' },
      h('div', { class: 'zy-h' }, h('h2', { text: 'Как работает' }), h('span', {}, `профиль #${pn}, `, code('learn' + (params ? ':' + params : ''))), lnLink(pn)),
      h('div', { class: 'zf-form' },
        line('Выбор', 'Для каждого сайта берётся стратегия с лучшим счётом: (удачи + 1) / (удачи + неудачи + 2). Непробованная считается за 50 %.'),
        line('Переход', `После ${plural(fails, 'неудачи', 'неудач', 'неудач')} за ${time % 60 ? plural(time, 'секунду', 'секунды', 'секунд') : plural(time / 60, 'минуту', 'минуты', 'минут')} — на следующую по счёту, не по номеру`,
          [`Неудача — устройство ${retrans} раза повторило отправку, а сервер не ответил (`, code(`retrans=${retrans}`), '). Удача — сервер прислал 2 КБ ответа. Неудачи считаются в окне ', code(`time=${time}`), ' секунд.']),
        line('Что считается сайтом', nld ? `Домен ${nld}-го уровня: www.rutracker.org и rutracker.org — одна запись` : 'Имя сайта целиком: www.rutracker.org и rutracker.org — разные записи',
          [code(nld ? `nld=${nld}` : 'nld не задан'), '. Соединения по IP без имени записываются адресом.']),
        line('Старые результаты', 'Весят вдвое меньше каждые 7 дней', 'Стратегия, которая перестала работать, не держится на старых удачах.'),
        h('div', { class: 'zf-foot' }, h('span', { text: 'Роутер записывает выученное раз в минуту и копирует рядом с конфигом nfqws2, так что оно переживает перезагрузку. Если профиль изменить, записи со старыми стратегиями не используются.' })))) : '');
  }

  async function load() {
    const r = await api('learn_get').catch((e) => { vdBox.replaceChildren(notice('bad', 'Не удалось получить', e.message)); return null; });
    if (r) { data = r; draw(); }
  }
  await load();
  const t = setInterval(() => { if (!main.isConnected || !vdBox.isConnected) { clearInterval(t); return; } load(); }, 60000);
}
