'use strict';
// Interface: page: automatic pick when a site breaks.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ============ Автоподбор при поломке ============

const AUTO_LOG_NOTE = 'Последние 60 событий хранятся до перезагрузки. Предложения и очередь сохраняются.';
const AUTO_KIND = { start: 'info', found: 'ok', applied: 'ok', none: 'error', rolled: 'warning', fail: 'warning', skip: 'info' };

async function viewAuto(main) {
  const a = await api('auto_get');
  const cfg = a.settings;
  const z = getLook().variant === 'z';
  // Z: switches instead of checkboxes, with the same .checked the save below reads
  const zSw = (on, label) => {
    const b = h('button', { class: 'sw', type: 'button', role: 'switch', 'aria-checked': String(on), 'aria-label': label });
    Object.defineProperty(b, 'checked', { get: () => b.getAttribute('aria-checked') === 'true', set: (v) => b.setAttribute('aria-checked', String(!!v)) });
    b.addEventListener('click', () => { b.checked = !b.checked; b.dispatchEvent(new Event('change')); });
    return b;
  };
  const enabled = z ? zSw(cfg.enabled, 'Автоподбор') : h('input', { type: 'checkbox', id: 'au-on', checked: cfg.enabled });
  const apply = z ? zSw(cfg.apply, 'Применять самому') : h('input', { type: 'checkbox', id: 'au-apply', checked: cfg.apply });
  const fails = h('select', { class: 'select', 'aria-label': 'Сколько неудач подряд' }, [2, 3, 4].map((n) => h('option', { value: n, text: `${n} проверки подряд`, selected: n === cfg.fails })));
  // the pause: presets or «свой…» — whole hours from 1 to 168 (a week; the router clamps it the same way)
  const PAUSES = [6, 12, 24];
  const isPreset = PAUSES.includes(cfg.pause);
  const pause = h('select', { class: 'select', 'aria-label': 'Пауза между попытками' }, PAUSES.map((n) => h('option', { value: n, text: `${n} часов`, selected: n === cfg.pause })),
    h('option', { value: 'own', text: 'свой…', selected: !isPreset }));
  const ownPause = h('input', { class: 'input num mon-ivl', type: 'number', min: 1, max: 168, step: 1, value: isPreset ? 48 : cfg.pause, 'aria-label': 'Своя пауза, часов' });
  const ownBox = h('span', { class: 'row', hidden: isPreset }, ownPause, h('span', { class: 'sm muted', text: 'ч' }), newTag('auto:pause'));
  const pauseH = () => pause.value === 'own' ? Math.min(168, Math.max(1, Math.round(Number(ownPause.value) || 0))) : Number(pause.value);
  let saveN = 0, pauseN = 0;
  const save = async () => {
    if (apply.checked && !cfg.apply && !await ask('Разрешить роутеру самому менять конфиг?\n\nКогда сайт из мониторинга сломается и стратегия найдётся, роутер применит её без вашего участия, в любое время суток.\n\nЕсли подошла стратегия профиля, который уже есть, роутер допишет сайт в список этого профиля. Если такого профиля нет или это не помогло — создаст отдельный профиль только для этого сайта (если он уже есть, заменит в нём стратегию) и перезапустит nfqws2.\n\nСайт так и не открылся — правка отменится. После нового профиля роутер проверит и другие сайты мониторинга: если какой-то сломался, конфиг вернётся как был.', 'Разрешить')) { apply.checked = false; return; }
    const my = ++saveN, myPause = pauseN;
    if (await guarded(() => api('auto_set', { enabled: enabled.checked, apply: apply.checked, fails: Number(fails.value), pause: pauseH() }), 'Сохранено')) { await loadState().catch(() => {}); route(true); return; }
    if (my !== saveN) return;
    enabled.checked = cfg.enabled;
    apply.checked = cfg.apply;
    fails.value = cfg.fails;
    if (myPause !== pauseN) return;
    pause.value = isPreset ? cfg.pause : 'own';
    ownPause.value = isPreset ? 48 : cfg.pause;
    ownBox.hidden = isPreset;
  };
  [enabled, apply, fails, ownPause].forEach((el) => el.addEventListener('change', save));
  ownPause.addEventListener('input', () => { pauseN++; });
  pause.addEventListener('change', () => { pauseN++; ownBox.hidden = pause.value !== 'own'; if (pause.value === 'own') ownPause.focus(); else save(); });
  if (z) return zViewAuto(main, a, { enabled, apply, fails, pause, ownBox, save });
  main.append(
    h('div', { class: 'vh' }, h('h1', { text: 'Автоподбор' })),
    policyOnly() ? notice('warn', 'Автоподбор не запускается', 'nfqws2 обрабатывает только устройства политики доступа, а мониторинг ходит с самого роутера — мимо nfqws2. Он не видит, работает ли обход, и поломку от нормы не отличит.', h('a', { class: 'btn small', href: PAGES.mon[0] }, 'Мониторинг')) : null,
    !a.monitor.enabled || !a.monitor.sites ? notice('warn', 'Мониторинг выключен или пуст', 'Автоподбор узнаёт о поломке от мониторинга: включите его и добавьте сайты, за которыми нужно следить.', h('a', { class: 'btn small', href: PAGES.mon[0] }, 'Мониторинг')) : null,
    a.running ? notice('info', `Сейчас идёт автоподбор для ${a.running}`, 'Ход виден на странице подбора.', h('a', { class: 'btn small', href: pickHref(a.running) }, 'Открыть')) : null,
    a.offers.length ? panel('Найдено — ждёт вашего решения', null, a.offers.map((o) => h('div', { class: 'stack items' },
      h('div', { class: 'item-main' }, h('span', { class: 'row', style: 'gap:8px' }, levelIcon('ok'), h('b', { class: 'mono', text: o.host })),
        h('span', { class: 'sm muted', text: `${fmtDate(o.ts)} · ${o.name} · ${o.from}` }),
        h('code', { class: 'sm muted', style: 'word-break:break-all', text: o.steps.map((t) => t.replace('--lua-desync=', '')).join('  ') }),
        o.list ? h('span', { class: 'sm', text: `Эта стратегия уже стоит в профиле #${o.list.profile} — достаточно добавить сайт в ${o.list.name}: без нового профиля и без перезапуска.` }) : null),
      h('div', { class: 'row' }, btn(o.list ? `Добавить в ${o.list.name}` : 'Применить', () => autoApply(o), 'small primary', o.list ? 'plus' : 'ok'),
        h('a', { class: 'btn small', href: pickHistHref(o.host) }, 'История'),
        btn('Отклонить', async () => { if (await guarded(() => api('auto_dismiss', { host: o.host }))) { await loadState().catch(() => {}); route(true); } }, 'small ghost'))))) : null,
    panel(null, null,
      h('div', { class: 'frow' }, h('span', { class: 'lbl', text: 'Автоподбор' }), h('div', { class: 'stack lines' },
        h('label', { class: 'chk' }, enabled, 'подбирать стратегию, когда сайт из мониторинга перестаёт открываться'),
        h('span', { class: 'sm muted', text: `Следит за сайтами мониторинга (сейчас ${a.monitor.sites}). Упавший сайт перепроверяется через 10 минут; если он не открывается и снова — запускается подбор. Первым пробуется то, что для этого сайта уже работало.` }))),
      h('div', { class: 'frow' }, h('span', { class: 'lbl', text: 'Что делать с найденным' }), h('div', { class: 'stack lines' },
        h('label', { class: 'chk' }, apply, 'применять самому — записью в список профиля, если его стратегия подошла, иначе отдельным профилем только для этого сайта'),
        h('span', { class: 'sm muted', text: 'Без галочки найденное только предлагается: здесь, в «Проблемах» и в Telegram. С галочкой роутер сам создаёт профиль для сайта, перезапускает nfqws2 и проверяет: если сайт не открылся или сломался другой сайт мониторинга — возвращает конфиг как был.' }))),
      h('div', { class: 'frow' }, h('span', { class: 'lbl', text: 'Считать поломкой' }), h('div', { class: 'row' }, fails, h('span', { class: 'sm muted', text: 'неудачных, после того как сайт открывался' }))),
      h('div', { class: 'frow' }, h('span', { class: 'lbl', text: 'Повторять не чаще' }), h('div', { class: 'row' }, h('span', { class: 'sm muted', text: 'раз в' }), pause, ownBox, h('span', { class: 'sm muted', text: 'для одного сайта' }))),
      h('p', { class: 'sm faint', text: 'Автоподбор не запускается, если не открывается больше половины сайтов мониторинга (похоже на обрыв связи), если nfqws2 остановлен или сайт идёт через podkop. За один проход — один сайт.' + (a.tg ? '' : ' Чтобы узнавать о находках сразу, настройте Telegram в «Уведомлениях».') })),
    panel('Журнал', a.log.length ? btn('Очистить', async () => { if (await guarded(() => api('auto_clear'))) route(true); }, 'small ghost', 'trash') : null,
      a.queue.length ? h('p', { class: 'sm', text: 'В очереди: ' + a.queue.join(', ') }) : null,
      a.log.length ? h('div', { class: 'stack', style: 'gap:0' }, a.log.map((e) => h('div', { class: 'act' }, levelIcon(AUTO_KIND[e.kind] || 'info'),
        h('div', { class: 'item-main' }, h('span', {}, h('a', { class: 'mono', href: pickHistHref(e.host), text: e.host }), h('span', { class: 'sm faint', text: ' · ' + fmtDate(e.ts) })),
          h('span', { class: 'sm muted', text: e.text })))))
        : h('p', { class: 'muted', text: cfg.enabled ? 'В журнале пока нет записей.' : 'Автоподбор выключен.' }),
      h('p', { class: 'sm faint', text: AUTO_LOG_NOTE })));
}

