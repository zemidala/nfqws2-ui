'use strict';
// Interface: page: «Списки» in style Z — the column of lists with the search over all of them, the table of lists.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

const zlExc = (l) => l.used.length > 0 && l.used.every((u) => u.role === 'exclude' || confProf(u.profile)?.builtin === 'exclude');
const zlWho = (l) => l.used.map((u) => `#${u.profile}${u.role === 'exclude' ? ' искл.' : ''}`).join(', ');
const zlSort = (arr) => [...arr].sort((a, b) => (b.used.length > 0) - (a.used.length > 0) || a.name.localeCompare(b.name));
const zlHref = (n) => '#/sites/' + encodeURIComponent(n);
const zlLink = (n) => h('a', { href: zlHref(n), text: n });
const zlCells = (arr) => h('span', { class: 'ph-runs' }, arr.map(([k, t]) => h('i', { class: k, title: t })));
const zlTile = (lvl, label, value, sub, cells) => h('div', { class: 'dg-k' + (lvl ? ' ' + lvl : '') }, h('small', { text: label }), h('b', { text: value }), h('span', { text: sub }), zlCells(cells));
const zlJoin = (nodes, sep = ', ') => nodes.flatMap((n, i) => (i ? [sep, n] : [n]));

async function zlDups() {
  const sig = S.state.lists.map((l) => `${l.name}:${l.mtime}:${l.used.length}`).join();
  if (S.zlDups?.sig === sig) return S.zlDups.data;
  S.zlDups = null;
  try {
    const data = await api('dup_scan');
    S.zlDups = { sig, data };
    return data;
  } catch (e) {
    return { items: [], lists: {}, error: e.message.replace(/\.$/, '') };
  }
}
const zlDupsOf = (d, n) => d.items.filter((x) => n in x.where);
const zlDupN = (d, kind, n = null) => {
  if (d.counts) return (n === null ? d.counts.all : d.counts.lists[n] || {})[kind] || 0;
  return (n === null ? d.items : zlDupsOf(d, n)).filter((x) => x.kind === kind).length;
};
const zlDupSum = (d, n = null) => ['conflict', 'dup', 'covered'].reduce((a, k) => a + zlDupN(d, k, n), 0);

function zlLampOf(l, d) {
  const pr = l.problems || {};
  if (pr.error) return ['bad', 'Ошибки в списке'];
  if (!l.used.length) return ['skip', 'Не подключён: ни один профиль его не читает'];
  if (pr.warning || zlDupN(d, 'conflict', l.name)) return ['warn', pr.warning ? 'Замечания в списке' : 'Есть конфликты с другими списками'];
  return ['ok', 'Читают профили, ошибок нет' + (d.error ? '. Пересечения с другими списками не проверены' : '')];
}
const zlLamp = (k, t) => h('span', { class: 'ph-lamp', title: t }, h('i', { class: 'zlamp ' + k }));

function zlCross(d, n, entry) {
  const x = d.items.find((i) => i.where[n] === entry);
  if (!x) return null;
  const others = Object.keys(x.where).filter((k) => k !== n);
  if (x.kind === 'conflict') return ['warn', ['конфликт: ещё в ', ...zlJoin(others.map(zlLink))]];
  if (x.kind === 'dup') return ['', ['повтор: ещё в ', ...zlJoin(others.map(zlLink))]];
  return ['', [`покрыт ${x.parent} из `, ...zlJoin(x.parent_in.map(zlLink))]];
}


async function zViewSites(main, r) {
  const phone = matchMedia('(max-width: 759px)').matches;
  const arg = r.arg || (phone ? '' : '~all');
  if (S.zlQHash !== location.hash) S.zlQ = '';
  const d = await zlDups();
  const right = h('div', { class: 'ls-main' });
  const found = h('div', { class: 'ls-page' });
  const nav = zlNav(arg, d, phone, () => zlFind(phone && !arg ? found : right, d, phone, arg, nav, drawRight));
  async function drawRight() {
    if (arg === '~dups') { right.replaceChildren(); return viewDups(right, r); }
    if (arg === '~all') { right.replaceChildren(...zlOverview(d)); return; }
    if (arg) return drawList(right, arg, { dups: d, hl: r.q.get('hl') || '', h1: phone, refreshNav: () => nav.refresh() });
  }
  if (phone && !arg) {
    main.append(h('div', { class: 'ls-page' }, h('div', { class: 'vh' }, h('h1', { text: 'Списки' })), nav, found));
  } else if (phone) {
    main.append(h('div', { class: 'ls-page' }, h('div', { class: 'pf-crumb' }, h('a', { href: '#/sites' }, icon('back'), 'Списки')),
      arg === '~all' ? h('div', { class: 'vh' }, h('h1', { text: 'Все списки' })) : null, right));
  } else {
    main.append(h('div', { class: 'ls-page' }, h('div', { class: 'vh' }, h('h1', { text: 'Списки' })), h('div', { class: 'ls-split c' }, nav, right)));
  }
  if (S.zlQ && !(phone && arg)) return nav.search();
  await drawRight();
}

