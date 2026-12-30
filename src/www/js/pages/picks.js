'use strict';
// Interface: page: pick history.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ============ История подборов: что и когда работало для каждого сайта ============

const pickOutcome = (x) => x.baseline?.ok ? 'открывается и без обхода' : x.best ? x.best : x.state === 'stopped' ? 'остановлен' : 'ничего не помогло';

// Быстрая проверка: только то, что для этого сайта уже работало
const pickWorked = (e) => !e.baseline?.ok && (e.works ?? (e.results || []).some((x) => x.steps?.length && x.ok >= (e.repeats || 1)));
async function pickAgain(host, runs) {
  const last = runs.find((e) => e.host === host && pickWorked(e));
  if (!last || !await guarded(() => api('test_start', { host, proto: last.proto || 'https', sets: ['hist'], repeats: 3 }))) return;
  go(pickHref(host));
}

const pickLoad = (host) => api('tests_history', host ? { host } : {}).catch((e) => ({ items: [], error: e.message }));
const pickLost = (error) => (getLook().variant === 'z' ? zCheckVerdict('bad', 'История подборов', 'История не загрузилась', error, [btn('Ещё раз', () => route(true), 'primary', 'refresh')])
  : notice('bad', 'История не загрузилась', error, btn('Ещё раз', () => route(true), 'small', 'refresh')));

// bare — без заголовка: страница встроена в карточку сайта
async function viewPickHist(main, r, bare = false) {
  const host = r.q.get('host');
  if (host) return viewPickHistSite(main, host, bare);
  const { items: all, error } = await pickLoad();
  if (error) { main.append(...[bare ? null : h('div', { class: 'vh' }, h('h1', { text: 'История подборов' })), pickLost(error)].filter(Boolean)); return; }
  if (getLook().variant === 'z') return zPickHist(main, all, bare);
  const sites = new Map();
  for (const x of all) {
    if (!sites.has(x.host)) sites.set(x.host, { host: x.host, last: x, runs: 0, works: 0, applied: null });
    const g = sites.get(x.host);
    g.runs++;
    g.works += x.works || 0;
    if (x.applied && (!g.applied || (x.applied.ts || 0) > (g.applied.ts || 0))) g.applied = x.applied;
  }
  const body = h('tbody');
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Найти сайт', 'aria-label': 'Найти сайт', style: 'max-width:260px', oninput: () => draw() });
  function draw() {
    const q = search.value.trim().toLowerCase();
    const rows = [...sites.values()].filter((g) => !q || g.host.includes(q));
    body.replaceChildren(...rows.map((g) => h('tr', {},
      h('td', {}, levelIcon(g.last.baseline?.ok ? 'info' : g.last.best ? 'ok' : 'error')),
      h('td', {}, h('a', { class: 'mono', href: pickHistHref(g.host), text: g.host })),
      h('td', { class: 'date' }, fmtDate(g.last.ts), g.last.auto ? [' ', chip('авто')] : null, g.last.tls12 ? [' ', chip('TLS 1.2')] : null),
      h('td', { class: 'sm' }, pickOutcome(g.last), g.applied ? h('div', { class: 'sm muted', text: `применена ${fmtDate(g.applied.ts)}: ${g.applied.name}` }) : null),
      h('td', { class: 'num', text: g.runs }),
      h('td', {}, h('div', { class: 'row acts-row' },
        g.works ? btn('Проверить', () => pickAgain(g.host, all), 'small', 'refresh', { title: 'Быстрый подбор только по тому, что для этого сайта уже работало' }) : null,
        btn('', async () => { if (await ask(`Удалить историю подборов для ${g.host}?`, 'Удалить', 'danger', 'trash') && await guarded(() => api('picks_delete', { host: g.host }), 'Удалено')) route(true); }, 'small ghost', 'trash', { 'aria-label': 'Удалить историю сайта', title: 'Удалить историю сайта' }))))));
    if (!rows.length) body.append(h('tr', {}, h('td', { colspan: 6, class: 'muted', text: 'Ничего не найдено.' })));
  }
  draw();
  main.append(
    bare ? null : h('div', { class: 'vh' }, h('h1', { text: 'История подборов' })),
    !sites.size ? panel(null, null, h('p', { class: 'muted', text: 'Подбор стратегии ещё не запускался. После каждого подбора здесь останется, что и когда сработало, — при следующей поломке это проверяется первым.' }),
      h('div', { class: 'row' }, h('a', { class: 'btn primary', href: PAGES.pick[0] }, icon('tests'), h('btn-l', {}, 'Подобрать стратегию'))))
    : panel(null, null,
      h('div', { class: 'row' }, search, h('span', { class: 'grow' }), h('span', { class: 'sm muted num', text: `${plural(sites.size, 'сайт', 'сайта', 'сайтов')} · ${plural(all.length, 'подбор', 'подбора', 'подборов')}` }),
        btn('Очистить всё', async () => { if (await ask('Удалить всю историю подборов? На профили и конфиг это не влияет.', 'Удалить всё', 'danger', 'trash') && await guarded(() => api('picks_delete', {}), 'История очищена')) route(true); }, 'small danger', 'trash')),
      h('div', { class: 'scroll' }, h('table', { class: 'tbl' },
        h('thead', {}, h('tr', {}, h('th'), h('th', { text: 'Сайт' }), h('th', { class: 'fit', text: 'Последний подбор' }), h('th', { class: 'wide', text: 'Итог' }), h('th', { class: 'num', text: 'Запусков' }), h('th'))), body)),
      h('p', { class: 'sm faint', text: 'В истории до 100 подборов, не больше 10 на сайт. Неудачные попытки и повторы без новых стратегий видны до перезагрузки. Работавшие стратегии подбор пробует первыми — галочка «что работало раньше».' })));
}