// Z: a verdict of what the auto-pick does now, tiles with cells, the offers, the journal, the settings card
const AU_KIND = { start: ['info', 'запущен подбор'], found: ['ok', 'найдена стратегия'], applied: ['ok', 'применена'], none: ['bad', 'стратегия не нашлась'],
  rolled: ['warn', 'применена и откачена'], fail: ['warn', 'не применилась'], skip: ['skip', 'пропущен'] };
const AU_HEAD = { start: 'Перестал открываться — запущен подбор', found: 'Найдена рабочая стратегия', applied: 'Применено', none: 'Стратегия не нашлась',
  rolled: 'Применено и откачено', fail: 'Не применено', skip: 'Пропущен' };
const AU_CUT = { start: 'Перестал открываться — запущен подбор стратегии.', found: 'Найдена рабочая стратегия: ', rolled: 'Применено и откачено: ', skip: 'Пропущен: ' };

// the auto-picks of the journal (newest first): a start and the end that followed it, or a skip on its own
function auRuns(log, running) {
  const runs = [];
  for (const e of [...log].reverse()) {
    if (e.kind === 'start') runs.push({ host: e.host, ts: e.ts, end: null });
    else if (e.kind === 'skip') runs.push({ host: e.host, ts: e.ts, end: e });
    else {
      const r = runs.findLast((x) => x.host === e.host && x.end?.kind !== 'skip');
      if (r && (!r.end || ['applied', 'rolled', 'fail'].includes(e.kind))) r.end = e;
    }
  }
  if (running) { const r = runs.findLast((x) => x.host === running && x.end?.kind !== 'skip'); if (r) r.end = null; }
  return runs;
}

