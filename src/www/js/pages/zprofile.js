'use strict';
// Interface: page: «Профили» in style Z — the table of all profiles in check order, the verdict and tiles of a profile.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

const ZP_LAMP = { ok: 'Работает: до профиля доходят его соединения', warn: 'Получает не всё: часть соединений забирает профиль выше', bad: 'Есть ошибки: nfqws2 может не запуститься', skip: 'Выключен: nfqws2 его пропускает' };
const zpCustom = (p) => p.source?.source === 'NFQWS_ARGS_CUSTOM';
const zpHidden = (p) => Object.values(S.state.lint?.hidden || {}).filter((x) => x.startsWith(`Профиль #${p.index}:`));
const zpList = (path) => S.state.lists.find((l) => l.path === path);
const zpName = (i) => { const q = confProf(i); return q ? `#${i} «${profName(q)}»` : '#' + i; };
const zpTakers = (i) => S.state.conf_profiles.filter((q) => q.starved?.some((s) => s.by.includes(i)));
const zpOrch = (m) => m.seq.find((x) => x.type === 'desync' && (x.fn === 'learn' || x.fn === 'circular'))?.fn;
const zpStratCount = (m) => Math.max(0, ...m.seq.filter((x) => x.type === 'desync').map((x) => Number(x.params.find((y) => y.k === 'strategy')?.v || 0)));
const zpPorts = (ports) => [ports?.tcp && 'TCP ' + ports.tcp.replace(/,/g, ', '), ports?.udp && 'UDP ' + ports.udp.replace(/,/g, ', ')].filter(Boolean);
const zpCells = (arr) => h('span', { class: 'ph-runs' }, arr.map(([k, t]) => h('i', { class: k, title: t })));
const zpTile = (lvl, label, value, sub, cells) => h('div', { class: 'dg-k' + (lvl ? ' ' + lvl : '') }, h('small', { text: label }), h('b', { text: value }), h('span', { text: sub }), zpCells(cells));
const zpOpen = (i) => btn(`Профиль #${i}`, () => go('#/settings/p' + i), 'small', 'chev');

function zpKind(p) {
  if (p.skip) return 'skip';
  if (profIssues(p).some((x) => x.level === 'error')) return 'bad';
  if (profShadowed(p)) return 'warn';
  return 'ok';
}
function zpWhere(p) {
  const s = p.source;
  if (p.builtin) return 'добавляет скрипт запуска';
  if (!s) return '';
  if (zpCustom(p)) return `свой, ${s.part}-й из ${S.state.conf_profiles.filter(zpCustom).length}`;
  return `стандартный, ${s.source}` + (s.with ? ` + ${s.with}` : '');
}
function zpStrat(p) {
  const m = parseModel(p.args), o = zpOrch(m);
  const fns = [...new Set(m.seq.filter((x) => x.type === 'desync' && x.fn !== o).map((x) => x.fn))];
  if (o) return { main: `${o}: ${plural(zpStratCount(m), 'стратегия', 'стратегии', 'стратегий')}`, sub: fns.join(', ') };
  return { main: fns.join(', ') || '—', sub: '' };
}
const zpKindsOf = (arr) => [...new Set(arr.map((x) => STARVE_KIND[x.payload] || x.payload))].join(', ');

// ---------- the page: verdict, shares, tiles, the table ----------

function zViewProfiles(main) {
  const P = S.state.conf_profiles;
  main.append(h('div', { class: 'vh' }, h('h1', { text: 'Профили' })), zpPageVerdict(P), zpPageShares(P), zpPageTiles(P), zpTable(P));
}