function historyStrategies(runs) {
  const strat = new Map();
  for (const e of runs) {
    const proto = e.proto || 'https';
    for (const x of e.results || []) {
      if (!x.steps?.length) continue;
      const key = JSON.stringify([proto, x.steps]);
      if (!strat.has(key)) strat.set(key, { proto, name: x.name, steps: x.steps, seen: 0, full: 0, last: null, ms: null, refined: x.refined, cells: [] });
      const g = strat.get(key);
      g.seen++;
      const full = x.ok >= (e.repeats || 1);
      g.cells.unshift(full);
      if (full) { g.full++; if (!g.last) { g.last = e.ts; g.ms = x.ms; g.rep = x.ok; } }
    }
  }
  return [...strat.values()].sort((a, b) => (a.ms || Infinity) - (b.ms || Infinity) || (b.last || 0) - (a.last || 0) || b.full - a.full);
}

const protoTag = (proto) => h('span', { class: 'proto-tag', 'data-proto': proto || 'https' }, h('span', { text: (proto || 'https').toUpperCase() }));

function historyActions(g, host) {
  const site = { host, proto: g.proto };
  return [
    g.full ? btn('Создать профиль', () => addSiteProfile(g.steps, site), 'small', 'plus') : null,
    g.full ? shareBtn({ steps: g.steps, ok: g.rep, name: g.name }, site) : null,
    btn('Копировать', () => copyText(g.steps.join('\n')), 'small', 'copy'),
  ];
}

