'use strict';
// Interface: page: a list by ASN.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ============ Список по ASN ============

const ASN_PRESETS = [[24940, 'Hetzner'], [16276, 'OVH'], [14061, 'DigitalOcean'], [51167, 'Contabo'], [63949, 'Akamai (Linode)'], [13335, 'Cloudflare'], [16509, 'Amazon AWS'], [20473, 'Vultr']];

async function viewAsn(main) {
  const saved = (await api('asn_get').catch(() => ({ items: [] }))).items;
  if (getLook().variant === 'z') return zViewAsn(main, saved);
  const q = h('input', { class: 'input mono grow', placeholder: 'AS24940 или имя сайта', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Номер AS или сайт' });
  const out = h('div', { class: 'stack' });
  const look = async (v) => {
    if (v) q.value = v;
    if (!q.value.trim()) return;
    out.replaceChildren(spinner('Спрашиваю RIPEstat…'));
    const r = await guarded(() => api('asn_lookup', { q: q.value.trim() }));
    if (!r) { out.replaceChildren(); return; }
    const auto = h('input', { type: 'checkbox', id: 'asn-auto', checked: true });
    out.replaceChildren(panel(`AS${r.asn} · ${r.holder || 'владелец не указан'}`, h('span', { class: 'sm muted num', text: plural(r.count, 'префикс', 'префикса', 'префиксов') }),
      r.via ? h('p', { class: 'sm muted', text: r.via }) : null,
      r.count ? h('pre', { class: 'box sm', text: r.sample.join('\n') + (r.count > r.sample.length ? `\n… и ещё ${r.count - r.sample.length}` : '') }) : notice('warn', 'У этой сети нет анонсированных префиксов', 'Проверьте номер AS.'),
      r.count > 3000 ? notice('warn', 'Очень большая сеть', 'Такой список затронет множество посторонних сайтов и сервисов — подумайте, нужен ли он целиком.') : null,
      h('p', { class: 'sm faint', text: (r.v6 ? 'IPv4 и IPv6.' : 'Только IPv4: IPv6 в конфиге выключен.') + ' Вложенные префиксы убраны.' }),
      r.count ? h('div', { class: 'row' }, h('label', { class: 'chk' }, auto, 'обновлять раз в сутки'), h('span', { class: 'grow' }),
        btn(r.exists ? `Обновить ${r.name}` : `Создать список ${r.name}`, async () => {
          const c = await guarded(() => api('asn_create', { asn: r.asn, auto: auto.checked }), 'Готово');
          if (!c) return;
          await loadState().catch(() => {});
          go('#/sites/' + encodeURIComponent(c.name));
        }, 'primary', r.exists ? 'refresh' : 'plus')) : null));
  };
  main.append(
    h('div', { class: 'vh' }, h('h1', { text: 'IP-списки по ASN' })),
    panel(null, null,
      h('p', { class: 'sm muted', text: 'Собирает список IP-адресов целой сети (хостинга, облака) по номеру её автономной системы. Нужен, когда блокировка идёт по адресам хостинга, а не по имени сайта. Данные — RIPEstat.' }),
      h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); look(); } }, q, h('button', { class: 'btn primary', type: 'submit' }, 'Найти', icon('search'))),
      h('div', { class: 'recent' }, ASN_PRESETS.map(([n, t]) => h('button', { class: 'chip', type: 'button', text: t, title: 'AS' + n, onclick: () => look('AS' + n) }))),
      h('p', { class: 'sm faint', text: 'Можно ввести имя сайта — роутер найдёт, в чьей сети он живёт. Готовый список подключается к профилю на странице «Профили» (поле «Списки IP»).' })),
    out,
    saved.length ? panel('Собранные списки', null, saved.map((x) => h('div', { class: 'act' }, levelIcon(!x.last ? 'info' : x.error ? 'warning' : 'ok'),
      h('div', { class: 'item-main' }, h('span', {}, h('a', { class: 'mono', href: '#/sites/' + encodeURIComponent(x.list), text: x.list }), h('span', { class: 'sm faint', text: ` · AS${x.asn} ${x.holder}` })),
        h('span', { class: 'sm muted', text: `${plural(x.count, 'префикс', 'префикса', 'префиксов')} · ${x.auto ? 'обновляется раз в сутки' : 'не обновляется'} · ${x.last ? fmtDate(x.last) : 'после запуска ещё не проверялся'}` + (x.error ? ` · ${x.error}` : '') })),
      btn('Обновить', () => look('AS' + x.asn), 'small ghost', 'refresh'),
      btn(x.auto ? 'Не обновлять' : 'Обновлять', async () => { if (await guarded(() => api('asn_set', { asn: x.asn, auto: !x.auto }))) route(true); }, 'small ghost')))) : null);
}