function zlNav(cur, d, phone, onSearch) {
  const KEY = 'nfqws-ui-lnav';
  let fold = {};
  try { fold = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { fold = {}; }
  const box = h('section', { class: 'zy-box ls-nav' + (phone ? '' : ' z-fit') });
  const q = h('input', { class: 'input', type: 'search', placeholder: 'Найти список или сайт', 'aria-label': 'Найти список по имени или сайт во всех списках', value: S.zlQ || '', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
  const body = h('div', { class: 'ls-navb' });
  const opt = h('div', { class: 'ls-opt' });
  const ctl = h('div', { class: 'ls-ctl' });
  const file = h('input', { type: 'file', accept: '.list,.txt,text/plain', hidden: true, onchange: (e) => importListFile(e.target.files[0]) });
  const act = (ic, label, onclick) => h('button', { type: 'button', class: 'ls-act', onclick }, icon(ic), label);
  const foot = h('div', { class: 'zy-foot' },
    act('plus', 'Новый список', () => createList()), act('download', 'Загрузить по ссылке', importListUrl), act('upload', 'Импорт из файла', () => file.click()), file,
    h('a', { class: 'ls-act', href: '#/sites/~dups' }, icon('dup'), 'Дубликаты и конфликты'),
    h('a', { class: 'ls-act', href: PAGES.asn[0] }, icon('asn'), 'Собрать по ASN'));
  const draw = () => {
    const grouping = listGroupOf(), order = listSortOf(), drag = grouping !== 'profile', ed = phone && drag && !!S.lnavEd;
    const query = (S.zlQ || '').toLowerCase();
    const seg = (l) => (grouping === 'none' ? '' : l.kind) + (l.used.length ? '1' : '0');
    const sorted = (arr) => { const s = listSorted(arr, order); return [...s.filter((l) => l.used.length), ...s.filter((l) => !l.used.length)]; };
    const item = (l, sub) => {
      const [k, t] = zlLampOf(l, d), grip = drag && !phone;
      return h('a', { href: zlHref(l.name), class: 'ls-it' + (l.name === cur && !query ? ' on' : '') + (l.used.length ? '' : ' off') + (grip ? ' own' : '') + (ed ? ' ed' : ''), title: l.name,
        'data-lo': l.name, 'data-seg': seg(l), draggable: grip ? 'true' : null },
        grip ? h('span', { class: 'pf-grip', title: 'Перетащите, чтобы изменить порядок' }, icon('grip')) : null,
        zlLamp(k, t), h('span', { class: 't' }, h('b', { text: listName(l.name) }), h('span', { text: sub ?? (l.used.length ? zlWho(l) : 'не подключён') })),
        ed ? h('span', { class: 'ls-mv' }, listMoveBtns()) : h('span', { class: 'n', text: fmtNum(l.entries || 0) }));
    };
    const head = (title, n, extra) => h('div', { class: 'ls-navh' + (extra ? ' ls-pg' : '') }, h('b', { text: title }), extra ? h('span', { class: 'ls-pn', text: extra }) : null, h('span', { class: 'grow' }), String(n));
    const sel = (label, key, cur0, opts) => h('select', { class: 'select', 'aria-label': label, title: label, onchange: (e) => { setLook({ [key]: e.target.value }); S.lnavEd = false; draw(); } },
      opts.map(([v, t]) => h('option', { value: v, text: t, selected: v === cur0 })));
    opt.replaceChildren(sel('Группы', 'listGroup', grouping, LIST_GROUPS), sel('Порядок', 'listSort', order, LIST_SORTS));
    ctl.replaceChildren(...[listOrderCtl(phone, draw)].filter(Boolean));
    ctl.hidden = !ctl.childNodes.length;
    const L = listShown(query);
    const parts = [];
    if (!query) parts.push(h('a', { href: '#/sites/~all', class: 'ls-it' + (cur === '~all' ? ' on' : '') }, h('span', { class: 'ls-ico' }, icon('rows')), h('span', { class: 't' }, h('b', { text: 'Все списки' }), h('span', { text: 'профили, пересечения' })), h('span', { class: 'n', text: String(S.state.lists.length) })));
    if (grouping === 'profile') {
      const sets = new Map();
      for (const p of S.state.profiles || []) {
        const items = L.filter((l) => l.used.some((u) => u.profile === p.index));
        if (!items.length) continue;
        const roleOf = (l) => l.used.find((u) => u.profile === p.index).role;
        const key = items.map((l) => l.name + ':' + roleOf(l)).sort().join(',');
        if (sets.has(key)) sets.get(key).ps.push(p); else sets.set(key, { ps: [p], items, roleOf });
      }
      for (const { ps, items, roleOf } of sets.values()) {
        parts.push(head([...new Set(ps.map(profName))].join(', '), items.length, ps.map((p) => '#' + p.index).join(', ')),
          ...sorted(items.filter((l) => roleOf(l) !== 'exclude')).map((l) => item(l, l.name)), ...sorted(items.filter((l) => roleOf(l) === 'exclude')).map((l) => item(l, 'исключает')));
      }
      const off = sorted(L.filter((l) => !l.used.length));
      if (off.length) parts.push(head('Не подключены', off.length), ...off.map((l) => item(l)));
    } else if (grouping === 'none') {
      parts.push(head('Все файлы', L.length), ...sorted(L).map((l) => item(l)));
    } else {
      const host = sorted(L.filter((l) => l.kind === 'host')), ip = sorted(L.filter((l) => l.kind === 'ip'));
      const ipOpen = fold.zip === true || ip.some((l) => l.name === cur) || !!query;
      if (host.length) parts.push(head('Сайты', host.length), ...host.map((l) => item(l)));
      if (ip.length) {
        parts.push(h('button', { type: 'button', class: 'ls-navh', 'aria-expanded': String(ipOpen), onclick: () => {
          fold.zip = !ipOpen;
          try { localStorage.setItem(KEY, JSON.stringify(fold)); } catch { fold.zip = !ipOpen; }
          draw();
        } }, h('b', { text: 'IP-списки' }), h('span', { class: 'grow' }), String(ip.length), icon('chev')));
        if (ipOpen) parts.push(...ip.map((l) => item(l)));
      }
    }
    body.replaceChildren(...parts);
    foot.hidden = ed;
  };
  draw();
  listOrderBind(body, draw);
  const run = debounce(() => onSearch(), 250);
  q.addEventListener('input', () => { S.zlQ = q.value.trim(); S.zlQHash = location.hash; draw(); run(); });
  const tag = newTag('lists:find');
  box.append(h('div', { class: 'ls-q' }, tag ? h('div', { class: 'row zf-in' }, q, tag) : q, opt, ctl), body, foot);
  box.refresh = draw;
  box.search = () => onSearch();
  return box;
}


function zlOverview(d) {
  return [zlPageVerdict(d), zlPageShares(d), zlPageTiles(d), zlTable(d)];
}

function zlPageVerdict(d) {
  const L = S.state.lists;
  const con = d.items.filter((x) => x.kind === 'conflict');
  const err = L.filter((l) => l.problems?.error);
  if (err.length) return zCheckVerdict('bad', plural(err.length, 'список', 'списка', 'списков') + ' с ошибками', `Ошибки в ${err.map((l) => l.name).join(', ')}`, 'Записи с ошибками nfqws2 не понимает: эти сайты он не обходит. Большую часть исправит кнопка «Исправить» на странице списка.', [btn('Открыть ' + err[0].name, () => go(zlHref(err[0].name)), '', null)]);
  if (d.error) return zCheckVerdict('warn', plural(L.length, 'список', 'списка', 'списков'), 'Пересечения списков не проверены', `${d.error}. Повторы и конфликты сейчас не видны.`, [btn('Проверить ещё раз', () => route(true), '', 'refresh')]);
  if (!con.length) return zCheckVerdict('ok', plural(L.length, 'список', 'списка', 'списков'), 'Списки не мешают друг другу', 'Ни один сайт не стоит одновременно в исключениях и в списке обхода.');
  const grp = {};
  for (const x of con) {
    const ks = Object.keys(x.where), e = ks.filter((k) => zlExc(L.find((l) => l.name === k) || { used: [] })), o = ks.filter((k) => !e.includes(k));
    (grp[e.join() + '|' + o.join()] ||= { e, o, ds: [] }).ds.push(x.domain);
  }
  const dup = zlDupN(d, 'dup'), cov = zlDupN(d, 'covered'), conN = zlDupN(d, 'conflict');
  const desc = h('p', { class: 'dg-desc' },
    ...zlJoin(Object.values(grp).map((g) => h('span', {}, `${g.ds.join(' и ')} — в `, ...zlJoin(g.e.map(zlLink)), ' и ', ...zlJoin(g.o.map(zlLink)))), '; '),
    `. Какой список сработает, решает порядок профилей: соединение берёт первый подходящий сверху. Ещё ${plural(dup, 'сайт повторяется', 'сайта повторяются', 'сайтов повторяются')} в двух списках, ${cov} покрыты доменом из другого списка.`);
  return zCheckVerdict('warn', `${plural(conN, 'сайт', 'сайта', 'сайтов')} в двух ролях`, `${plural(conN, 'сайт стоит', 'сайта стоят', 'сайтов стоят')} и в исключениях, и в списках обхода`, null,
    [btn('Дубликаты и конфликты', () => go('#/sites/~dups'))], desc);
}

function zlPageShares(d) {
  const L = S.state.lists;
  const k = (x) => L.filter((l) => zlLampOf(l, d)[0] === x).length;
  const ent = (kind) => L.filter((l) => l.kind === kind).reduce((a, l) => a + (l.entries || 0), 0);
  return zShares([
    { title: 'Списки', sub: plural(L.length, 'список', 'списка', 'списков'), segs: [['ok', 'в порядке', k('ok')], ['warn', 'с конфликтами', k('warn')], ['bad', 'с ошибками', k('bad')], ['mid', 'не подключены', k('skip')]] },
    { title: 'Записи', sub: fmtNum(ent('host') + ent('ip')) + ' всего', segs: [['info', 'сайты', ent('host')], ['mid', 'IP и подсети', ent('ip')]] },
  ]);
}

function zlPageTiles(d) {
  const L = S.state.lists;
  const used = L.filter((l) => l.used.length);
  const tot = L.reduce((a, l) => a + (l.entries || 0), 0);
  const sum = (kind) => L.filter((l) => l.kind === kind).reduce((a, l) => a + (l.entries || 0), 0);
  const it = d.items, con = zlDupN(d, 'conflict');
  const er = L.filter((l) => l.problems?.error || l.problems?.warning);
  return h('div', { class: 'dg-kpi' },
    zlTile('', 'Списки', `${used.length} из ${L.length}`, `читают профили, ${L.length - used.length} не подключены`, L.map((l) => [l.used.length ? 'ok' : 'skip', `${l.name}: ${l.used.length ? 'в профилях ' + zlWho(l) : 'не подключён'}`])),
    zlTile('', 'Записи', fmtNum(tot), `сайтов ${fmtNum(sum('host'))}, IP ${fmtNum(sum('ip'))}`, L.map((l) => [l.kind === 'host' ? 'info' : 'mid', `${l.name}: ${plural(l.entries || 0, 'запись', 'записи', 'записей')}`])),
    d.error ? zlTile('warn', 'Пересечения', '—', 'не проверены', [['skip', d.error]])
    : zlTile(con ? 'warn' : 'ok', 'Пересечения', String(d.total ?? it.length), `${plural(con, 'конфликт', 'конфликта', 'конфликтов')}, ${plural(zlDupN(d, 'dup'), 'повтор', 'повтора', 'повторов')}, ${zlDupN(d, 'covered')} покрыты`,
      it.length ? it.slice(0, 48).map((x) => [x.kind === 'conflict' ? 'warn' : 'skip', `${x.domain}: ${Object.keys(x.where).join(', ')}`]) : [['ok', 'пересечений нет']]),
    zlTile(L.some((l) => l.problems?.error) ? 'bad' : er.length ? 'warn' : 'ok', 'Ошибки в списках', er.length ? plural(er.length, 'список', 'списка', 'списков') : 'нет', er.length ? er.map((l) => l.name).join(', ') : 'все записи nfqws2 понимает',
      L.map((l) => { const p = l.problems || {}; return [p.error ? 'bad' : p.warning ? 'warn' : 'ok', `${l.name}: ${p.error || p.warning ? `ошибок ${p.error || 0}, замечаний ${p.warning || 0}` : 'в порядке'}`]; })));
}

function zlProfLinks(l) {
  if (!l.used.length) return h('span', { class: 'ls-sub', text: 'не подключён' });
  return h('span', { class: 'ls-prof' }, l.used.map((u) => h('a', { href: '#/settings/p' + u.profile, class: u.role === 'exclude' ? 'exc' : null,
    title: `${u.role === 'exclude' ? 'исключает в профиле' : 'читает профиль'} #${u.profile} ${profName(confProf(u.profile) || {})}`, text: `#${u.profile}${u.role === 'exclude' ? ' искл.' : ''}` })));
}

function zlCrossCell(l, d) {
  if (d.error) return h('span', { class: 'ls-sub', title: d.error, text: 'не проверены' });
  const k = (t) => zlDupN(d, t, l.name);
  if (!zlDupSum(d, l.name)) return h('span', { class: 'ls-sub', text: 'нет' });
  return h('span', { class: 'ls-cell' }, ...zlJoin([k('conflict') && h('span', { class: 'warn-t nowrap', text: plural(k('conflict'), 'конфликт', 'конфликта', 'конфликтов') }),
    k('dup') && h('span', { class: 'nowrap', text: plural(k('dup'), 'повтор', 'повтора', 'повторов') }), k('covered') && h('span', { class: 'nowrap', text: `${k('covered')} покрыты` })].filter(Boolean)));
}

function zlRow(l, d) {
  const [k, t] = zlLampOf(l, d);
  const pr = l.problems || {};
  const prT = pr.error || pr.warning ? h('span', { class: (pr.error ? 'bad-t' : 'warn-t') + ' ls-sub', text: [pr.error && plural(pr.error, 'ошибка', 'ошибки', 'ошибок'), pr.warning && plural(pr.warning, 'замечание', 'замечания', 'замечаний')].filter(Boolean).join(', ') }) : null;
  return h('tr', { class: 'ls-hit', 'data-key': 'l-' + l.name, onclick: (e) => { if (!e.target.closest('a')) go(zlHref(l.name)); } },
    h('td', { class: 'c-lamp' }, zlLamp(k, t)),
    h('td', { class: 'c-name' }, h('div', { class: 'ls-nm' }, h('a', { href: zlHref(l.name), text: listName(l.name) }),
      h('span', { class: 'ls-mono' }, l.name, l.stock ? h('span', { class: 'ls-lock', title: 'Стандартный список nfqws2-keenetic: удалить и переименовать нельзя, очистить можно' }, icon('lock')) : null), prT)),
    h('td', { class: 'c-kind' }, h('span', { class: 'ls-sub', text: l.kind === 'ip' ? 'IP и подсети' : 'сайты' })),
    h('td', { class: 'num', text: fmtNum(l.entries || 0) }),
    h('td', { class: 'c-prof' }, zlProfLinks(l)),
    h('td', { class: 'c-x' }, zlCrossCell(l, d)));
}

function zlTable(d) {
  const L = S.state.lists;
  const grp = (kind, title) => {
    const arr = zlSort(L.filter((l) => l.kind === kind));
    return arr.length ? [h('tr', { class: 'ls-grp' }, h('td', { class: 'ls-gap' }), h('td', { colspan: '5' }, h('b', { text: title }), `${plural(arr.length, 'список', 'списка', 'списков')}, ${fmtNum(arr.reduce((a, l) => a + (l.entries || 0), 0))} записей`)), ...arr.map((l) => zlRow(l, d))] : [];
  };
  return h('section', { class: 'zy-box ph-box ls-box z-fit' },
    h('div', { class: 'zy-h' }, h('h2', { text: `Все списки, ${L.length}` }), h('span', { text: 'файлы в папке списков nfqws2' })),
    h('div', { class: 'scroll' }, h('table', { class: 'tbl ls-t' },
      h('thead', {}, h('tr', {}, h('th'), h('th', { text: 'Список' }), h('th', { text: 'Что в нём' }), h('th', { class: 'num', text: 'Записей' }), h('th', { text: 'Читают профили' }), h('th', { text: 'Пересечения' }))),
      h('tbody', {}, grp('host', 'Списки сайтов'), grp('ip', 'IP-списки')))),
    h('div', { class: 'zy-foot' }, h('p', { class: 'sm', text: 'Строку можно нажать целиком. «искл.» — профиль берёт всё, кроме записей этого списка. Замок — стандартный список nfqws2-keenetic.' })));
}


function zlListVerdict(l, pr, prText, fixBtn, d) {
  const con = zlDupsOf(d, l.name).filter((x) => x.kind === 'conflict'), conN = zlDupN(d, 'conflict', l.name), all = zlDupSum(d, l.name);
  const fixDesc = fixBtn ? '«*.домен» → «домен», повторы и лишние записи удаляются, строки, которые nfqws2 не понимает, становятся комментарием. Текущая версия сохранится в историю.' : 'Исправьте отмеченные записи вручную.';
  if (pr.error) return zCheckVerdict('bad', 'ошибки в списке', prText[0].toUpperCase() + prText.slice(1), fixDesc, fixBtn ? [fixBtn] : null);
  if (!l.used.length) return zCheckVerdict('skip', 'не подключён', 'Ни один профиль не читает этот список', 'Правки в нём ничего не меняют. Записи проверяются, когда список подключён к профилю.', [attachMenu(l)]);
  if (prText) return zCheckVerdict('warn', 'замечания в списке', prText[0].toUpperCase() + prText.slice(1), fixDesc, fixBtn ? [fixBtn] : null);
  if (conN) return zCheckVerdict('warn', 'читают ' + zlWho(l), `${plural(conN, 'сайт стоит', 'сайта стоят', 'сайтов стоят')} и здесь, и в списках с другой ролью`, null, [btn('Дубликаты и конфликты', () => go('#/sites/~dups'))],
    h('p', { class: 'dg-desc' }, ...zlJoin(con.map((x) => h('span', {}, `${x.domain} — ещё в `, ...zlJoin(Object.keys(x.where).filter((k) => k !== l.name).map(zlLink)))), '; '), con.length ? '. ' : '', 'Какой список сработает, решает порядок профилей.'));
  return zCheckVerdict('ok', 'читают ' + zlWho(l), 'Список в порядке', `${plural(l.entries || 0, 'запись', 'записи', 'записей')}, ошибок нет${d.error ? `. Пересечения с другими списками не проверены: ${d.error}` : all ? `, ${plural(all, 'запись встречается', 'записи встречаются', 'записей встречаются')} и в других списках` : ''}. nfqws2 перечитывает список сам, перезапуск не нужен.`);
}

function zlListTiles(l, all, byLine, d) {
  const it = zlDupsOf(d, l.name), n = zlDupSum(d, l.name);
  const pr = l.problems || {};
  const ent = all.map((t, i) => [t.trim(), i]).filter(([t]) => t && !t.startsWith('#'));
  const CAP = 48;
  const ec = ent.slice(0, CAP).map(([t, i]) => { const iss = byLine[i]?.[0], x = iss ? null : zlCross(d, l.name, t); return iss ? [iss.level === 'error' ? 'bad' : 'warn', `${t}: ${iss.msg}`] : x ? [x[0] === 'warn' ? 'warn' : 'skip', t] : ['ok', t]; });
  const issues = Object.values(byLine).flat();
  const exc = (u) => u.role === 'exclude';
  return h('div', { class: 'dg-kpi' },
    zlTile('', 'Записи', fmtNum(ent.length), (l.kind === 'ip' ? 'адреса и подсети' : 'сайты вместе с поддоменами') + (ent.length > CAP ? `, клетки — первые ${CAP}` : ''), ec.length ? ec : [['skip', 'в файле нет записей']]),
    zlTile(l.used.length ? '' : 'warn', 'Читают профили', l.used.length ? String(l.used.length) : 'никто', l.used.length ? zlWho(l) : 'правки ни на что не влияют',
      l.used.length ? l.used.map((u) => [exc(u) ? 'mid' : 'info', `#${u.profile} ${profName(confProf(u.profile) || {})}: ${exc(u) ? 'всё, кроме этого списка' : 'только этот список'}`]) : [['skip', 'ни один профиль не читает список']]),
    d.error ? zlTile('warn', 'Пересечения', '—', 'не проверены', [['skip', d.error]])
    : zlTile(zlDupN(d, 'conflict', l.name) ? 'warn' : '', 'Пересечения', n ? String(n) : 'нет', n ? plural(zlDupN(d, 'conflict', l.name), 'конфликт', 'конфликта', 'конфликтов') + ', ' + plural(zlDupN(d, 'dup', l.name), 'повтор', 'повтора', 'повторов') + `, ${zlDupN(d, 'covered', l.name)} покрыты` : 'записи есть только здесь',
      it.length ? it.slice(0, CAP).map((x) => [x.kind === 'conflict' ? 'warn' : 'skip', `${x.domain}: ${Object.keys(x.where).join(', ')}`]) : n ? [['skip', 'подробностей нет: во всех списках больше тысячи пересечений']] : [['ok', 'в других списках этих записей нет']]),
    zlTile(pr.error ? 'bad' : pr.warning || pr.info ? 'warn' : 'ok', 'Ошибки', issues.length ? String(issues.length) : 'нет', issues.length ? `ошибок ${issues.filter((x) => x.level === 'error').length}, замечаний ${issues.filter((x) => x.level !== 'error').length}` : 'все записи nfqws2 понимает',
      issues.length ? issues.slice(0, CAP).map((x) => [x.level === 'error' ? 'bad' : 'warn', `строка ${x.line + 1}: ${x.msg}`]) : [['ok', 'проверка списка пройдена']]));
}

function zlWhoCard(l) {
  return h('section', { class: 'zy-box ph-box' },
    h('div', { class: 'zy-h' }, h('h2', { text: 'Кто читает' }), h('span', { text: l.used.length ? plural(l.used.length, 'профиль', 'профиля', 'профилей') : 'никто' })),
    l.used.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl ls-who' }, h('tbody', {}, l.used.map((u) => h('tr', {},
      h('td', {}, h('a', { href: '#/settings/p' + u.profile, text: `#${u.profile} ${profName(confProf(u.profile) || {})}` })),
      h('td', {}, h('span', { class: 'ls-sub', text: u.role === 'exclude' ? 'всё, кроме этого списка' : 'только сайты этого списка' }))))))) : h('div', { class: 'ls-x' }, h('p', { text: 'Ни один профиль не читает этот список.' })),
    h('div', { class: 'zy-foot' }, attachMenu(l)));
}