async function viewPickHistSite(main, host, bare) {
  host = host.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').split('/')[0].replace(/:\d+$/, '').replace(/^\*\./, '').replace(/\.+$/, '');
  const { items, error } = host ? await pickLoad(host) : { items: [] };
  if (error) {
    main.append(...[bare ? null : h('div', { class: 'vh' }, h('a', { class: 'btn ghost small', href: PAGES.phist[0] }, icon('back'), h('btn-l', {}, 'Вся история')), h('h1', { class: 'site-name', text: host })), pickLost(error)].filter(Boolean));
    return;
  }
  const runs = items.filter((e) => e.host === host);
  if (getLook().variant === 'z') return zPickHistSite(main, host, runs, bare);
  // сводка по стратегиям: в скольких запусках пробовалась и в скольких открыла сайт каждый раз
  const list = historyStrategies(runs);
  const applied = runs.reduce((m, e) => e.applied && (!m || (e.applied.ts || 0) > (m.ts || 0)) ? e.applied : m, null);
  main.append(
    bare ? null : h('div', { class: 'vh' }, h('a', { class: 'btn ghost small', href: PAGES.phist[0] }, icon('back'), h('btn-l', {}, 'Вся история')), h('h1', { class: 'site-name', text: host })),
    !runs.length ? panel(null, null, h('p', { class: 'muted', text: `Для ${host} подбор ещё не запускался.` }), h('div', { class: 'row' }, h('a', { class: 'btn primary', href: pickHref(host) }, icon('tests'), h('btn-l', {}, 'Подобрать стратегию')))) : [
      panel(null, null, h('div', { class: 'row' },
        runs.some(pickWorked) ? btn('Проверить', () => pickAgain(host, runs), 'primary', 'refresh') : null,
        h('a', { class: 'btn', href: pickHref(host) }, icon('tests'), h('btn-l', {}, 'Полный подбор')), h('a', { class: 'btn', href: diagHref(host) }, 'Диагноз'), h('span', { class: 'grow' }),
        btn('Удалить историю', async () => { if (await ask(`Удалить историю подборов для ${host}?`, 'Удалить', 'danger', 'trash') && await guarded(() => api('picks_delete', { host }), 'Удалено')) { if (bare) route(true); else go(PAGES.phist[0]); } }, 'small danger', 'trash')),
        h('p', { class: 'sm muted', text: '«Проверить» пробует только то, что для этого сайта уже работало, — это секунды, а не минуты. Чтобы применить стратегию только для этого сайта, нажмите «Создать профиль».' }),
        applied ? h('p', { class: 'sm' }, 'Применена ', h('b', { text: fmtDate(applied.ts) }), ': ', h('span', { class: 'mono', text: applied.name }), applied.target ? ` — ${applied.target}` : '') : null),
      panel('Что работало', h('span', { class: 'row', style: 'gap:8px' }, newTag('phist:share'), h('span', { class: 'sm muted num', text: plural(list.length, 'стратегия', 'стратегии', 'стратегий') })),
        list.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl ph-st-tbl' },
          h('thead', {}, h('tr', {}, h('th'), h('th', { text: 'Стратегия' }), h('th', { text: 'Работала' }), h('th', { class: 'nowrap', text: 'Последний раз' }), h('th', { class: 'num', text: 'Время' }), h('th'))),
          h('tbody', {}, list.map((g) => h('tr', {},
            h('td', {}, levelIcon(g.full === g.seen ? 'ok' : g.full ? 'warning' : 'error')),
            h('td', { style: 'min-width:180px' }, h('div', {}, protoTag(g.proto), g.name, g.refined ? ' ' : null, g.refined ? chip('уточнение') : null), h('code', { class: 'sm muted', style: 'word-break:break-all', text: g.steps.map((t) => t.replace('--lua-desync=', '')).join('  ') })),
            h('td', { class: 'sm nowrap', text: g.full ? `в ${g.full} из ${plural(g.seen, 'запуска', 'запусков', 'запусков')}` : 'открывала не каждый раз' }),
            h('td', { class: 'date', text: g.last ? fmtDate(g.last) : '—' }),
            h('td', { class: 'num nowrap', text: g.ms ? g.ms + ' мс' : '—' }),
            h('td', {}, h('div', { class: 'row acts-row' }, historyActions(g, host)))))))) : h('p', { class: 'muted', text: 'Ни одна стратегия этот сайт пока не открыла.' })),
      panel('Запуски', h('span', { class: 'sm muted num', text: String(runs.length) }),
        h('div', { class: 'stack items' }, runs.map((e) => h('details', { class: 'prun' },
          h('summary', {}, levelIcon(e.baseline?.ok ? 'info' : e.best ? 'ok' : 'error'), h('span', { class: 'date', text: fmtDate(e.ts) }), protoTag(e.proto), e.auto ? chip('авто') : null, e.tls12 ? chip('TLS 1.2') : null,
            h('span', { class: 'grow ellipsis', text: pickOutcome(e) }),
            h('span', { class: 'sm muted num nowrap', text: `${e.ok} из ${e.total}` + (e.dur ? ` · ${e.dur} с` : '') })),
          h('p', { class: 'sm muted', text: 'Без обхода: ' + (e.baseline?.ok ? 'открывается' : e.baseline?.reason || 'нет данных') + (e.applied ? ` · применена ${e.applied.name}` : '') }),
          e.results?.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl' }, h('tbody', {}, e.results.map((x) => h('tr', {},
            h('td', {}, levelIcon(x.ok && x.ok === x.tries ? 'ok' : x.ok ? 'warning' : 'error')),
            h('td', { text: x.name }), h('td', { class: 'sm muted', text: x.from }),
            h('td', { class: 'sm', text: x.ok ? `${x.ok} из ${x.tries}` : x.reason || 'не открылся' }),
            h('td', { class: 'num', text: x.ms ? x.ms + ' мс' : '—' })))))) : h('p', { class: 'sm faint', text: 'Запись сделана прежней версией — подробностей нет.' })))))]);
}