function zpPageVerdict(P) {
  const st = P.filter((p) => p.starved?.length);
  if (!st.length) return zCheckVerdict('ok', plural(P.length, 'профиль', 'профиля', 'профилей'), 'Все профили получают свои соединения', 'Ни один профиль не забирает соединения у профиля ниже.');
  const takers = [...new Set(st.flatMap((p) => p.starved.flatMap((s) => s.by)))];
  const all = st.flatMap((p) => p.starved);
  const kinds = zpKindsOf(all);
  const ports = [...new Set(all.map((s) => s.ports))].join(', ');
  const learnIn = st.filter((p) => zpOrch(parseModel(p.args)) === 'learn').map((p) => '#' + p.index);
  const left = [...new Set(st.map((p) => zpPorts(p.remaining).join(', ')).filter(Boolean))].join('; ');
  const nums = st.map((p) => '#' + p.index).join(' и ');
  return zCheckVerdict('warn', `${plural(st.length, 'профиль', 'профиля', 'профилей')} из ${P.length}`,
    `${kinds} на ${/[,-]/.test(ports) ? 'портах' : 'порту'} ${ports} у ${nums} забирает ${takers.map(zpName).join(', ')}`,
    `${takers.map((i) => '#' + i).join(', ')} стоит выше и ловит ${kinds} первым${all.some((s) => s.excludes) ? ', кроме сайтов из исключений' : ''}. Стратегии ${nums} для ${kinds} не срабатывают${learnIn.length ? `, обучение в ${learnIn.join(', ')} новых записей для ${kinds} не получает` : ''}.${left ? ` До них доходит только ${left}.` : ''}`,
    [...takers.map(zpOpen), zpOpen(st[0].index)]);
}

function zpPageShares(P) {
  const k = (x) => P.filter((p) => zpKind(p) === x).length;
  const proto = (p) => (p.ports?.tcp && p.ports?.udp ? 'both' : p.ports?.udp ? 'udp' : 'tcp');
  const pr = (x) => P.filter((p) => !p.builtin && proto(p) === x).length;
  const svc = P.filter((p) => p.builtin).map((p) => '#' + p.index);
  return zShares([
    { title: 'Профили', sub: plural(P.length, 'профиль', 'профиля', 'профилей'), segs: [['ok', 'работают', k('ok')], ['warn', 'получают не всё', k('warn')], ['bad', 'с ошибками', k('bad')], ['mid', 'выключены', k('skip')]] },
    { title: 'Что ловят', sub: svc.length ? `служебный ${svc.join(', ')} не в счёт` : '', segs: [['info', 'TCP', pr('tcp')], ['mid', 'UDP', pr('udp')], ['ok', 'TCP и UDP', pr('both')]] },
  ]);
}

function zpPageTiles(P) {
  const st = S.state;
  const ok = P.filter((p) => zpKind(p) === 'ok').length;
  const cu = P.filter(zpCustom);
  const used = st.lists.filter((l) => l.used.length);
  const tot = used.reduce((a, l) => a + (l.entries || 0), 0);
  const err = (st.lint?.issues || []).filter((x) => x.level === 'error').length;
  const hidden = Object.values(st.lint?.hidden || {});
  const dry = st.lint?.dry_run;
  return h('div', { class: 'dg-kpi' },
    zpTile(ok < P.length ? 'warn' : 'ok', 'Профили', String(P.length), ok === P.length ? 'все получают свои соединения' : `${ok} работают целиком, ${P.length - ok} получают не всё`,
      P.map((p) => [zpKind(p), `#${p.index} ${profName(p)}: ${ZP_LAMP[zpKind(p)].toLowerCase()}`])),
    zpTile('', 'Свои профили', `${cu.length} из ${P.length}`, 'проверяются первыми, порядок меняется',
      P.map((p) => [zpCustom(p) ? 'info' : 'skip', `#${p.index} ${profName(p)}: ${zpCustom(p) ? 'свой, порядок меняется' : p.builtin ? 'служебный, ставит скрипт запуска' : 'стандартный, порядок задаёт скрипт запуска'}`])),
    zpTile('', 'Списки в профилях', `${used.length} из ${st.lists.length}`, `${fmtNum(tot)} записей, ${st.lists.length - used.length} не подключены`,
      st.lists.map((l) => [l.used.length ? (l.entries ? 'ok' : 'warn') : 'skip', `${l.name} (${listName(l.name)}): ${plural(l.entries || 0, 'запись', 'записи', 'записей')}, ${l.used.length ? 'в профилях ' + [...new Set(l.used.map((u) => '#' + u.profile))].join(', ') : 'не подключён'}`])),
    zpTile(err ? 'bad' : 'ok', 'Замечания', err ? plural(err, 'ошибка', 'ошибки', 'ошибок') : 'нет',
      `${dry ? (dry.ok ? 'nfqws2 --dry-run пройден' : 'nfqws2 --dry-run не пройден') : 'проверки nfqws2 нет'}, ${plural(hidden.length, 'предупреждение скрыто', 'предупреждения скрыто', 'предупреждений скрыто')}`,
      [...(dry ? [[dry.ok ? 'ok' : 'bad', dry.ok ? 'Проверка nfqws2 --dry-run пройдена' : 'nfqws2 --dry-run: ' + dry.message]] : []), ...hidden.map((x) => ['skip', 'Скрыто: ' + x])]));
}