const asLamp = (k, t) => h('span', { class: 'ph-lamp', title: t }, h('i', { class: 'zlamp ' + k }));
const asCells = (arr) => h('span', { class: 'ph-runs' }, arr.map(([k, t]) => h('i', { class: k, title: t })));
const asStep = ([cls, title, big, sub]) => h('div', { class: 'pk-step ' + cls }, h('small', {}, h('i', { class: 'zlamp ' + (cls === 'wait' ? 'none' : cls) }), title), h('b', { text: big }), sub ? h('span', { text: sub }) : null);
const AS_STEPS = ['1 · Адрес сайта', '2 · Сеть адреса', '3 · Префиксы сети'];

function zViewAsn(main, saved) {
  const used = (name) => ((S.state.lists || []).find((l) => l.name === name) || { used: [] }).used.filter((u) => u.role !== 'exclude').map((u) => u.profile);
  const items = saved.map((x) => ({ ...x, used: used(x.list) }));
  let run = null, res = null, err = null, timer = null, auto = true;
  const vdBox = h('div', { class: 'as-head' });
  const resBox = h('div', { class: 'as-cards' });
  const q = h('input', { class: 'input', placeholder: 'AS24940 или имя сайта', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Номер AS или сайт' });
  const go1 = btn('Найти', null, 'primary', 'search', { type: 'submit' });
  const cells = () => run.cells.map((c, i) => {
    if (c[0] !== 'now') return c;
    const sec = Math.round((Date.now() - run.t0) / 1000);
    return [c[0], c[1], c[2], `${i === 0 ? 'DNS роутера' : 'RIPEstat'}, идёт ${sec} с, обычно до 10`];
  });
  const verdict = () => {
    if (run) return zCheckVerdict('now', `Шаг ${run.no} из 3`, `Ищу сеть для ${run.q}`, 'Роутер спрашивает RIPEstat. Списки и конфиг не меняются, пока вы не нажмёте «Создать список».', null,
      h('div', { class: 'dg-prog' }, h('i', { style: `width:${Math.round((run.no - 1) / 3 * 100)}%` })));
    if (!items.length) return zCheckVerdict('info', 'списков по сетям нет', 'Списков по сетям пока нет', 'Найдите сеть хостинга или облака по номеру AS или по имени сайта: роутер соберёт её адреса в список. Он нужен, когда блокировка идёт по адресам хостинга, а не по имени сайта.');
    const bad = items.filter((x) => x.error), free = items.filter((x) => !x.used.length);
    const freeText = free.length ? `Не подключён к профилю: ${free.map((x) => x.list).join(', ')} — без профиля список не действует.` : 'Все списки подключены к профилям.';
    if (bad.length) return zCheckVerdict('warn', 'не всё обновилось', `${plural(bad.length, 'список не обновился', 'списка не обновились', 'списков не обновились')}: ${bad.map((x) => x.list).join(', ')}`,
      `${bad[0].error}. В списке остались адреса с прошлого раза, ${fmtDate(bad[0].last)}. Роутер попробует снова через сутки, или нажмите «Обновить».${free.length ? ' ' + freeText : ''}`);
    return zCheckVerdict('ok', 'списки собраны', `${plural(items.length, 'список собран', 'списка собраны', 'списков собрано')}, ${plural(items.filter((x) => x.auto).length, 'обновляется', 'обновляются', 'обновляются')} раз в сутки`, freeText);
  };
  const tiles = () => {
    if (!items.length) return null;
    const sum = items.reduce((a, x) => a + x.count, 0), bad = items.filter((x) => x.error), checked = items.filter((x) => x.last);
    return h('div', { class: 'dg-kpi' },
      h('div', { class: 'dg-k' }, h('small', { text: 'Списков по сетям' }), h('b', { text: String(items.length) }), h('span', { text: `${plural(sum, 'префикс', 'префикса', 'префиксов')} в них` }), asCells(items.map((x) => ['info', `${x.list}: ${x.count}`]))),
      h('div', { class: 'dg-k' }, h('small', { text: 'Обновляются сами' }), h('b', { text: `${items.filter((x) => x.auto).length} из ${items.length}` }), h('span', { text: 'раз в сутки' }), asCells(items.map((x) => [x.auto ? 'ok' : 'skip', `${x.list}: ${x.auto ? 'раз в сутки' : 'вручную'}`]))),
      h('div', { class: 'dg-k' + (bad.length ? ' bad' : '') }, h('small', { text: 'Проверка после запуска' }), h('b', { text: bad.length ? 'с ошибкой' : checked.length ? 'без ошибок' : 'ещё не было' }), h('span', { text: `Проверено: ${checked.length} из ${items.length}` }), asCells(items.map((x) => [!x.last ? 'skip' : x.error ? 'bad' : 'ok', `${x.list}: ${x.error || (x.last ? fmtDate(x.last) : 'ещё не проверялся')}`]))),
      h('div', { class: 'dg-k' }, h('small', { text: 'Подключены к профилям' }), h('b', { text: `${items.filter((x) => x.used.length).length} из ${items.length}` }), h('span', { text: 'без профиля список не действует' }), asCells(items.map((x) => [x.used.length ? 'ok' : 'skip', `${x.list}: ${x.used.length ? x.used.map((n) => '#' + n).join(', ') : 'не подключён'}`]))));
  };
  const result = () => {
    if (run) return h('section', { class: 'zy-box as-res' }, h('div', { class: 'zy-h' }, h('h2', { text: `Ищу сеть: ${run.q}` }), h('span', { text: `шаг ${run.no} из 3` })),
      h('div', { class: 'pk-steps' }, cells().map(asStep)),
      h('div', { class: 'as-x' }, h('p', { class: 'muted', text: 'Ответ появится здесь: номер и владелец сети, префиксы и кнопка «Создать список».' })));
    if (err) return h('section', { class: 'zy-box as-res' }, h('div', { class: 'zy-h' }, h('h2', { text: `Сеть не найдена: ${err.q}` })),
      h('div', { class: 'pk-steps' }, err.cells.map(asStep)),
      h('div', { class: 'as-x' }, h('p', { text: err.text }), h('p', { class: 'muted', text: 'Проверьте имя или введите номер AS, например AS24940.' })));
    if (!res) return null;
    const r = res, more = r.count - r.sample.length, big = r.count > 3000;
    return h('section', { class: 'zy-box as-res' }, h('div', { class: 'zy-h' }, h('h2', { text: `AS${r.asn} · ${r.holder || 'владелец не указан'}` }), h('span', { text: plural(r.count, 'префикс', 'префикса', 'префиксов') })),
      h('div', { class: 'pk-steps' }, r.cells.map(asStep)),
      r.count ? h('div', { class: 'as-pfx' }, r.sample.map((p) => h('span', { text: p })), more > 0 ? h('span', { class: 'more', text: `и ещё ${plural(more, 'префикс', 'префикса', 'префиксов')}` }) : null)
        : h('div', { class: 'as-x' }, h('p', { text: 'У этой сети нет анонсированных префиксов.' }), h('p', { class: 'muted', text: 'Проверьте номер AS.' })),
      big ? h('div', { class: 'as-x as-line' }, h('p', {}, h('b', { text: 'Очень большая сеть.' }), ' Такой список затронет множество посторонних сайтов и сервисов — подумайте, нужен ли он целиком.')) : null,
      h('div', { class: 'as-x as-line' }, h('p', { class: 'muted', text: (r.v6 ? 'IPv4 и IPv6.' : 'Только IPv4: IPv6 в конфиге выключен.') + ' Вложенные префиксы убраны. Готовый список подключается к профилю на его странице, в блоке «Кто читает».' })),
      r.count ? h('div', { class: 'zy-foot' },
        h('label', { class: 'as-auto' }, h('button', { class: 'sw', type: 'button', role: 'switch', 'aria-checked': String(auto), 'aria-label': 'Обновлять раз в сутки', onclick: () => { auto = !auto; draw(); } }), 'Обновлять раз в сутки'),
        btn((r.exists ? 'Обновить ' : 'Создать список ') + r.name, async () => {
          const c = await guarded(() => api('asn_create', { asn: r.asn, auto }), 'Готово');
          if (!c) return;
          await loadState().catch(() => {});
          go('#/sites/' + encodeURIComponent(c.name));
        }, 'primary', r.exists ? 'refresh' : 'plus')) : null);
  };
  const table = () => {
    if (!items.length) return null;
    const acts = (x) => [btn('Обновить', () => look('AS' + x.asn), 'small', 'refresh')];
    const autoSw = (x, text) => h('label', { class: 'as-upd' }, h('button', { class: 'sw', type: 'button', role: 'switch', 'aria-checked': String(!!x.auto), 'aria-label': `Обновлять ${x.list} раз в сутки`,
      onclick: async () => { if (await guarded(() => api('asn_set', { asn: x.asn, auto: !x.auto }))) { x.auto = !x.auto; draw(); } } }), text);
    const prof = (x) => x.used.length ? x.used.flatMap((n, i) => [i ? ', ' : null, h('a', { href: `#/settings/p${n}`, text: '#' + n })]).filter(Boolean) : [h('span', { class: 'warn', text: 'не подключён' })];
    const link = (x) => h('a', { href: '#/sites/' + encodeURIComponent(x.list), text: x.list });
    return h('section', { class: 'zy-box ph-box' }, h('div', { class: 'zy-h' }, h('h2', { text: `Собранные списки, ${items.length}` }), h('span', { text: 'по сетям' })),
      h('div', { class: 'scroll' }, h('table', { class: 'tbl as-t' },
        h('thead', {}, h('tr', {}, h('th'), h('th', { text: 'Список и сеть' }), h('th', { class: 'c-num', text: 'Префиксов' }), h('th', { class: 'c-upd', text: 'Обновление' }), h('th', { class: 'c-prof', text: 'Профили' }), h('th', { class: 'c-act' }))),
        h('tbody', {}, items.map((x) => h('tr', { 'data-key': x.list },
          h('td', { class: 'c-lamp' }, !x.last ? asLamp('none', 'после запуска ещё не проверялся') : asLamp(x.error ? 'warn' : 'ok', x.error ? 'не обновился' : 'обновлён')),
          h('td', {}, h('div', { class: 'as-nm' }, link(x), h('span', { text: `AS${x.asn} · ${x.holder}` }),
            h('span', { class: 'ph', text: `${plural(x.count, 'префикс', 'префикса', 'префиксов')}, ${x.last ? 'проверен ' + fmtDate(x.last) : 'после запуска ещё не проверялся'}` }),
            h('span', { class: 'ph' }, x.used.length ? ['профили ', ...prof(x)] : 'не подключён к профилю'),
            x.error ? h('span', { class: 'err', text: x.error }) : null,
            h('div', { class: 'as-acts ph' }, acts(x), autoSw(x, 'раз в сутки')))),
          h('td', { class: 'num c-num', text: String(x.count) }),
          h('td', { class: 'mut c-upd' }, autoSw(x, x.auto ? 'раз в сутки' : 'вручную'), h('small', { text: x.last ? fmtDate(x.last) : 'ещё не проверялся' })),
          h('td', { class: 'c-prof' }, prof(x)),
          h('td', { class: 'c-act' }, h('div', { class: 'as-acts' }, acts(x)))))))));
  };
  const draw = () => {
    if (!main.isConnected && timer) { clearInterval(timer); timer = null; return; }
    vdBox.replaceChildren(...[verdict(), tiles()].filter(Boolean));
    resBox.replaceChildren(...[result(), table()].filter(Boolean));
    q.disabled = !!run; go1.disabled = !!run;
    markTheads();
  };
  const fail = (cells, no, e) => {
    const c = cells.map((x, i) => i < no - 1 ? x : i === no - 1 ? ['bad', AS_STEPS[i], ['нет адреса', 'нет сети', 'нет ответа'][i], e.message] : ['wait', AS_STEPS[i], 'не дошло', null]);
    err = { q: run.q, cells: c, text: e.message };
  };
  async function look(v) {
    if (run) return;
    if (v) q.value = v;
    const text = q.value.trim();
    if (!text) return;
    const num = text.match(/^(?:AS)?(\d{1,10})$/i);
    res = null; err = null;
    run = { q: text, no: num ? 3 : 1, t0: Date.now(), cells: num
      ? [['wait', AS_STEPS[0], 'не нужно', 'введён номер AS'], ['ok', AS_STEPS[1], 'AS' + num[1], 'введён номер'], ['now', AS_STEPS[2], 'скачиваю', null]]
      : [['now', AS_STEPS[0], 'узнаю', null], ['wait', AS_STEPS[1], 'ждёт', null], ['wait', AS_STEPS[2], 'ждёт', null]] };
    timer = timer || setInterval(draw, 1000);
    draw();
    let via = null;
    try {
      if (!num) {
        const a = await api('asn_lookup', { q: text, step: 'ip' });
        run.cells[0] = ['ok', AS_STEPS[0], a.ip, 'по DNS роутера'];
        run.cells[1] = ['now', AS_STEPS[1], 'спрашиваю', null];
        run.no = 2; run.t0 = Date.now(); draw();
        const n = await api('asn_lookup', { ip: a.ip, step: 'net' });
        run.cells[1] = ['ok', AS_STEPS[1], 'AS' + n.asn, (n.prefix ? n.prefix + ', ' : '') + 'RIPEstat'];
        run.cells[2] = ['now', AS_STEPS[2], 'скачиваю', null];
        run.no = 3; run.t0 = Date.now(); draw();
        via = n.asn;
      }
      const r = await api('asn_lookup', { q: 'AS' + (num ? num[1] : via) });
      const k = !r.count ? 'bad' : r.count > 3000 ? 'warn' : 'ok';
      res = { ...r, cells: [...run.cells.slice(0, 2), [k, AS_STEPS[2], String(r.count), !r.count ? 'сеть ничего не анонсирует' : (r.count > 3000 ? 'очень большая сеть, ' : '') + (r.holder || 'владелец не указан')]] };
    } catch (e) {
      fail(run.cells, run.no, e);
    }
    run = null;
    clearInterval(timer); timer = null;
    draw();
  }
  const search = h('section', { class: 'zy-box as-find' }, h('div', { class: 'zy-h' }, h('h2', { text: 'Найти сеть' }), h('span', { text: 'данные RIPEstat' })),
    h('form', { class: 'as-form', onsubmit: (e) => { e.preventDefault(); look(); } }, q, go1),
    h('div', { class: 'as-pre' }, h('span', { class: 'as-pre-h', text: 'Частые сети хостингов и облаков' }),
      ASN_PRESETS.map(([n, t]) => h('button', { class: 'chip', type: 'button', text: t, title: 'AS' + n, onclick: () => look('AS' + n) }))),
    h('div', { class: 'as-x' }, h('p', { class: 'muted', text: 'Можно ввести имя сайта: роутер найдёт, в чьей сети он живёт.' })));
  const how = h('section', { class: 'zy-box' }, h('div', { class: 'zy-h' }, h('h2', { text: 'Как это работает' })),
    h('div', { class: 'as-x' },
      h('p', { text: 'Сеть хостинга или облака — это автономная система (AS) со своим номером. RIPEstat знает, какие диапазоны адресов она анонсирует, и роутер собирает их в список ipset_as<номер>.list.' }),
      h('p', { text: 'Список действует, только когда подключён к профилю: на странице списка, в блоке «Кто читает», или в профиле, поле «Списки IP».' }),
      h('p', { class: 'muted', text: 'С переключателем «Обновлять раз в сутки» роутер сам забирает свежие диапазоны. Если RIPEstat не ответил, в списке остаются прошлые адреса.' })));
  main.append(h('div', { class: 'vh' }, h('h1', { text: 'IP-списки по ASN' })), vdBox,
    h('div', { class: 'as-wide' }, h('div', { class: 'as-cards' }, search, resBox), h('div', { class: 'as-cards' }, how)));
  draw();
}