function zViewAuto(main, a, c) {
  const cfg = a.settings, now = routerNow();
  const sites = a.watch || [];
  const offerOf = (host) => a.offers.find((o) => o.host === host);
  const paused = (s) => s.last && now - s.last < cfg.pause * 3600 ? `; автоподбор для него снова не раньше ${fmtDate(s.last + cfg.pause * 3600)}` : '';
  const siteCell = (s) => {
    const n = plural(s.down, 'проверку', 'проверки', 'проверок');
    if (a.running === s.host) return ['now', `${s.host}: не открывается, идёт подбор`];
    if (offerOf(s.host)) return ['bad', `${s.host}: ${s.down ? `не открывается ${n} подряд, ` : ''}стратегия найдена — ждёт решения`];
    if (a.queue.includes(s.host)) return ['warn', `${s.host}: не открывается, в очереди на подбор`];
    if (s.down && !s.was) return ['bad', `${s.host}: не открывается с начала наблюдения — автоподбор ждёт, пока сайт хоть раз откроется`];
    if (s.down >= cfg.fails) return ['bad', `${s.host}: не открывается ${n} подряд${paused(s)}`];
    if (s.down) return ['warn', `${s.host}: не открылся ${s.down} из ${cfg.fails} проверок подряд — перепроверка через 10 минут`];
    if (!s.checked) return ['wait', `${s.host}: мониторинг ещё не проверял`];
    return ['ok', `${s.host}: открывается${paused(s)}`];
  };
  const cell = ([k, t]) => h('i', { class: k, title: t });
  const runs = auRuns(a.log, a.running);
  const picks = runs.filter((r) => r.end?.kind !== 'skip');
  const found = runs.filter((r) => r.end && ['found', 'applied', 'rolled', 'fail'].includes(r.end.kind));
  const applied = found.filter((r) => r.end.kind === 'applied').length;
  const down = sites.filter((s) => s.down);
  const worst = sites.filter((s) => s.down && s.was).sort((x, y) => y.down - x.down)[0];
  const got = worst ? Math.min(worst.down, cfg.fails) : 0;
  const nSites = plural(sites.length, 'сайтом', 'сайтами', 'сайтами');
  const blocked = policyOnly() ? ['Автоподбор не запускается', 'nfqws2 обрабатывает только устройства политики доступа, а мониторинг ходит с самого роутера — мимо nfqws2. Он не видит, работает ли обход, и поломку от нормы не отличит.']
    : !a.monitor.enabled || !a.monitor.sites ? ['Мониторинг выключен или пуст', 'Автоподбор узнаёт о поломке от мониторинга: включите его и добавьте сайты, за которыми нужно следить.'] : null;
  const turnOn = btn('Включить', () => { c.enabled.checked = true; c.save(); }, 'primary', 'power');
  const o0 = a.offers[0];
  const vd = a.running ? zCheckVerdict('now', 'Идёт автоподбор', `${a.running} перестал открываться — подбираю стратегию`, 'Сначала пробуется то, что для этого сайта уже работало.', [h('a', { class: 'btn', href: pickHref(a.running) }, 'Открыть')])
    : o0 ? zCheckVerdict('ok', fmtDate(o0.ts), `Для ${o0.host} нашлась стратегия — ждёт решения`, o0.list ? `«${o0.name}» уже стоит в профиле #${o0.list.profile} — достаточно добавить сайт в ${o0.list.name}: без нового профиля и без перезапуска.` : `«${o0.name}» открыла сайт каждый раз. «Применить» — отдельный профиль только для этого сайта, с проверкой и откатом.`,
      [btn(o0.list ? `Добавить в ${o0.list.name}` : 'Применить', () => autoApply(o0), 'primary', o0.list ? 'plus' : 'ok'), btn('Отклонить', () => auDismiss(o0.host), 'ghost')])
    : blocked ? zCheckVerdict('warn', 'Автоподбор', blocked[0], blocked[1], [h('a', { class: 'btn', href: PAGES.mon[0] }, 'Мониторинг')])
    : !cfg.enabled ? zCheckVerdict('skip', 'Автоподбор', 'Автоподбор выключен', `Мониторинг следит за ${nSites}, но если какой-то перестанет открываться, стратегию никто не подберёт — останется запись в мониторинге${a.tg ? ' и сообщение в Telegram' : ''}.`, [turnOn])
    : down.length ? zCheckVerdict('warn', `Следит за ${nSites}`, down.length === 1 ? `${down[0].host} не открывается` : `Не открываются: ${down.length} из ${sites.length}`,
      `Поломкой считается ${plural(cfg.fails, 'неудача', 'неудачи', 'неудач')} подряд после того, как сайт открывался; упавший сайт перепроверяется через 10 минут.`, [])
    : zCheckVerdict('ok', `Следит за ${nSites}`, 'Все сайты мониторинга открываются', '', []);
  const tile = (lvl, label, value, sub, cells) => h('div', { class: 'dg-k ' + lvl }, h('small', { text: label }), h('b', { text: value }), h('span', { text: sub }), h('span', { class: 'cf-tc' }, cells));
  const wait = (t) => h('i', { class: 'wait', title: t });
  const tiles = h('div', { class: 'dg-kpi' },
    tile(!sites.length ? '' : down.length ? 'warn' : 'ok', 'Под наблюдением', plural(sites.length, 'сайт', 'сайта', 'сайтов'),
      !sites.length ? 'мониторинг пуст' : down.length ? plural(down.length, 'не открывается', 'не открываются', 'не открываются') : 'все открываются',
      sites.length ? sites.map((s) => cell(siteCell(s))) : [wait('Добавьте сайты на странице «Мониторинг»')]),
    tile(got >= cfg.fails ? 'bad' : got ? 'warn' : '', 'Поломка', plural(cfg.fails, 'проверка подряд', 'проверки подряд', 'проверок подряд'),
      worst ? `${worst.host}: ${got} из ${cfg.fails}` : 'сейчас ни один сайт не падал',
      Array.from({ length: cfg.fails }, (_, i) => i < got ? h('i', { class: 'bad', title: `Проверка ${i + 1}: ${worst.host} не открылся` }) : wait(`Проверка ${i + 1}: ${worst ? 'ещё не было' : 'неудач нет'}`))),
    tile(runs.length ? 'info' : '', 'Подборы в журнале', String(picks.length),
      runs.length ? (picks.length ? `последний ${fmtDate(picks.at(-1).ts)}` : 'подборов не было') + (runs.length > picks.length ? `, пропусков ${runs.length - picks.length}` : '') : cfg.enabled ? 'ещё не было' : 'журнал пуст',
      runs.length ? runs.map((r) => h('i', { class: !r.end ? (a.running === r.host ? 'now' : 'wait') : ['applied', 'found'].includes(r.end.kind) ? 'ok' : r.end.kind === 'none' ? 'bad' : r.end.kind === 'skip' ? 'skip' : 'warn',
        title: `${r.host}, ${fmtDate(r.ts)}: ${!r.end ? (a.running === r.host ? 'идёт подбор' : 'итога нет') : AU_KIND[r.end.kind][1]}` }))
        : [wait(cfg.enabled ? 'Подбор запустится, когда сайт мониторинга сломается' : 'Подборов не было: автоподбор выключен')]),
    tile(a.offers.length ? 'ok' : '', 'Найдено в журнале', String(found.length),
      [a.offers.length ? `${a.offers.length} ждёт решения` : applied ? `применено ${applied}` : '', cfg.apply ? 'применяет сам' : 'только предлагает'].filter(Boolean).join(', '),
      found.length ? found.map((r) => h('i', { class: r.end.kind === 'applied' ? 'ok' : r.end.kind === 'found' ? 'info' : 'warn', title: `${r.host}: ${r.end.kind === 'found' ? (offerOf(r.host) ? 'найдена, ждёт решения' : 'найдена') : AU_KIND[r.end.kind][1]}` }))
        : [wait(`Найденное появится здесь, в «Проблемах»${a.tg ? ' и в Telegram' : ''}`)]));
  const offers = a.offers.length ? h('section', { class: 'zy-box' }, h('div', { class: 'zy-h' }, h('h2', { text: 'Найдено — ждёт решения' })),
    a.offers.map((o) => h('div', { class: 'au-offer' }, phLamp('ok', 'Стратегия открыла сайт каждый раз'),
      h('div', { class: 'body' }, h('b', { text: o.host }), h('span', { text: `${fmtDate(o.ts)}, «${o.name}», ${o.from}` }),
        h('code', { text: o.steps.map((t) => t.replace('--lua-desync=', '')).join('  ') }),
        o.list ? h('span', { text: `Эта стратегия уже стоит в профиле #${o.list.profile} — достаточно добавить сайт в ${o.list.name}: без нового профиля и без перезапуска.` }) : null),
      h('div', { class: 'acts' }, btn(o.list ? `Добавить в ${o.list.name}` : 'Применить', () => autoApply(o), 'small primary', o.list ? 'plus' : 'ok'),
        h('a', { class: 'btn small', href: pickHistHref(o.host) }, 'История'), btn('Отклонить', () => auDismiss(o.host), 'small ghost')))),
    h('div', { class: 'zy-foot' }, h('p', { class: 'sm', text: '«Применить» создаст отдельный профиль только для этого сайта, перезапустит nfqws2 и проверит мониторинг; если сайт не откроется или сломается другой — конфиг вернётся как был.' }))) : null;
  const legend = h('div', { class: 'au-legend' }, [['info', 'запущен подбор'], ['ok', 'найдена или применена'], ['warn', 'откачена или не применилась'], ['bad', 'стратегия не нашлась'], ['skip', 'пропущен']]
    .map(([k, t]) => h('span', {}, h('i', { class: 'zlamp ' + k }), t)));
  const rest = (e) => AU_CUT[e.kind] && e.text.startsWith(AU_CUT[e.kind]) ? e.text.slice(AU_CUT[e.kind].length).trim() : e.text;
  const journal = h('section', { class: 'zy-box au-box z-fit' },
    h('div', { class: 'zy-h' }, h('h2', { text: a.log.length ? `Журнал, ${a.log.length}` : 'Журнал' }),
      a.log.length ? btn('Очистить', async () => { if (await guarded(() => api('auto_clear'))) route(true); }, 'small ghost', 'trash') : null),
    a.queue.length ? h('div', { class: 'au-q' }, h('span', { text: 'В очереди' }), a.queue.map((q) => h('span', { class: 'mono', text: q }))) : null,
    a.log.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl au-tbl' },
      h('thead', {}, h('tr', {}, h('th', {}), h('th', { text: 'Когда' }), h('th', { text: 'Сайт' }), h('th', { text: 'Что произошло' }))),
      h('tbody', {}, a.log.map((e) => { const [k, t] = AU_KIND[e.kind] || ['info', 'событие']; const r = rest(e);
        return h('tr', {}, h('td', { class: 'l' }, phLamp(k, 'Событие: ' + t)), h('td', { class: 'date', text: fmtDate(e.ts) }),
          h('td', { class: 'site' }, h('a', { href: pickHistHref(e.host), text: e.host })),
          h('td', { class: 'what' }, h('b', { text: AU_HEAD[e.kind] || e.text }), r && AU_HEAD[e.kind] ? h('span', { text: r }) : null)); }))))
      : h('div', { class: 'zf-form' }, h('p', { class: 'muted', text: cfg.enabled ? 'В журнале пока нет записей.' : 'Автоподбор выключен — записей нет. Здесь появится, когда и для какого сайта он запускался и чем кончилось.' })),
    h('div', { class: 'zy-foot' }, a.log.length ? legend : null, h('p', { class: 'sm', text: AUTO_LOG_NOTE })));
  const line = (top, label, ...body) => h('div', { class: 'cf-line' + (top ? ' cf-top' : '') }, h('span', { class: 'cf-lbl au', text: label }), h('div', { class: 'au-set grow' }, ...body));
  const settings = h('section', { class: 'zy-box' }, h('div', { class: 'zy-h' }, h('h2', { text: 'Как работает' })), h('div', { class: 'zf-form' },
    line(true, 'Автоподбор', h('span', { class: 'cf-sw' }, c.enabled, 'подбирать стратегию, когда сайт из мониторинга перестаёт открываться'),
      h('small', { text: `Следит за сайтами мониторинга (сейчас ${a.monitor.sites}). Упавший сайт перепроверяется через 10 минут; если не открывается и снова — запускается подбор. Первым пробуется то, что для этого сайта уже работало.` })),
    line(true, 'Найденное', h('span', { class: 'cf-sw' }, c.apply, 'применять самому'),
      h('small', { text: 'Выключено — найденное только предлагается: здесь, в «Проблемах» и в Telegram. Включено — роутер сам записывает сайт в список профиля, если его стратегия подошла, иначе создаёт отдельный профиль, перезапускает nfqws2 и проверяет; если сайт не открылся или сломался другой — возвращает конфиг как был.' })),
    line(false, 'Считать поломкой', h('div', { class: 'row' }, c.fails, h('span', { text: 'неудачных, после того как сайт открывался' }))),
    line(false, 'Повторять не чаще', h('div', { class: 'row' }, h('span', { text: 'раз в' }), c.pause, c.ownBox, h('span', { text: 'для одного сайта' }))),
    h('div', { class: 'zf-foot' }, h('span', { text: 'Автоподбор не запускается, если не открывается больше половины сайтов мониторинга (похоже на обрыв связи), если nfqws2 остановлен или сайт идёт через podkop. За один проход — один сайт.' + (a.tg ? '' : ' Чтобы узнавать о находках сразу, настройте Telegram в «Уведомлениях».') }))));
  main.append(h('div', { class: 'vh' }, h('h1', { text: 'Автоподбор' })), vd, zSnap(tiles, '.cf-tc'), offers, journal, settings);
}

async function auDismiss(host) {
  if (await guarded(() => api('auto_dismiss', { host }))) { await loadState().catch(() => {}); route(true); }
}