function zlHelpCard(isIp) {
  const c = (t) => h('code', { text: t });
  return h('section', { class: 'zy-box' }, h('div', { class: 'zy-h' }, h('h2', { text: 'Как писать записи' })),
    h('div', { class: 'ls-x' }, isIp
      ? [h('p', {}, c('1.2.3.4'), ' — один адрес, ', c('1.2.3.0/24'), ' — подсеть. IPv6 так же.'), h('p', { text: 'Подсети, которые уже входят в большую из этого списка, лишние: проверка отметит их.' })]
      : [h('p', {}, c('example.com'), ' — сайт вместе со всеми поддоменами.'), h('p', {}, c('^example.com'), ' — только сам домен, без поддоменов.'),
        h('p', {}, c('*.'), ', ', c('https://'), ' и путь после домена не нужны: проверка их отметит, «Исправить» уберёт.'), h('p', {}, c('#'), ' в начале строки — комментарий.')]));
}


function zlFound(out, nodes) {
  const kept = out.zlKept || (S.dirty ? [...out.children].filter((n) => !n.hidden) : null);
  if (!kept) { out.replaceChildren(...nodes); return; }
  out.zlHits?.forEach((n) => n.remove());
  kept.forEach((n) => { n.hidden = nodes.length > 0; });
  out.append(...nodes);
  out.zlHits = nodes;
  out.zlKept = nodes.length ? kept : null;
}