function zpListCell(p) {
  const cell = (...kids) => h('div', { class: 'pf-cell' }, kids);
  if (p.builtin) return cell(h('span', { class: 'pf-mono', text: 'сайты: exclude.list' }), h('span', { class: 'pf-sub', text: `${fmtNum(zpList(p.hostlists?.[0])?.entries || 0)} записей` }));
  const m = parseModel(p.args);
  if (!m.lists.length) return cell(h('span', { class: 'pf-sub', text: 'весь трафик на этих портах' }));
  const inc = m.lists.filter((l) => !/exclude/.test(l.opt)), exc = m.lists.filter((l) => /exclude/.test(l.opt));
  const nm = (arr) => arr.map((l) => /-domains$|-ip$/.test(l.opt) ? l.val : base(l.val).replace(/\.list$/, '')).join(', ');
  const cnt = inc.reduce((a, l) => a + (zpList(l.val)?.entries || 0), 0);
  return cell(inc.length ? [h('span', { class: 'pf-mono', text: nm(inc) }), inc.some((l) => zpList(l.val)) ? h('span', { class: 'pf-sub', text: fmtNum(cnt) + ' записей' }) : null] : h('span', { class: 'pf-sub', text: 'все, кроме исключений' }),
    exc.length ? h('span', { class: 'pf-sub', text: 'кроме: ' + nm(exc) }) : null);
}

function zpRow(p, nCustom) {
  const k = zpKind(p), s = zpStrat(p), cu = zpCustom(p);
  const tk = zpTakers(p.index);
  const open = () => go('#/settings/p' + p.index);
  const grip = cu ? h('span', { class: 'pf-grip', title: 'Перетащите, чтобы изменить порядок: одно сохранение после того, как отпустите' }, icon('grip'))
    : h('span', { class: 'pf-grip lock', title: p.builtin ? 'Порядок задаёт скрипт запуска: исключения идут после своих профилей и UDP' : 'Порядок задаёт скрипт запуска' }, icon('lock'));
  const ord = cu ? [btn('', () => moveCustom(p.source.part, p.source.part - 1, true), 'small icon ghost', 'up', { title: 'Выше', 'aria-label': 'Выше', disabled: p.source.part === 1 }),
    btn('', () => moveCustom(p.source.part, p.source.part + 1, true), 'small icon ghost', 'down', { title: 'Ниже', 'aria-label': 'Ниже', disabled: p.source.part === nCustom })] : null;
  const tr = h('tr', { class: 'pf-row-hit' + (p.skip ? ' off' : '') + (cu ? ' pf-drag' : ''), 'data-key': 'p' + p.index, 'data-part': cu ? String(p.source.part) : null,
    onclick: (e) => { if (!e.target.closest('.ph-acts, a, .pf-grip')) open(); } },
    h('td', { class: 'c-grip' }, grip),
    h('td', { class: 'c-lamp' }, h('span', { class: 'ph-lamp', title: ZP_LAMP[k] }, h('i', { class: 'zlamp ' + k }))),
    h('td', { class: 'num c-n', text: String(p.index) }),
    h('td', { class: 'c-name' }, h('div', { class: 'pf-nm' }, h('a', { href: '#/settings/p' + p.index, text: profName(p) }), h('span', { text: zpWhere(p) }))),
    h('td', { class: 'c-ports' }, h('div', { class: 'pf-cell' }, h('span', { class: 'pf-mono' }, ...(zpPorts(p.ports).length ? zpPorts(p.ports) : ['все порты']).flatMap((x, i) => i ? [h('br'), x] : [x])),
      p.l7?.length ? h('span', { class: 'pf-sub', text: p.l7.join(', ') }) : null,
      p.starved?.length ? h('span', { class: 'warn-t', text: p.starved.map((x) => `${STARVE_KIND[x.payload] || x.payload} на ${x.ports} забирает #${x.by.join(', #')}`).join('; ') }) : null)),
    h('td', { class: 'c-lists' }, zpListCell(p)),
    h('td', { class: 'c-strat' }, h('div', { class: 'pf-cell' }, h('span', { class: 'pf-mono', text: p.builtin ? 'мимо всех профилей ниже' : s.main }), s.sub ? h('span', { class: 'pf-sub', text: s.sub }) : null,
      tk.length ? h('span', { class: 'pf-sub', text: `забирает ${zpKindsOf(tk.flatMap((q) => q.starved.filter((x) => x.by.includes(p.index))))} у ${tk.map((q) => '#' + q.index).join(', ')}` }) : null)),
    h('td', { class: 'c-act' }, h('div', { class: 'ph-acts' }, ord)));
  if (cu) zpDrag(tr);
  return tr;
}