// ============ Z: История подборов ============

const phKind = (x) => x.baseline?.ok ? 'info' : x.best ? 'ok' : x.state === 'stopped' || !x.total ? 'skip' : 'bad';
const phOutcome = (x) => x.baseline?.ok ? 'открывается и без обхода' : x.best ? x.best : x.state === 'stopped' || !x.total ? 'остановлен' : 'ничего не помогло';
const PH_RUN = { ok: 'стратегия нашлась', bad: 'ничего не помогло', info: 'сайт открылся и без обхода', skip: 'подбор остановлен, стратегий не проверено' };
const PH_LAMP = {
  ok: 'В последнем подборе нашлась стратегия, которая открывает сайт',
  bad: 'В последнем подборе ни одна стратегия сайт не открыла',
  info: 'В последнем подборе сайт открылся и без обхода: блокировки не было',
  skip: 'Последний подбор остановлен до конца, итога нет',
};
const phRunTip = (x) => `${fmtDate(x.ts)}: ${PH_RUN[phKind(x)]}` + (x.best && !x.baseline?.ok ? ` — ${x.best}` : '') + (x.total ? `\n${x.ok} из ${x.total} стратегий открыли сайт` : '') + (x.auto ? '\nЗапущен автоподбором' : '');
const phStrip = (runs) => h('span', { class: 'ph-runs' }, runs.slice(-10).map((x) => h('i', { class: phKind(x), title: phRunTip(x) })));
const phChip = (text, tip) => h('span', { class: 'ph-chip', title: tip, text });
const phTags = (x) => [x.auto ? phChip('авто', 'Подбор запустил автоподбор сам, когда сайт перестал открываться') : null, x.tls12 ? phChip('TLS 1.2', 'Сайт проверялся по TLS 1.2: с TLS 1.3 он не отвечал') : null];
const phBest = (x) => x.best && !x.baseline?.ok;