async function zlFind(out, d, phone, arg, nav, back, k = false) {
  const q = S.zlQ || '';
  if (!q && (out.zlKept || S.dirty)) { zlFound(out, []); return; }
  if (!q) { out.replaceChildren(); if (!(phone && !arg)) await back(); return; }
  const res = await api('list_find', { q }).catch((e) => ({ error: e.message }));
  if ((S.zlQ || '') !== q || !out.isConnected) return;
  if (res.error) { zlFound(out, [notice('bad', 'Поиск не удался', res.error)]); return; }
  const redo = async () => { await loadState().catch(() => {}); S.zlDups = null; const d2 = await zlDups(); nav.refresh(); return zlFind(out, d2, phone, arg, nav, back, k); };
  zlFound(out, k ? [zlFindCard(res, d, redo, zlFindVerdict(res, true))] : [zlFindVerdict(res), zlFindCard(res, d, redo)]);
}

function zlFindVerdict(res, k = false) {
  const h0 = res.q, L = S.state.lists;
  const meta = (n) => L.find((l) => l.name === n) || { used: [], name: n };
  const n = res.lists.reduce((a, g) => a + g.total, 0);
  const out = (lvl, eye, title, desc, acts) => (k ? notice(lvl === 'skip' ? 'info' : lvl, title, desc, ...(acts || []))
    : zCheckVerdict(lvl, eye, title, typeof desc === 'string' ? desc : null, acts, typeof desc === 'string' ? null : h('p', { class: 'dg-desc' }, ...desc)));
  if (!res.domain) return n ? out('ok', `«${h0}»`, `${plural(n, 'запись', 'записи', 'записей')} в ${plural(res.lists.length, 'списке', 'списках', 'списках')}`, 'Ниже записи по спискам. «Открыть» покажет запись в её списке.')
    : out('skip', `«${h0}»`, 'Ни в одном списке такого нет', 'Наберите сайт целиком, например example.com, — его можно будет сразу добавить в список.');
  const full = res.lists.filter((g) => g.full);
  if (!full.length) return out('skip', 'нет в списках', `${h0} нет ни в одном списке`, 'Профили со списками его не видят. Если сайт не открывается, добавьте его в список ниже: nfqws2 перечитает список сам, перезапуск не нужен.');
  const how = (g) => { const x = g.hits.find((y) => y.k < 2); return x.k === 1 ? h('span', {}, zlLink(g.name), ` (как поддомен ${x.parent})`) : zlLink(g.name); };
  const ex = full.filter((g) => zlExc(meta(g.name))), by = full.filter((g) => !zlExc(meta(g.name)) && meta(g.name).used.length);
  if (ex.length && by.length) return out('warn', 'конфликт', `${h0} стоит и в исключениях, и в списке обхода`,
    ['Исключение — ', ...zlJoin(ex.map(how)), ', обход — ', ...zlJoin(by.map(how)), '. Какой список сработает, решает порядок профилей: соединение берёт первый подходящий сверху.'], [btn('Дубликаты и конфликты', () => go('#/sites/~dups'), k ? 'small' : '', 'dup')]);
  if (ex.length) return out('skip', 'в исключениях', `${h0} обходить не будут`, ['Он в ', ...zlJoin(ex.map(how)), `: профили ${zlWho(meta(ex[0].name))} пропускают его, соединения идут напрямую.`]);
  if (!by.length) return out('warn', 'список не подключён', `${h0} есть только в неподключённом списке`, ['Он в ', ...zlJoin(full.map(how)), ', но этот список не читает ни один профиль.']);
  return out('ok', 'читают ' + [...new Set(by.map((g) => zlWho(meta(g.name))))].join(', '), `${h0} обходится по списку`, ['Стоит в ', ...zlJoin(by.map(how)), '.']);
}