// Own profiles are dragged by the grip: the row becomes draggable only while the grip is held, so clicks and text
// selection elsewhere in the row stay as they are. One save after the drop
let zpDragPart = null;
function zpDrag(tr) {
  const rows = () => tr.parentElement?.querySelectorAll('tr.pf-drag') || [];
  tr.querySelector('.pf-grip').addEventListener('mousedown', () => { tr.draggable = true; });
  tr.addEventListener('dragstart', (e) => { zpDragPart = Number(tr.dataset.part); tr.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', tr.dataset.part); });
  tr.addEventListener('dragend', () => { zpDragPart = null; rows().forEach((t) => { t.draggable = false; t.classList.remove('dragging', 'drop-before', 'drop-after'); }); });
  tr.addEventListener('dragover', (e) => {
    if (zpDragPart === null) return;
    e.preventDefault();
    rows().forEach((t) => { if (t !== tr) t.classList.remove('drop-before', 'drop-after'); });
    const r = tr.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
    tr.classList.toggle('drop-after', after);
    tr.classList.toggle('drop-before', !after);
  });
  tr.addEventListener('drop', (e) => {
    if (zpDragPart === null) return;
    e.preventDefault();
    const t = Number(tr.dataset.part);
    let to = tr.classList.contains('drop-after') ? t + 1 : t;
    if (zpDragPart < to) to--;
    moveCustom(zpDragPart, to, true);
  });
}

function zpTable(P) {
  const nCustom = P.filter(zpCustom).length;
  return h('section', { class: 'zy-box ph-box pf-box z-fit' },
    h('div', { class: 'zy-h' }, h('h2', { text: `Порядок проверки, ${P.length}` }), h('span', { text: 'nfqws2 отдаёт соединение первому подходящему профилю сверху' })),
    h('div', { class: 'ph-tools' }, btn('Свой профиль', addCustomProfile, 'small', 'plus', { title: 'Новый профиль в конце своих' }),
      btn('Вставить чужой', pasteProfile, 'small', 'download', { title: 'Профиль из чата: разобрать, проверить у nfqws2, испытать на сайте' }), h('span', { class: 'grow' })),
    h('div', { class: 'scroll' }, h('table', { class: 'tbl pf-t pf-tbl' },
      h('thead', {}, h('tr', {}, h('th'), h('th'), h('th', { class: 'num', text: '№' }), h('th', { text: 'Профиль' }), h('th', { text: 'Порты' }), h('th', { text: 'Для кого' }), h('th', { text: 'Что делает' }), h('th'))),
      h('tbody', {}, P.map((p) => zpRow(p, nCustom))))),
    h('div', { class: 'zy-foot' }, h('p', { class: 'sm', text: 'Строку можно нажать целиком. Свои профили перетаскиваются за ⋮⋮ или переставляются стрелками; остальные стоят там, куда их ставит скрипт запуска nfqws2-keenetic.' })));
}

// ---------- a profile: way back, neighbours, verdict and tiles ----------

function zpCrumb(index) {
  const P = S.state.conf_profiles, i = P.findIndex((p) => p.index === index), prev = P[i - 1], next = P[i + 1];
  return h('div', { class: 'pf-crumb' }, h('a', { href: '#/settings' }, icon('back'), 'Профили'), h('span', { class: 'grow' }),
    prev ? btn(`#${prev.index} ${profName(prev)}`, () => go('#/settings/p' + prev.index), 'small ghost', 'back', { title: 'Предыдущий профиль в порядке проверки' }) : null,
    next ? btn(`#${next.index} ${profName(next)}`, () => go('#/settings/p' + next.index), 'small ghost', 'chev', { title: 'Следующий профиль в порядке проверки' }) : null);
}

function zpProfVerdict(p) {
  const tk = zpTakers(p.index);
  if (p.starved?.length) {
    const o = zpOrch(parseModel(p.args));
    const kinds = zpKindsOf(p.starved);
    const left = zpPorts(p.remaining).join(', ');
    return zCheckVerdict('warn', `Профиль #${p.index}, ${zpWhere(p)}`, `Профиль получает не всё: ${kinds} забирает профиль выше`,
      `${starvedText(p, S.state.conf_profiles, false)}. Там стратегии этого профиля для ${kinds} не срабатывают${o === 'learn' ? ', и обучение не получает новых записей' : ''}.${left ? ` До профиля доходит только ${left}.` : ' До профиля больше ничего не доходит.'}`,
      [...new Set(p.starved.flatMap((x) => x.by))].map(zpOpen));
  }
  if (p.skip) return zCheckVerdict('skip', `Профиль #${p.index}, ${zpWhere(p)}`, 'Профиль выключен', 'nfqws2 его пропускает: соединения идут к следующим профилям. Профиль остаётся в конфиге как есть; после «Включён» и перезапуска он снова работает.');
  const err = profIssues(p).filter((x) => x.level === 'error');
  if (err.length) return zCheckVerdict('bad', `Профиль #${p.index}, ${zpWhere(p)}`, `В профиле ${plural(err.length, 'ошибка', 'ошибки', 'ошибок')}`, 'С ошибками nfqws2 может не запуститься. Где они — ниже, у полей и шагов.');
  const hid = zpHidden(p);
  const left = zpPorts(p.remaining).join(', ');
  return zCheckVerdict('ok', `Профиль #${p.index}, ${zpWhere(p)}`, 'Профиль работает',
    (tk.length ? `Забирает ${zpKindsOf(tk.flatMap((q) => q.starved.filter((x) => x.by.includes(p.index))))} у ${tk.map((q) => zpName(q.index)).join(' и ')}: они стоят ниже, и их стратегии для этих соединений не срабатывают. Если так и задумано, ничего делать не нужно. ` : '') +
    (left ? `Доходит ${left}.` : '') + (hid.length ? ` ${plural(hid.length, 'предупреждение скрыто', 'предупреждения скрыто', 'предупреждений скрыто')}.` : ''),
    tk.map((q) => zpOpen(q.index)));
}

function zpProfTiles(p, m, issues) {
  const stPorts = new Set((p.starved || []).flatMap((x) => x.ports.split(',')));
  const by = p.starved?.[0]?.by[0];
  const ports = [...(m.tcp || []).map((x) => ['TCP', x]), ...(m.udp || []).map((x) => ['UDP', x])];
  const inc = m.lists.filter((l) => !/exclude/.test(l.opt)), exc = m.lists.filter((l) => /exclude/.test(l.opt));
  const ent = (l) => zpList(l.val)?.entries;
  const sum = inc.reduce((a, l) => a + (ent(l) || 0), 0);
  const ip = inc.length && inc.every((l) => l.opt.startsWith('ipset'));
  const steps = m.seq.filter((x) => x.type === 'desync');
  const o = zpOrch(m);
  const hid = zpHidden(p);
  const dry = S.state.lint?.dry_run;
  return h('div', { class: 'dg-kpi' },
    zpTile(stPorts.size ? 'warn' : '', 'Порты', [m.tcp && m.tcp.length + ' TCP', m.udp && m.udp.length + ' UDP'].filter(Boolean).join(', ') || 'все',
      stPorts.size ? `${[...stPorts].join(', ')} для ${zpKindsOf(p.starved)} забирает #${p.starved[0].by.join(', #')}` : 'все доходят до профиля',
      ports.map(([pr, x]) => [stPorts.has(x) ? 'warn' : 'ok', `${pr} ${x}: ${stPorts.has(x) ? `${zpKindsOf(p.starved)} забирает ${zpName(by)}, остальное доходит` : 'доходит до профиля'}`])),
    zpTile('', 'Для кого', inc.length ? plural(inc.length, ip ? 'IP-список' : 'список', ip ? 'IP-списка' : 'списка', ip ? 'IP-списков' : 'списков') : 'весь трафик',
      (inc.length ? `${fmtNum(sum)} ${ip ? 'адресов' : 'записей'}` : 'на этих портах') + (exc.length ? `, кроме ${plural(exc.length, 'списка', 'списков', 'списков')}` : ''),
      m.lists.length ? m.lists.map((l) => [/exclude/.test(l.opt) ? 'skip' : ent(l) ? 'ok' : 'warn', `${LIST_ROLE[l.opt]}: ${/-domains$|-ip$/.test(l.opt) ? l.val : `${base(l.val)} (${listName(base(l.val))}), ${plural(ent(l) || 0, 'запись', 'записи', 'записей')}`}`]) : [['ok', 'Списков нет: профиль берёт всё на своих портах']]),
    zpTile('', 'Что делает', o ? `${o}, ${plural(zpStratCount(m), 'стратегия', 'стратегии', 'стратегий')}` : plural(steps.length, 'шаг', 'шага', 'шагов'),
      [...new Set(steps.filter((x) => x.fn !== o).map((x) => x.fn))].join(', '),
      steps.map((x) => [x.fn === o ? 'skip' : 'info', `${x.fn}${x.params.length ? ':' + x.params.map((y) => (y.v === null ? y.k : `${y.k}=${y.v}`)).join(':') : ''}`])),
    zpTile(issues.some((x) => x.level === 'error') ? 'bad' : '', 'Замечания', issues.length ? String(issues.length) : 'нет',
      hid.length ? plural(hid.length, 'предупреждение скрыто', 'предупреждения скрыто', 'предупреждений скрыто') : dry ? (dry.ok ? 'nfqws2 --dry-run пройден' : 'nfqws2 --dry-run не пройден') : 'проверки nfqws2 нет',
      [...(dry ? [[dry.ok ? 'ok' : 'bad', dry.ok ? 'Проверка nfqws2 --dry-run пройдена' : 'nfqws2 --dry-run: ' + dry.message]] : []), ...issues.map((x) => [x.level === 'error' ? 'bad' : 'warn', x.msg]), ...hid.map((x) => ['skip', 'Скрыто: ' + x.replace(/^Профиль #\d+: /, '')])]));
}

// Step parameters by meaning, so the eye finds a place among the steps: where to cut, what goes into the fake,
// how DPI is fooled, how many times. Colours of the MikroDash palette; red is left for errors
const zpRole = (k) => /^(pos|seqovl|midhost)$/.test(k) ? 'cut'
  : /^(blob|host|sni|tls_mod|seqovl_pattern|pattern)$/.test(k) ? 'fake'
    : /^(tcp_|ip_|ip6_|ip4_)|^(badsum|autottl|ttl|md5)$/.test(k) ? 'fool'
      : /^(repeats|strategy|fails|time|retrans|nld)$/.test(k) ? 'num' : 'other';
const zpFam = (fn) => /^(fake|fakedsplit|fakeddisorder|hostfakesplit|syndata)$/.test(fn) ? 'fake'
  : /^(multisplit|multidisorder|split|disorder)$/.test(fn) ? 'cut'
    : /^(learn|circular)$/.test(fn) ? 'orch' : 'other';
const ZP_ROLES = [['cut', 'где резать', 'pos, seqovl, midhost'], ['fake', 'что в фейке', 'blob, host, tls_mod, seqovl_pattern'], ['fool', 'обман DPI', 'tcp_md5, tcp_ts, tcp_seq, badsum, ttl'], ['num', 'сколько', 'repeats, strategy, fails, time']];
const zpLegend = () => h('div', { class: 'pf-lg' }, ZP_ROLES.map(([r, t, ex]) => h('span', { 'data-role': r, title: ex }, h('i'), t)));