function zPickHist(main, all, bare) {
  const map = new Map();
  for (const x of all) {
    if (!map.has(x.host)) map.set(x.host, { host: x.host, last: x, runs: [], works: 0, applied: null });
    const g = map.get(x.host);
    g.runs.unshift(x);
    g.works += x.works || 0;
    if (x.applied && (!g.applied || (x.applied.ts || 0) > (g.applied.ts || 0))) g.applied = x.applied;
  }
  const sites = [...map.values()];
  const head = bare ? null : h('div', { class: 'vh' }, h('h1', { text: 'История подборов' }));
  if (!sites.length) {
    main.append(head, zCheckVerdict('skip', 'История подборов', 'Подбор стратегии ещё не запускался',
      'После каждого подбора здесь останется, что и когда сработало, — при следующей поломке это проверяется первым.',
      [h('a', { class: 'btn primary', href: PAGES.pick[0] }, icon('tests'), h('btn-l', {}, 'Подобрать стратегию'))]));
    return;
  }
  const cnt = (k) => sites.filter((g) => phKind(g.last) === k).length;
  const ok = cnt('ok'), info = cnt('info'), bad = cnt('bad'), skip = cnt('skip');
  const lv = sites.reduce((a, b) => b.last.ts > a.last.ts ? b : a);
  const verdict = zCheckVerdict(bad + skip ? 'warn' : 'ok', 'История подборов', `Для ${ok} из ${sites.length} сайтов есть рабочая стратегия`,
    `Последний подбор — ${lv.host}, ${fmtDate(lv.last.ts)}: ${phOutcome(lv.last)}. Работавшие стратегии следующий подбор пробует первыми.`,
    [h('a', { class: 'btn primary', href: PAGES.pick[0] }, icon('tests'), h('btn-l', {}, 'Подобрать стратегию'))]);
  const now = Math.max(routerNow(), ...all.map((x) => x.ts)), WEEK = 7 * 86400;
  const nw = Math.floor((now - Math.min(...all.map((x) => x.ts))) / WEEK) + 1;
  const weeks = Array.from({ length: nw }, (_, i) => ({ i: nw - 1 - i, ok: 0, bad: 0, info: 0, skip: 0 }));
  for (const x of all) weeks[nw - 1 - Math.floor((now - x.ts) / WEEK)][phKind(x)]++;
  const dm = (t) => fmtDate(t).slice(0, 5);
  const spark = zSpark(weeks.map((x) => {
    const tried = x.ok + x.bad, n = tried + x.info + x.skip;
    const span = `${dm(now - (x.i + 1) * WEEK + 1)}–${dm(now - x.i * WEEK)}`;
    if (!tried) return { k: 'z', t: `${span}: ${n ? plural(n, 'подбор', 'подбора', 'подборов') + ' без итога' : 'подборов не было'}` };
    return { k: 'stack', v: x.ok / tried, t: `${span}: ${plural(n, 'подбор', 'подбора', 'подборов')}\nнашлась стратегия — ${x.ok}, ничего не помогло — ${x.bad}`
      + (x.info ? `\nоткрылся без обхода — ${x.info}` : '') + (x.skip ? `\nостановлен — ${x.skip}` : '') };
  }));
  const tiles = zCheckTiles([
    ['', 'Сайтов', String(sites.length), plural(all.length, 'подбор', 'подбора', 'подборов')],
    ['ok', 'Нашлась стратегия', String(ok), 'в последнем подборе'],
    [bad + skip ? 'bad' : 'skip', 'Ничего не помогло', String(bad + skip), skip ? `из них ${skip} остановлен` : 'в последнем подборе'],
    [info ? 'info' : 'skip', 'Открываются без обхода', String(info), 'блокировки не было'],
  ]);
  tiles.children[1].append(spark, zSparkCap(plural(nw, 'неделя', 'недели', 'недель') + ' назад'));
  const body = h('tbody');
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Найти сайт', 'aria-label': 'Найти сайт', oninput: () => draw() });
  const del = (g) => async () => { if (await ask(`Удалить историю подборов для ${g.host}?`, 'Удалить', 'danger', 'trash') && await guarded(() => api('picks_delete', { host: g.host }), 'Удалено')) route(true); };
  const row = (g) => {
    const k = phKind(g.last);
    return h('tr', {},
      h('td', {}, phLamp(k, PH_LAMP[k])),
      h('td', {}, h('a', { class: 'ph-site', href: pickHistHref(g.host), text: g.host })),
      h('td', {}, phStrip(g.runs)),
      h('td', { class: 'date' }, fmtDate(g.last.ts), ...phTags(g.last)),
      h('td', {}, h('div', { class: 'ph-out' }, h('b', { class: phBest(g.last) ? 'ph-best' : null, text: phOutcome(g.last) }),
        g.last.total ? h('span', { text: `${g.last.ok} из ${g.last.total} стратегий открыли сайт` }) : null,
        g.applied ? h('span', { text: `применена ${fmtDate(g.applied.ts)}: ${g.applied.name}` }) : null)),
      h('td', {}, h('div', { class: 'ph-acts' },
        g.works ? btn('Проверить', () => pickAgain(g.host, all), 'small', 'refresh', { title: 'Быстрый подбор только по тому, что для этого сайта уже работало' }) : null,
        btn('', del(g), 'small ghost', 'trash', { 'aria-label': 'Удалить историю сайта', title: 'Удалить историю сайта' }))));
  };
  const table = h('table', { class: 'tbl ph-tbl' },
    h('thead', {}, h('tr', {}, h('th'), h('th', { text: 'Сайт' }), h('th', { class: 'fit', text: 'Подборы' }), h('th', { class: 'fit', text: 'Последний' }), h('th', { class: 'wide', text: 'Итог' }), h('th'))), body);
  const wrap = h('div', { class: 'scroll' }, table);
  function draw() {
    const q = search.value.trim().toLowerCase();
    const rows = sites.filter((g) => !q || g.host.includes(q));
    body.replaceChildren(...rows.map(row));
    if (!rows.length) body.append(h('tr', {}, h('td', { colspan: 6, class: 'muted', text: 'Ничего не найдено.' })));
    zvSnapAll();
  }
  draw();
  main.append(head, verdict, tiles,
    zSnap(h('section', { class: 'zy-box ph-box z-fit' },
      h('div', { class: 'zy-h' }, h('h2', { text: `Сайты, ${sites.length}` })),
      h('div', { class: 'ph-tools' }, search, h('span', { class: 'grow' }),
        btn('Очистить всё', async () => { if (await ask('Удалить всю историю подборов? На профили и конфиг это не влияет.', 'Удалить всё', 'danger', 'trash') && await guarded(() => api('picks_delete', {}), 'История очищена')) route(true); }, 'small danger', 'trash')),
      wrap, phFoot()), '.ph-runs'));
}