function zlFindCard(res, d, redo, kNote = null) {
  const k = !!kNote;
  const h0 = res.q, L = S.state.lists;
  const n = res.lists.reduce((a, g) => a + g.total, 0);
  const full = res.lists.some((g) => g.full);
  const mark = (t) => { const j = t.toLowerCase().indexOf(h0); return j < 0 ? [t] : [t.slice(0, j), h('span', { class: 'hl', text: t.slice(j, j + h0.length) }), t.slice(j + h0.length)]; };
  let add = null;
  if (res.domain && !full) {
    const targets = zlSort(L.filter((l) => l.kind === 'host' && l.editable && !zlExc(l)));
    const def = targets.find((l) => l.name === 'user.list') || targets[0];
    const sel = h('select', { class: 'select', 'aria-label': 'Куда добавить' }, targets.map((l) => h('option', { value: l.name, text: listName(l.name), selected: l === def })));
    add = h('div', { class: k ? 'row k-add' : 'ls-add ls-addq' }, h('span', { class: k ? null : 'ls-addt' }, h('b', { class: k ? 'mono' : null, text: h0 }), ' нет ни в одном списке. Добавить в'), sel,
      btn('Добавить', async () => {
        if (!sel.value || !await guarded(() => api('list_add', { name: sel.value, items: [h0] }))) return;
        toast(`${h0} добавлен в ${listName(sel.value)}`, { undo: () => undoLast(false) });
        redo();
      }, k ? 'primary small' : 'primary', 'plus'));
  }
  if (k) {
    const groups = res.lists.map((g) => {
      const l = L.find((x) => x.name === g.name) || { used: [], kind: 'host', name: g.name };
      return h('div', { class: 'k-rg' },
        h('div', { class: 'row k-rgh' }, zlLink(g.name), h('span', { class: 'muted', text: listName(g.name) }), h('span', { class: 'muted', text: l.used.length ? 'читают ' + zlWho(l) : 'не подключён' }),
          h('span', { class: 'grow' }), h('span', { class: 'muted num', text: plural(g.total, 'совпадение', 'совпадения', 'совпадений') })),
        g.hits.map((x) => {
          const cn = zlCross(d, g.name, x.entry);
          const note = x.k === 1 ? `входит как поддомен ${x.parent}` : cn ? h('span', { class: cn[0] === 'warn' ? 'warn-t' : null }, cn[1]) : l.kind === 'ip' ? '' : x.entry.startsWith('^') ? 'без поддоменов' : 'и поддомены';
          const host = x.entry.replace(/^\^/, '');
          return h('div', { class: 'ent k-ent' }, h('span', { class: 't' }, mark(x.entry)), h('span', { class: 'note' }, note),
            h('span', { class: 'row' },
              btn('Открыть', () => go(zlHref(g.name) + '?hl=' + encodeURIComponent(host)), 'small', null, { title: 'Открыть запись в её списке' }),
              l.kind === 'ip' ? null : btn('Проверить', () => checkHost(host), 'small', null, { title: 'Открывается ли сайт и каким профилем он пойдёт' }),
              btn('', async () => {
                if (!await listDrop(g.name, [x.entry])) { redo(); return; }
                toast(`Убрано из ${listName(g.name)}: ${x.entry}`, { undo: () => undoLast(false) });
                redo();
              }, 'small icon', 'x', { title: `Удалить ${x.entry} из ${g.name}`, 'aria-label': `Удалить ${x.entry} из ${g.name}` })));
        }),
        g.total > g.hits.length ? h('div', { class: 'k-more' }, `ещё ${g.total - g.hits.length} в этом списке — `, h('a', { href: zlHref(g.name) + '?hl=' + encodeURIComponent(h0), text: `показать все в ${g.name}` })) : null);
    });
    return h('section', { class: 'panel lpanel k-find' },
      h('div', { class: 'lhead' }, h('div', { class: 'row wrapped' }, h('h2', { class: 'ltitle', text: n ? `Найдено: ${n}` : 'Не найдено' }), h('span', { class: 'muted', text: n ? `в ${plural(res.lists.length, 'списке', 'списках', 'списках')}` : `поиск по всем ${L.length} спискам` })),
        h('div', { class: 'k-foot', text: 'Ищет по всем спискам сразу: точное совпадение, домен, в который сайт входит как поддомен, и записи, где встречается набранное.' })),
      kNote, add, groups);
  }
  const rows = res.lists.flatMap((g) => {
    const l = L.find((x) => x.name === g.name) || { used: [], kind: 'host', name: g.name };
    const head = h('tr', { class: 'ls-grp' }, h('td', { colspan: '3' }, h('div', { class: 'ls-gh' }, zlLink(g.name), h('span', { text: listName(g.name) }),
      h('span', { text: l.used.length ? 'читают ' + zlWho(l) : 'не подключён' }), h('span', { class: 'grow' }), h('span', { text: plural(g.total, 'совпадение', 'совпадения', 'совпадений') }))));
    const body = g.hits.map((x) => {
      const cn = zlCross(d, g.name, x.entry);
      const note = x.k === 1 ? `входит как поддомен ${x.parent}` : cn ? h('span', { class: cn[0] === 'warn' ? 'warn-t' : null }, cn[1]) : l.kind === 'ip' ? '' : x.entry.startsWith('^') ? 'без поддоменов' : 'и поддомены';
      const host = x.entry.replace(/^\^/, '');
      return h('tr', {},
        h('td', { class: 'c-e' }, mark(x.entry)), h('td', { class: 'c-n' }, note),
        h('td', { class: 'c-act' }, h('div', { class: 'ph-acts' },
          btn('Открыть', () => go(zlHref(g.name) + '?hl=' + encodeURIComponent(host)), 'small ghost', null, { title: 'Открыть запись в её списке' }),
          l.kind === 'ip' ? null : btn('Проверить', () => checkHost(host), 'small ghost', null, { title: 'Открывается ли сайт и каким профилем он пойдёт' }),
          btn('', async () => {
            if (!await listDrop(g.name, [x.entry])) { redo(); return; }
            toast(`Убрано из ${listName(g.name)}: ${x.entry}`, { undo: () => undoLast(false) });
            redo();
          }, 'small icon ghost', 'x', { title: `Удалить ${x.entry} из ${g.name}`, 'aria-label': `Удалить ${x.entry} из ${g.name}` }))));
    });
    const more = g.total > g.hits.length ? h('tr', { class: 'ls-more' }, h('td', { colspan: '3' }, `ещё ${g.total - g.hits.length} в этом списке — `,
      h('a', { href: zlHref(g.name) + '?hl=' + encodeURIComponent(h0), text: `показать все в ${g.name}` }))) : null;
    return [head, ...body, more].filter(Boolean);
  });
  return h('section', { class: 'zy-box ph-box ls-box' },
    h('div', { class: 'zy-h' }, h('h2', { text: n ? `Найдено: ${n}` : 'Не найдено' }), h('span', { text: n ? `в ${plural(res.lists.length, 'списке', 'списках', 'списках')}` : `поиск по всем ${L.length} спискам` })),
    add,
    n ? h('div', { class: 'scroll' }, h('table', { class: 'tbl ls-ent ls-res' }, h('thead', {}, h('tr', {}, h('th', { text: 'Запись' }), h('th', { text: 'Что ловит и где ещё' }), h('th'))), h('tbody', {}, rows))) : null,
    h('div', { class: 'zy-foot' }, h('p', { class: 'sm', text: 'Ищет по всем спискам сразу: точное совпадение, домен, в который сайт входит как поддомен, и записи, где встречается набранное.' })));
}