const phFoot = () => h('div', { class: 'zy-foot' },
  h('div', { class: 'ph-legend' }, h('span', { text: 'Подборы, старые слева:' }),
    ['ok', 'bad', 'info', 'skip'].map((k) => h('span', {}, h('span', { class: 'ph-runs' }, h('i', { class: k })), PH_RUN[k]))),
  h('p', { class: 'sm', text: 'В истории до 100 подборов, не больше 10 на сайт. Неудачные попытки и повторы без новых стратегий видны до перезагрузки. Работавшие стратегии подбор пробует первыми — галочка «что работало раньше».' }));

function zPickHistSite(main, host, runs, bare) {
  const head = bare ? null : h('div', { class: 'vh' }, h('a', { class: 'btn ghost small', href: PAGES.phist[0] }, icon('back'), h('btn-l', {}, 'Вся история')), h('h1', { class: 'site-name', text: host }));
  if (!runs.length) {
    main.append(head, zCheckVerdict('skip', host, 'Подбор для этого сайта ещё не запускался', null,
      [h('a', { class: 'btn primary', href: pickHref(host) }, icon('tests'), h('btn-l', {}, 'Подобрать стратегию'))]));
    return;
  }
  const strategies = historyStrategies(runs);
  const list = strategies.filter((g) => g.full);
  const never = strategies.length - list.length;
  const applied = runs.reduce((m, e) => e.applied && (!m || (e.applied.ts || 0) > (m.ts || 0)) ? e.applied : m, null);
  const last = runs[0], k = phKind(last);
  const fastest = list.find((g) => g.ms);
  const title = { ok: `Последний подбор нашёл: ${last.best}`, bad: 'Последний подбор ничего не нашёл', info: 'Последний подбор: сайт открывается и без обхода', skip: 'Последний подбор остановлен' }[k];
  const delBtn = btn('Удалить историю', async () => { if (await ask(`Удалить историю подборов для ${host}?`, 'Удалить', 'danger', 'trash') && await guarded(() => api('picks_delete', { host }), 'Удалено')) { if (bare) route(true); else go(PAGES.phist[0]); } }, 'danger', 'trash');
  const verdict = zCheckVerdict(k === 'skip' ? 'warn' : k, fmtDate(last.ts) + (last.auto ? ', автоподбор' : ''), title,
    '«Проверить» пробует только то, что для этого сайта уже работало, — это секунды, а не минуты. Чтобы применить стратегию только для этого сайта, нажмите «Создать профиль».',
    [runs.some(pickWorked) ? btn('Проверить', () => pickAgain(host, runs), 'primary', 'refresh') : null, h('a', { class: 'btn', href: pickHref(host) }, icon('tests'), h('btn-l', {}, 'Полный подбор')),
      h('a', { class: 'btn', href: diagHref(host) }, 'Диагноз'), delBtn].filter(Boolean));
  const tiles = zCheckTiles([
    ['', 'Запусков', String(runs.length), '-'],
    [list.length ? 'ok' : 'bad', 'Стратегий открывали', String(list.length), never ? `ещё ${never} не открыли ни разу` : 'все, что пробовались'],
    ['', 'Быстрее всех', fastest ? fastest.ms + ' мс' : '—', fastest ? fastest.name : 'нет работавших', true],
    [applied ? 'ok' : 'skip', 'Применена', applied ? fmtDate(applied.ts) : '—', applied ? applied.name + (applied.target ? ` — ${applied.target}` : '') : 'из подбора ничего не применяли'],
  ]);
  const runsTile = tiles.firstElementChild.lastElementChild;
  runsTile.replaceChildren(phStrip([...runs].reverse()));
  zSnap(tiles, '.ph-runs');
  const stLamp = (g) => g.full === g.seen ? phLamp('ok', 'Открывала сайт в каждом запуске, где пробовалась') : phLamp('warn', 'Открывала не в каждом запуске: сайт или провайдер менялись');
  const cellTip = (g) => `Открыла сайт в ${g.full} из ${plural(g.seen, 'запуска', 'запусков', 'запусков')}, где пробовалась.\nКлетка — запуск, старые слева: зелёная — открыла при каждом повторе, пустая — нет`;
  const worked = list.length ? zSnap(h('div', { class: 'scroll' }, h('table', { class: 'tbl ph-tbl ph-st-tbl' },
    h('thead', {}, h('tr', {}, h('th'), h('th', { text: 'Стратегия' }), h('th', { text: 'Открывала' }), h('th', { class: 'nowrap', text: 'Последний раз' }), h('th', { class: 'num', text: 'Время' }), h('th'))),
    h('tbody', {}, list.map((g) => h('tr', {},
      h('td', {}, stLamp(g)),
      h('td', {}, h('div', { class: 'ph-st-name' }, h('span', {}, protoTag(g.proto), g.name, g.refined ? phChip('уточнение', 'Подбор нашёл её, подстраивая параметры уже работавшей стратегии') : null),
        h('code', { text: g.steps.map((t) => t.replace('--lua-desync=', '')).join('  ') }))),
      h('td', { class: 'nowrap' }, h('span', { class: 'ph-cells', title: cellTip(g) }, g.cells.slice(-10).map((c) => h('i', { class: c ? 'ok' : null }))), ' ', h('span', { class: 'sm muted', text: `${g.full} из ${g.seen}` })),
      h('td', { class: 'date', text: fmtDate(g.last) }),
      h('td', { class: 'num nowrap', text: g.ms ? g.ms + ' мс' : '—' }),
      h('td', {}, h('div', { class: 'ph-acts' }, historyActions(g, host)))))))), '.ph-cells')
    : h('p', { class: 'muted ph-empty', text: 'Ни одна стратегия этот сайт пока не открыла.' });
  const runLamp = (x) => phLamp(x.ok && x.ok === x.tries ? 'ok' : x.ok ? 'warn' : 'bad', x.ok && x.ok === x.tries ? 'Открыла сайт при каждом повторе' : x.ok ? 'Открыла не при каждом повторе' : 'Не открыла сайт');
  main.append(head, verdict, tiles,
    h('section', { class: 'zy-box ph-box z-fit' }, h('div', { class: 'zy-h' }, h('h2', { text: `Что работало, ${list.length}` }), newTag('phist:share')), worked),
    h('section', { class: 'zy-box ph-box' }, h('div', { class: 'zy-h' }, h('h2', { text: `Запуски, ${runs.length}` })),
      h('div', { class: 'ph-runlist' }, runs.map((e) => h('details', { class: 'ph-run' },
        h('summary', {}, phLamp(phKind(e), PH_RUN[phKind(e)][0].toUpperCase() + PH_RUN[phKind(e)].slice(1)), h('span', { class: 'date', text: fmtDate(e.ts) }), protoTag(e.proto),
          h('span', { class: phBest(e) ? 'ph-best' : 'sm' }, phOutcome(e), ...phTags(e)),
          h('span', { class: 'n', text: (e.total ? `${e.ok || 0} из ${e.total}` : '—') + (e.dur ? `, ${e.dur} с` : '') })),
        h('div', { class: 'ph-in' },
          h('p', { class: 'sm muted', text: 'Без обхода: ' + (e.baseline?.ok ? 'открывается' : e.baseline?.reason || 'нет данных') + (e.applied ? `, применена ${e.applied.name}` : '') }),
          e.results?.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl ph-res' }, h('tbody', {}, e.results.map((x) => h('tr', {},
            h('td', {}, runLamp(x)), h('td', { text: x.name }), h('td', { class: 'sm muted', text: x.from }),
            h('td', { class: 'sm', text: x.ok ? `${x.ok} из ${x.tries}` : x.reason || 'не открылся' }),
            h('td', { class: 'num', text: x.ms ? x.ms + ' мс' : '—' })))))) : h('p', { class: 'sm faint', text: 'Запись сделана прежней версией — подробностей нет.' })))))));
}
