'use strict';
// Interface: page: bypass per device.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ---------- Devices ----------
// Who in the home network goes through nfqws2. A device is known by MAC; every listed device keeps its own
// switch, and «new devices» decides only for the ones the router has not seen yet. OpenWrt only: on Keenetic
// the firmware access policy does the same.
// Redraw the same page with fresh data and stay where the user was (route() scrolls to the top for page changes)
async function rerouteHere() {
  const y = window.scrollY;
  await route(true);
  window.scrollTo(0, y);
}

function ipParts(ip) {
  return ip.includes(':') ? ip.split(':').flatMap((p, i, a) => i < a.length - 1 ? [p + ':', h('wbr', {})] : [p]) : [ip];
}
function ipKey(ip) {
  if (!ip) return '2';
  ip = ip.split('%')[0].toLowerCase();
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
  if (!ip.includes(':')) return v4.test(ip) ? '0' + ip.split('.').map((n) => n.padStart(3, '0')).join('.') : '2';
  const t = ip.match(/:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (t) { const o = t[1].split('.').map(Number); ip = ip.slice(0, -t[1].length) + ((o[0] << 8) | o[1]).toString(16) + ':' + ((o[2] << 8) | o[3]).toString(16); }
  const [l, r] = ip.split('::');
  const a = l ? l.split(':') : [], b = r ? r.split(':') : [];
  const g = r === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return '1' + g.map((x) => x.padStart(4, '0')).join(':');
}
function ipCmp(a, b) {
  const x = ipKey(a), y = ipKey(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

function offloadState(o) {
  if (!o) return null;
  const k = plural(o.n - 1, 'пакет', 'пакета', 'пакетов');
  const offRow = (label) => [['ok', label, 'выключена'], ['ok', 'Обход для устройств', 'разгрузка ему не мешает']];
  const nowRow = o.sw ? (o.hw ? 'программная и аппаратная, включены в межсетевом экране' : 'программная, включена в межсетевом экране') : 'выключена';
  const broken = ['error', 'Обход для устройств', 'не работает: соединения уходят в ускорение раньше, чем nfqws2 получает их первые пакеты'];
  const router = ['info', 'Самого роутера', 'обход работает: его соединения разгрузка не трогает'];
  if (o.fw === 'keenetic') {
    if (!o.sw && !o.hw) return { rows: [['ok', 'Ускорение Keenetic', 'выключено'], ['ok', 'Обход для устройств', 'ускорение ему не мешает']], sum: 'Ускорение Keenetic выключено — делать ничего не нужно.' };
    const what = o.sw && o.hw ? 'программное и аппаратное (PPE) включены' : o.sw ? 'программное (PPE) включено' : 'аппаратное (PPE) включено';
    return { rows: [['info', 'Ускорение Keenetic', what], ['info', 'Обход для устройств', 'не проверено, мешает ли ему PPE']],
      head: ['На Keenetic пока не проверено', 'Если сайты открываются с самого роутера, а с телефонов и компьютеров нет, пришлите «Отчёт для помощи»: проверка с ускорением Keenetic ещё впереди.'] };
  }
  if (!o.fw) return { rows: [['info', 'Разгрузка потоков', 'проверяется только на OpenWrt']], sum: 'На этом роутере интерфейс разгрузку не проверяет.' };
  const head = offloadWarning(o);
  const waits = o.mode === '1' && !o.ours;
  if (head && head.level === 'warning') {
    return { rows: [['info', 'Разгрузка потоков', nowRow], ['warning', 'Обход для устройств', 'не проверено']], head: [head.title, head.text], short: 'не проверено', sub: 'проверьте обход', unsure: true,
      act: o.mode === '1' ? 'off' : null, after: o.mode === '1' ? 'Уберёт только правило интерфейса, остальные настройки не изменятся.' : null };
  }
  if ((o.ours || waits) && !o.sw) {
    return { rows: [...offRow('Разгрузка потоков'), ['info', 'Правило интерфейса', 'стоит, но без разгрузки оно не нужно']], sum: 'Разгрузка потоков выключена — правило интерфейса можно убрать.', short: 'с правилом',
      act: 'off', extra: o.hw_off_by_us ? 'hw_restore' : null, after: 'Уберёт правило интерфейса. Если снова включить разгрузку, обход для устройств перестанет работать, пока правило не поставлено опять.' };
  }
  if (o.hw_off_by_us && !o.sw) {
    const was = o.hw_off_by_us.hw ? 'программная и аппаратная' : 'программная';
    return { rows: [['ok', 'Разгрузка потоков', `выключена интерфейсом ${fmtDate(o.hw_off_by_us.at)}; была ${was}`], ['ok', 'Обход для устройств', 'работает']],
      head: ['Разгрузка выключена', 'Обход для устройств работает. Интерфейс помнит, какая разгрузка была включена.'], short: 'выключена интерфейсом',
      act: 'hw_restore', after: `Включит ${o.hw_off_by_us.hw ? 'программную и аппаратную' : 'программную'} разгрузку обратно. Обход для устройств снова перестанет работать.` };
  }
  if (o.ours && !o.acct) {
    return { rows: [['info', 'Разгрузка потоков', nowRow], ['ok', 'Обход для устройств', 'работает'], ['warning', 'Ускорение', 'не работает: в системе выключен учёт трафика соединений (nf_conntrack_acct = 0), и правило не видит, сколько пакетов прошло']],
      head: ['Обход работает, ускорения нет', 'Правило интерфейса стоит, но без учёта трафика соединений оно не отпускает соединения в ускорение. Включить учёт: sysctl -w net.netfilter.nf_conntrack_acct=1.'], short: 'с правилом', sub: 'обход работает, ускорения нет', act: 'off' };
  }
  if (o.ours) {
    return { rows: [['info', 'Разгрузка потоков', nowRow], ['ok', 'Обход для устройств', `работает: первые ${k} каждого соединения идут через nfqws2, дальше — ускорение`], ['ok', 'Правило интерфейса', o.since ? `стоит с ${fmtDate(o.since)}` : 'стоит']],
      head: ['Обход и ускорение работают вместе', `Первые ${k} каждого соединения идут через nfqws2, остальные ускоряются.${o.hw ? ' Аппаратную разгрузку сам интерфейс проверить не может: если сайт с телефона не открывается, выключите разгрузку.' : ''}`], short: 'с правилом',
      act: 'off', extra: o.hw ? 'hw_disable' : null, after: '«Вернуть как было» уберёт правило интерфейса. Разгрузка останется включённой, и обход для устройств снова перестанет работать.' };
  }
  if (!o.sw) return { rows: offRow('Разгрузка потоков'), sum: 'Разгрузка потоков выключена — делать ничего не нужно.' };
  if (o.fw === 'fw3') {
    return { rows: [['info', 'Разгрузка потоков', 'программная, включена в межсетевом экране (firewall3)'], broken], short: 'мешает обходу',
      head: [OFFLOAD_TITLE, 'На этой версии OpenWrt (firewall3) интерфейс не умеет ставить своё правило. Выключите разгрузку сами: LuCI → «Сеть» → «Межсетевой экран» → снять «Программная разгрузка потоков».'] };
  }
  if (waits) {
    return { rows: [['info', 'Разгрузка потоков', nowRow], broken, ['warning', 'Правило интерфейса', 'включено, но ещё не действует: ждёт работающего nfqws2'], router], waits,
      head: ['Правило ещё не действует', 'Оно начнёт работать само, когда nfqws2 запустится и поставит свои правила. До этого обход для устройств не работает.'], short: 'мешает обходу',
      act: 'off', extra: 'hw_disable', after: '«Вернуть как было» уберёт правило интерфейса, разгрузка останется включённой.' };
  }
  const text = `${o.hw ? 'Включены программная и аппаратная разгрузка' : 'Включена программная разгрузка'} потоков: nfqws2 получает от соединений телефонов и компьютеров только служебные пакеты, без имени сайта. Проверки самого роутера при этом проходят, поэтому кажется, что всё работает.`;
  const after = 'Интерфейс добавит в межсетевой экран одно правило: первые пакеты каждого соединения идут через nfqws2, остальные ускоряются как сейчас. Настройки разгрузки не меняются. Перед этим спросит подтверждение; убрать правило — «Вернуть как было».';
  return { rows: [['info', 'Разгрузка потоков', nowRow], broken, router],
    head: [OFFLOAD_TITLE, text], short: 'мешает обходу', act: 'on', extra: 'hw_disable',
    after: after + (o.hw ? ' Аппаратную разгрузку сам интерфейс проверить не может: после включения откройте сайт с телефона, и если он не открывается, выключите разгрузку.' : '') };
}

function offloadAct(o, x, key = x.act, plain = false) {
  const ACTS = {
    on: ['Ускорять после первых пакетов', 'primary', 'bolt', 'offload_on', 'Добавить правило в межсетевой экран?\n\nПервые пакеты каждого соединения пойдут через nfqws2, остальные ускоряются как сейчас. Настройки разгрузки не меняются.'],
    off: ['Вернуть как было', '', 'undo', 'offload_off', 'Убрать правило интерфейса?\n\n' + (o.sw ? 'Разгрузка останется включённой, и обход для устройств снова перестанет работать.' : 'Настройки разгрузки не изменятся.')],
    hw_disable: ['Выключить разгрузку', 'primary', 'power', 'offload_hw_disable', 'Выключить разгрузку потоков?\n\nИнтерфейс запомнит прежние настройки, «Вернуть разгрузку» включит их обратно. Без разгрузки роутер нагружается сильнее на быстрых загрузках. Межсетевой экран перезапустится.'],
    hw_restore: ['Вернуть разгрузку', '', 'undo', 'offload_hw_restore', 'Вернуть разгрузку потоков?\n\n' + (o.mode === '1' ? '' : 'Обход для устройств снова перестанет работать. ') + 'Межсетевой экран перезапустится.'],
  };
  let act = null;
  if (key) {
    const [label, cls0, ic, cmd, q] = ACTS[key];
    const cls = plain ? '' : cls0;
    act = btn(label, async () => {
      if (act.disabled || dirtyStop() || !await ask(q, label, cls || 'primary', ic)) return;
      act.disabled = true;
      const r = await guarded(() => api(cmd, { mode: o.mode }));
      act.disabled = false;
      if (!r) return;
      loadState().catch(() => {});
      rerouteHere();
    }, cls, ic);
  }
  return act;
}

function offloadPanel(o) {
  const x = offloadState(o);
  if (!x) return null;
  const acts = [offloadAct(o, x), x.extra && offloadAct(o, x, x.extra, true)].filter(Boolean);
  return panel('Ускорение потоков', newTag('dev:offload'),
    h('ul', { class: 'vc-checks' }, x.rows.map(([l, t, r]) => h('li', {}, levelIcon(l), h('b', { text: t }), h('span', { class: 'r sm', text: r })))),
    x.head ? h('p', { class: 'sm' }, h('b', { text: x.head[0] + '.' }), ' ' + x.head[1]) : h('p', { class: 'sm' }, h('b', { text: x.sum })),
    acts.length ? h('div', { class: 'vc-act' }, ...acts) : null,
    x.after ? h('p', { class: 'sm muted', text: x.after }) : null);
}

async function viewDevices(main) {
  const data = await api('devices_get');
  if (getLook().variant === 'z') return zViewDevices(main, data);
  main.append(h('div', { class: 'vh' }, h('h1', { text: 'Устройства' })));
  if (data.keenetic) {
    // what the page is for comes first, as on OpenWrt: the how-to alone left the question «what is this page for?» (NFQ-L247)
    main.append(h('p', { class: 'muted dev-lead', text: 'Кто в домашней сети идёт через nfqws2, а кто напрямую, мимо него. На Keenetic это выбирается не здесь, а в самой прошивке — как, написано ниже.' }));
    const op = offloadPanel(data.offload);
    if (op) main.append(op);
    main.append(panel(null, null,
      h('p', { text: 'На Keenetic устройства выбираются в самой прошивке — политикой доступа. Создайте политику в веб-интерфейсе Keenetic, добавьте в неё нужные устройства и впишите её имя в конфиг nfqws2 (POLICY_NAME). Можно и наоборот: обходить всех, кроме устройств политики (POLICY_EXCLUDE=1).' }),
      h('p', { class: 'sm muted', text: 'Проверки самого роутера (мониторинг, «Проверить сайт») интерфейс и тогда пропускает через nfqws2.' }),
      h('div', { class: 'row' }, btn('Конфиг целиком', () => go('#/settings/raw'), 'small'))));
    return;
  }
  let newOn = data.new_on;
  const items = data.items.map((x) => ({ ...x }));
  const snap = () => JSON.stringify([newOn, items.map((x) => [x.mac, x.on, x.name])]);
  let orig = snap();
  const bar = h('div', { class: 'savebar', hidden: true });
  const tbody = h('tbody');
  const cnt = h('span', { class: 'dev-cnt' });
  const sync = () => {
    const now = snap();
    setDirty(now !== orig);
    bar.hidden = now === orig;
    const on = items.filter((x) => x.on).length;
    cnt.replaceChildren('С обходом ', h('b', { text: String(on) }), ' из ', h('b', { text: String(items.length) }));
  };
  const toggle = (on, label, onchange) => {
    const tip = (v) => v ? 'Обход включён, нажмите, чтобы выключить' : 'Обход выключен, нажмите, чтобы включить';
    const b = h('button', { class: 'sw', type: 'button', role: 'switch', 'aria-checked': String(on), 'aria-label': label, title: tip(on),
      onclick: () => { const v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(v)); b.title = tip(v); onchange(v); } });
    return b;
  };
  // sorting by a column header; the choice is a per-browser convenience
  const SORT_KEY = 'nfqws-ui-dev-sort';
  let sort = { key: 'name', dir: 1 };
  try { sort = { ...sort, ...JSON.parse(localStorage.getItem(SORT_KEY) || '{}') }; } catch { /* no storage */ }
  const label = (x) => (x.name || x.mac).toLowerCase();
  const CMP = {
    name: (a, b) => label(a).localeCompare(label(b), 'ru'),
    mac: (a, b) => a.mac.localeCompare(b.mac),
    ip: (a, b) => ipCmp(a.ip, b.ip),
    online: (a, b) => b.online - a.online,
    on: (a, b) => b.on - a.on,
  };
  const sorted = () => [...items].sort((a, b) => sort.dir * (CMP[sort.key] || CMP.name)(a, b) || CMP.name(a, b));
  const heads = [['name', 'Устройство', ''], ['mac', 'MAC', 'hide-narrow'], ['ip', 'Адрес', 'hide-narrow'], ['online', 'Сейчас', 'hide-narrow'], ['on', 'Обход', '']];
  const thead = h('thead');
  const drawHead = () => thead.replaceChildren(h('tr', {}, heads.map(([k, t, cls]) => h('th', { class: cls, 'aria-sort': sort.key === k ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none' },
    h('button', { class: 'th-sort', type: 'button', title: 'Сортировать по столбцу «' + t + '»', onclick: () => {
      sort = { key: k, dir: sort.key === k ? -sort.dir : 1 };
      try { localStorage.setItem(SORT_KEY, JSON.stringify(sort)); } catch { /* no storage */ }
      drawHead(); draw();
    } }, t, sort.key === k ? icon(sort.dir > 0 ? 'up' : 'down') : null)))));
  const draw = () => {
    const gone = items.some((x) => x.manual || !x.online);
    tbody.replaceChildren(...sorted().map((x) => {
      const tr = h('tr', { class: x.on ? '' : 'off' },
        h('td', {}, h('div', { class: 'dev-name' }, h('span', { class: 'dev-dot' + (x.online ? '' : ' gone'), title: x.online ? 'в сети' : 'сейчас не в сети' }),
          h('span', { class: 'dev-n', text: x.name || x.mac, title: x.name || x.mac }), x.manual ? h('span', { class: 'dev-tag', text: 'вписан вручную' }) : null)),
        h('td', { class: 'mono sm hide-narrow', text: x.mac }),
        h('td', { class: 'mono sm hide-narrow ' + (x.ip ? '' : 'muted') + (x.ip?.includes(':') ? ' ip6' : '') }, ...ipParts(x.ip || '—')),
        h('td', { class: 'sm muted hide-narrow', text: x.online ? 'в сети' : 'нет' }),
        // the remove button keeps its place empty in other rows, so the switches stay in one column
        h('td', {}, h('div', { class: 'dev-act' }, toggle(x.on, 'Обход для ' + (x.name || x.mac), (v) => { x.on = v; tr.classList.toggle('off', !v); sync(); }),
          // any device not online now can be forgotten (phones change MACs; the list must not only grow);
          // it comes back on its own when it shows up again
          x.manual || !x.online ? btn('', () => { items.splice(items.indexOf(x), 1); draw(); sync(); }, 'small ghost icon slot', 'x', { title: x.manual ? 'Убрать из списка' : 'Забыть: устройство снова появится в списке, когда будет в сети', 'aria-label': 'Убрать ' + x.mac }) : gone ? h('span', { class: 'slot' }) : null)));
      return tr;
    }));
  };
  const mac = h('input', { class: 'input mono grow', placeholder: 'MAC, например 3c:22:fb:00:10:9e', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'MAC-адрес' });
  const add = () => {
    const v = mac.value.trim().toLowerCase().replace(/-/g, ':');
    if (!/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(v)) { toast('Не похоже на MAC-адрес: шесть пар цифр 0–9 и букв a–f через двоеточие', { err: true }); return; }
    if (items.some((x) => x.mac === v)) { toast('Это устройство уже в списке'); return; }
    items.push({ mac: v, name: '', ip: '', online: false, on: newOn, manual: true });
    mac.value = '';
    draw(); sync();
  };
  const idle = data.active ? null : notice('tip', 'Сейчас обход действует для всей сети', 'Выключите обход у устройства, чтобы оно ходило напрямую, мимо nfqws2.');
  const save = once({}, async () => {
    const list = Object.fromEntries(items.map((x) => [x.mac, { on: x.on, name: x.name, manual: x.manual }]));
    const sent = snap();
    const r = await guarded(() => api('devices_set', { new_on: newOn, list }));
    if (!r) return;
    orig = sent;
    const here = bar.isConnected;
    if (here) sync();
    if (r.active) idle?.remove();
    if (!r.active || r.ok !== false) backBtn.closest('.notice')?.remove();
    toast((r.ok === false ? 'Сохранено, но правила поставить не удалось — подробности в «Отчёте для помощи»' : 'Сохранено. Новые соединения пойдут по-новому, уже открытые — как шли') + (here ? dirtyLeft() : ''));
    rerouteHere();
  });
  const backBtn = btn('Вернуть', async () => {
    const now = await guarded(() => api('devices_get'));
    if (!now) return;
    if (!S.dirty) rerouteHere();
    else if (now.ok !== false) backBtn.closest('.notice')?.remove();
  }, 'small', 'undo');
  bar.append(h('span', { text: 'Изменён выбор устройств' }), btn('Отменить', () => { setDirty(false); rerouteHere(); }, 'ghost'), btn('Сохранить', save, 'primary'));
  drawHead(); draw(); sync();
  main.append(
    h('p', { class: 'muted dev-lead', text: 'Кто в домашней сети идёт через nfqws2. Устройство узнаётся по MAC-адресу, поэтому смена его IP ничего не ломает. Проверки самого роутера всегда идут через nfqws2.' }),
    offloadPanel(data.offload),
    data.active && data.ok === false && data.running ? notice('warn', 'Выбор устройств сейчас не действует', 'Правила не стоят — все устройства идут через nfqws2. Обычно так бывает, если nfqws2 перезапустили не из интерфейса; правила вернутся сами в течение 10 минут.',
      backBtn) : null,
    idle,
    panel(null, null, h('div', { class: 'row' },
      h('label', { class: 'swl' }, toggle(newOn, 'Новые устройства — с обходом', (v) => { newOn = v; sync(); }), 'Новые устройства — с обходом'),
      h('span', { class: 'grow' }), cnt),
      h('p', { class: 'sm muted', text: 'Касается только устройств, которых ещё нет в списке ниже: у каждого из списка свой переключатель.' })),
    panel(null, null,
      items.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl devs' }, thead, tbody)) : h('p', { class: 'muted', text: 'Роутер пока не видит устройств: нет аренд DHCP и соседей в сети. Устройство можно вписать по MAC.' }),
      h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); add(); } }, mac, h('button', { class: 'btn small', type: 'submit' }, icon('plus'), h('btn-l', {}, 'Добавить вручную')))),
    bar);
}

const ZD_LVL = { error: 'bad', warning: 'warn', info: 'info', ok: 'ok' };
const zdLamp = (k, t) => h('span', { class: 'ph-lamp', title: t }, h('i', { class: 'zlamp ' + k }));
const zdCells = (arr) => h('span', { class: 'ph-runs' }, arr.map(([k, t]) => h('i', { class: k, title: t })));
const zdSw = (on, label, onclick) => h('button', { class: 'sw', type: 'button', role: 'switch', 'aria-checked': String(on), 'aria-label': label, onclick });

function zdOff(o) {
  const x = offloadState(o);
  if (!x) return null;
  const kee = o.fw === 'keenetic';
  const lv = x.rows.some(([l]) => l === 'error') ? 'bad' : x.rows.some(([l]) => l === 'warning') ? 'warn' : kee && (o.sw || o.hw) ? 'info' : 'ok';
  const short = x.short || (kee ? (o.sw || o.hw ? 'PPE включено' : 'выключено') : !o.fw ? 'не проверяется' : 'выключена');
  const plainOff = o.fw && !kee && !o.sw && !x.act;
  const text = plainOff && !x.head ? 'Разгрузка выключена: все пакеты идут обычным путём, и обход для устройств работает. Если её включат в LuCI, здесь появится предупреждение и способ вернуть обход.'
    : x.head ? x.head[0] + '. ' + x.head[1] : x.sum;
  const sub = x.sub || (lv === 'bad' ? 'обход для устройств не работает' : lv === 'ok' ? 'обходу не мешает' : 'не проверено');
  return { x, lv, short, text, sub, kee };
}

function zdOffCard(o, z) {
  const extra = z.x.extra ? offloadAct(o, z.x, z.x.extra, true) : null;
  const acts = [offloadAct(o, z.x), extra].filter(Boolean);
  acts.forEach((b) => b.classList.add('small'));
  const host = location.hostname.includes(':') ? '[' + location.hostname + ']' : location.hostname;
  const after = z.x.act === 'on' && extra ? `«Ускорять после первых пакетов»: ${z.x.after} «Выключить разгрузку» уберёт ускорение совсем и запомнит прежнюю настройку.` : z.x.after;
  const luci = !z.kee && o.luci ? linkBtn(`http://${host}/cgi-bin/luci/admin/network/firewall`, 'Открыть в LuCI', { target: '_blank', rel: 'noopener' }) : null;
  const what = z.kee
    ? 'Ускорение Keenetic (PPE) пересылает уже установленные соединения мимо обычной обработки пакетов. nfqws2 работает в этой обработке, поэтому может не увидеть имя сайта.'
    : 'Разгрузка потоков — настройка межсетевого экрана OpenWrt. Уже установленные соединения роутер пересылает напрямую, мимо обычной обработки пакетов: так быстрее и меньше грузится процессор. nfqws2 работает как раз в этой обработке и успевает увидеть только первые служебные пакеты, а имя сайта идёт позже.';
  return h('section', { class: 'zy-box', id: 'dv-off' },
    h('div', { class: 'zy-h' }, h('h2', { text: 'Ускорение потоков' }), newTag('dev:offload'), h('span', { text: z.short })),
    h('div', { class: 'dv-x' }, h('p', { class: 'muted', text: what })),
    h('div', { class: 'dv-rows' }, z.x.rows.map(([l, t, r]) => h('div', { class: 'dv-row' }, zdLamp(ZD_LVL[l] || 'info', t), h('div', {}, h('b', { text: t }), h('span', { text: r }))))),
    h('div', { class: 'dv-x dv-x-top' }, h('p', { text: z.text }), after ? h('p', { class: 'muted', text: after }) : null,
      luci ? h('p', { class: 'dv-where', text: 'Меняется здесь или в LuCI: «Сеть» → «Межсетевой экран» → «Программная разгрузка потоков».' }) : null),
    acts.length || luci ? h('div', { class: 'zy-foot dv-off-act' }, ...acts, luci) : null);
}

function zViewDevices(main, data) {
  const head = h('div', { class: 'vh' }, h('h1', { text: 'Устройства' }));
  const o = data.offload || {};
  const z = zdOff(data.offload);
  const toOff = () => {
    const c = document.getElementById('dv-off'), m = document.querySelector('main'), t = document.querySelector('header.top');
    if (!c) return;
    const own = m && /(auto|scroll)/.test(getComputedStyle(m).overflowY) && m.scrollHeight > m.clientHeight;
    const over = !own && t && ['sticky', 'fixed'].includes(getComputedStyle(t).position) ? Math.ceil(t.getBoundingClientRect().height) : 0;
    c.style.scrollMarginTop = over + 16 + 'px';
    c.scrollIntoView({ block: 'start' });
  };
  const offTile = () => z && h('button', { type: 'button', class: 'dg-k zc-f' + (z.lv === 'bad' ? ' bad' : z.x.unsure ? ' warn' : ''), title: 'Перейти к блоку «Ускорение потоков»', onclick: toOff },
    h('small', { text: 'Ускорение потоков' }), h('b', { text: z.short }), h('span', { text: z.sub }),
    zdCells(z.x.rows.map(([l, t, r]) => [ZD_LVL[l] === 'warn' ? 'bad' : ZD_LVL[l] || 'info', `${t}: ${r}`])));
  const offFix = () => z && z.lv === 'bad' ? z.x.waits ? btn('К ускорению', toOff) : offloadAct(o, z.x) : null;
  if (data.keenetic) {
    main.append(head,
      zCheckVerdict('info', 'выбор в прошивке Keenetic', 'Устройства выбираются политикой доступа Keenetic',
        'Кто идёт через nfqws2, а кто напрямую, задаётся в самой прошивке: политикой доступа и её именем в конфиге nfqws2. Проверки самого роутера интерфейс всё равно пропускает через nfqws2.',
        [btn('Конфиг целиком', () => go('#/settings/raw'))]),
      h('div', { class: 'dv-wide' },
        h('div', { class: 'dv-cards' }, h('section', { class: 'zy-box' },
          h('div', { class: 'zy-h' }, h('h2', { text: 'Как выбрать устройства на Keenetic' })),
          h('div', { class: 'dv-x' },
            h('p', { text: 'Создайте политику доступа в веб-интерфейсе Keenetic, добавьте в неё нужные устройства и впишите её имя в конфиг nfqws2 (POLICY_NAME). Можно и наоборот: обходить всех, кроме устройств политики (POLICY_EXCLUDE=1).' }),
            h('p', { class: 'muted', text: 'Проверки самого роутера (мониторинг, «Проверить сайт») интерфейс и тогда пропускает через nfqws2.' })),
          h('div', { class: 'zy-foot' }, btn('Конфиг целиком', () => go('#/settings/raw'), 'small')))),
        h('div', { class: 'dv-cards' }, z ? zdOffCard(o, z) : null)));
    return;
  }
  let newOn = data.new_on;
  const items = data.items.map((x) => ({ ...x }));
  const was = new Map(data.items.map((x) => [x.mac, x.on]));
  const orig = JSON.stringify([newOn, items.map((x) => [x.mac, x.on, x.name])]);
  const SORT_KEY = 'nfqws-ui-dev-sort';
  let sort = { key: 'name', dir: 1 };
  try { sort = { ...sort, ...JSON.parse(localStorage.getItem(SORT_KEY) || '{}') }; } catch { /* no storage */ }
  let q = '', filt = 'all';
  const label = (x) => x.name || x.mac;
  const CMP = {
    name: (a, b) => label(a).toLowerCase().localeCompare(label(b).toLowerCase(), 'ru'),
    mac: (a, b) => a.mac.localeCompare(b.mac),
    ip: (a, b) => ipCmp(a.ip, b.ip),
    online: (a, b) => b.online - a.online,
    on: (a, b) => b.on - a.on,
  };
  const sorted = (arr) => [...arr].sort((a, b) => sort.dir * (CMP[sort.key] || CMP.name)(a, b) || CMP.name(a, b));
  const shown = () => {
    const s = q.trim().toLowerCase();
    return items.filter((x) => (!s || [x.name, x.mac, x.ip].some((v) => (v || '').toLowerCase().includes(s)))
      && (filt === 'all' || (filt === 'on' && x.on) || (filt === 'off' && !x.on) || (filt === 'online' && x.online)));
  };
  const wasOn = (x) => (was.has(x.mac) ? was.get(x.mac) : x.on);
  const changed = () => items.filter((x) => was.has(x.mac) && was.get(x.mac) !== x.on).length
    + data.items.filter((x) => !items.some((i) => i.mac === x.mac)).length + items.filter((x) => !was.has(x.mac)).length + (newOn !== data.new_on ? 1 : 0);

  const top = h('div', { class: 'dv-top' });
  const drawTop = () => {
    const on = items.filter((x) => x.on).length, n = items.length, onl = items.filter((x) => x.online);
    let vd;
    if (!n) vd = zCheckVerdict('info', 'устройств нет', 'Роутер пока не видит устройств', 'Нет аренд DHCP и соседей в сети. Устройство появится здесь, как только подключится. Можно вписать его по MAC вручную.');
    else if (data.active && data.ok === false && data.running) {
      vd = zCheckVerdict('warn', 'выбор не действует', 'Правила выбора не стоят: все устройства идут через nfqws2',
        'Обычно так бывает, если nfqws2 перезапустили не из интерфейса: правила вернутся сами в течение 10 минут. Или нажмите «Вернуть».',
        [btn('Вернуть', async () => {
          const now = await guarded(() => api('devices_get'));
          if (!now) return;
          if (!S.dirty) return rerouteHere();
          Object.assign(data, { active: now.active, ok: now.ok, running: now.running });
          drawTop();
        }, '', 'undo')]);
    } else if (z && z.lv === 'bad') {
      vd = zCheckVerdict('bad', 'обход для устройств не работает', 'Разгрузка потоков забирает соединения раньше nfqws2',
        `${data.active ? `Выбор устройств стоит (${on} из ${n} с обходом), но телефоны` : 'Телефоны'} и компьютеры nfqws2 почти не видит. Работает только обход самого роутера.`, [offFix()].filter(Boolean));
    } else if (z && z.x.unsure) {
      vd = zCheckVerdict('warn', 'ускорение потоков', z.x.head[0], z.x.head[1], [btn('К ускорению', toOff)]);
    } else if (!data.active) {
      vd = zCheckVerdict('ok', 'выбор не задан', 'Сейчас обход действует для всей сети', 'Выключите обход у устройства, чтобы оно ходило напрямую, мимо nfqws2. Устройство узнаётся по MAC, смена его адреса ничего не ломает.');
    } else {
      vd = zCheckVerdict('ok', 'выбор действует', `${plural(on, 'устройство идёт', 'устройства идут', 'устройств идут')} через nfqws2, ${n - on} — напрямую`,
        `Новые устройства — ${newOn ? 'с обходом' : 'напрямую'}.${z ? ` Разгрузка потоков ${z.short}${z.lv === 'ok' ? ', обходу не мешает' : ''}.` : ''} Устройство узнаётся по MAC, смена его адреса ничего не ломает.`);
    }
    const all = sorted(items);
    top.replaceChildren(vd, h('div', { class: 'dg-kpi' },
      h('div', { class: 'dg-k' }, h('small', { text: 'С обходом' }), h('b', { text: `${on} из ${n}` }), h('span', { text: `напрямую ${n - on}` }),
        zdCells(all.map((x) => [x.on ? 'ok' : 'skip', `${label(x)}: ${x.on ? 'через nfqws2' : 'напрямую'}`]))),
      h('div', { class: 'dg-k' }, h('small', { text: 'Сейчас в сети' }), h('b', { text: String(onl.length) }), h('span', { text: `не в сети ${n - onl.length}` }),
        zdCells(all.map((x) => [x.online ? 'info' : 'skip', `${label(x)}: ${x.online ? 'в сети' : 'нет в сети'}`]))),
      h('div', { class: 'dg-k' }, h('small', { text: 'Новые устройства' }), h('b', { text: newOn ? 'с обходом' : 'напрямую' }), h('span', { text: 'для тех, кого ещё нет в списке' }),
        zdCells([[newOn ? 'ok' : 'skip', newOn ? 'новые устройства идут через nfqws2' : 'новые устройства идут напрямую']])),
      offTile()));
  };

  const bar = h('div', { class: 'savebar dv-bar', hidden: true });
  const barText = h('span');
  const save = once({}, async () => {
    const list = Object.fromEntries(items.map((x) => [x.mac, { on: x.on, name: x.name, manual: x.manual }]));
    const sent = items.map((x) => ({ ...x })), sentNew = newOn;
    const r = await guarded(() => api('devices_set', { new_on: newOn, list }));
    if (!r) return;
    Object.assign(data, { new_on: sentNew, items: sent, active: r.active, ok: r.ok, running: r.running });
    was.clear();
    sent.forEach((x) => was.set(x.mac, x.on));
    const here = bar.isConnected;
    if (here) redraw();
    toast((r.ok === false ? 'Сохранено, но правила поставить не удалось — подробности в «Отчёте для помощи»' : 'Сохранено. Новые соединения пойдут по-новому, уже открытые — как шли') + (here ? dirtyLeft() : ''));
    rerouteHere();
  });
  bar.append(barText, btn('Отменить', () => { setDirty(false); rerouteHere(); }, 'ghost'), btn('Сохранить', save, 'primary'));

  const thead = h('thead');
  const tbody = h('tbody');
  const th = (k, t, cls = '') => h('th', { class: cls, 'aria-sort': sort.key === k ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none' },
    h('button', { class: 'th-sort', type: 'button', title: 'Сортировать по столбцу «' + t + '»', onclick: () => {
      sort = { key: k, dir: sort.key === k ? -sort.dir : 1 };
      try { localStorage.setItem(SORT_KEY, JSON.stringify(sort)); } catch { /* no storage */ }
      drawTable();
    } }, t, sort.key === k ? icon(sort.dir > 0 ? 'up' : 'down') : null));
  const row = (x) => {
    const chg = was.has(x.mac) && was.get(x.mac) !== x.on;
    return h('tr', { 'data-mac': x.mac },
      h('td', { class: 'c-lamp' }, zdLamp(x.online ? 'ok' : 'skip', x.online ? 'в сети' : 'сейчас не в сети')),
      h('td', {}, h('div', { class: 'dv-nm' }, h('b', { text: label(x) }), x.name ? h('span', { class: 'dv-mac', text: x.mac }) : null,
        x.manual ? h('span', { class: 'dv-tag', text: 'вписан вручную' }) : null,
        chg ? h('span', { class: 'dv-chg', text: `изменено: было ${x.on ? 'напрямую' : 'с обходом'}` }) : null)),
      h('td', { class: 'mono c-mac', text: x.mac }),
      h('td', { class: 'mono c-ip' + (x.ip?.includes(':') ? ' ip6' : '') }, ...ipParts(x.ip || '—')),
      h('td', { class: 'mut c-now', text: x.online ? 'в сети' : 'нет' }),
      h('td', { class: 'c-sw' }, h('div', { class: 'dv-sw' },
        zdSw(x.on, 'Обход для ' + label(x), () => { x.on = !x.on; redraw(x.mac); }),
        h('span', { class: x.on ? 'on' : '', text: x.on ? 'обход' : 'напрямую' }))),
      h('td', { class: 'c-act' }, x.manual || !x.online
        ? btn('', () => { items.splice(items.indexOf(x), 1); redraw(); }, 'small ghost icon', 'x', { title: x.manual ? 'Убрать из списка' : 'Забыть: устройство снова появится в списке, когда подключится', 'aria-label': (x.manual ? 'Убрать ' : 'Забыть ') + label(x) })
        : null));
  };
  const group = (title, list) => (list.length ? [h('tr', { class: 'dv-grp' }, h('td', { colspan: 7 }, h('b', { text: title }), plural(list.length, 'устройство', 'устройства', 'устройств'))), ...sorted(list).map(row)] : []);
  const drawTable = () => {
    thead.replaceChildren(h('tr', {}, h('th'), th('name', 'Устройство'), h('th', { class: 'c-mac', text: 'MAC' }), th('ip', 'Адрес', 'c-ip'), th('online', 'Сейчас', 'c-now'), th('on', 'Обход'), h('th')));
    const arr = shown();
    const rows = [...group('Напрямую, мимо nfqws2', arr.filter((x) => !wasOn(x))), ...group('Через nfqws2', arr.filter(wasOn))];
    tbody.replaceChildren(...(rows.length ? rows : [h('tr', {}, h('td', { colspan: 7, class: 'mut', text: 'Ничего не найдено' }))]));
  };
  const sync = () => {
    const n = changed();
    setDirty(n > 0);
    bar.hidden = !n;
    barText.textContent = `Изменён выбор устройств: ${n}`;
  };
  const newBox = h('div', { class: 'dv-new' });
  const drawNew = () => newBox.replaceChildren(zdSw(newOn, 'Новые устройства — с обходом', () => { newOn = !newOn; redraw(); newBox.querySelector('.sw')?.focus(); }),
    h('b', { text: newOn ? 'С обходом' : 'Напрямую, мимо nfqws2' }));
  const boxTitle = h('h2');
  function redraw(focusMac) {
    boxTitle.textContent = `Устройства, ${items.length}`;
    drawTop(); drawTable(); drawNew(); sync();
    if (focusMac) tbody.querySelector(`tr[data-mac="${focusMac}"] .sw`)?.focus();
  }

  const search = h('input', { class: 'input', type: 'search', placeholder: 'Найти по имени, MAC или адресу', 'aria-label': 'Найти устройство',
    oninput: (e) => { q = e.target.value; drawTable(); } });
  const filter = h('select', { class: 'select', 'aria-label': 'Показать', title: 'Показать', onchange: (e) => { filt = e.target.value; drawTable(); } },
    [['all', 'Все'], ['on', 'С обходом'], ['off', 'Напрямую'], ['online', 'В сети']].map(([v, t]) => h('option', { value: v, text: t })));
  const mac = h('input', { class: 'input mono', placeholder: 'MAC, например 3c:22:fb:00:10:9e', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'MAC-адрес' });
  const add = () => {
    const v = mac.value.trim().toLowerCase().replace(/-/g, ':');
    if (!/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(v)) { toast('Не похоже на MAC-адрес: шесть пар цифр 0–9 и букв a–f через двоеточие', { err: true }); return; }
    if (items.some((x) => x.mac === v)) { toast('Это устройство уже в списке'); return; }
    items.push({ mac: v, name: '', ip: '', online: false, on: newOn, manual: true });
    mac.value = '';
    redraw();
  };
  const tableBox = h('section', { class: 'zy-box ph-box dv-box z-fit' },
    h('div', { class: 'zy-h' }, boxTitle, h('span', { text: 'по MAC-адресу' })),
    items.length ? h('div', { class: 'ph-tools' }, search, filter) : null,
    items.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl dv-t' }, thead, tbody))
      : h('p', { class: 'dv-empty', text: 'Роутер пока не видит устройств: нет аренд DHCP и соседей в сети. Устройство появится, как только подключится.' }),
    h('form', { class: 'dv-add', onsubmit: (e) => { e.preventDefault(); add(); } }, mac, h('button', { class: 'btn small', type: 'submit' }, icon('plus'), h('btn-l', {}, 'Добавить вручную'))));
  const newCard = h('section', { class: 'zy-box' }, h('div', { class: 'zy-h' }, h('h2', { text: 'Новые устройства' })), newBox,
    h('div', { class: 'dv-x dv-x-sub' }, h('p', { class: 'muted', text: 'Касается только устройств, которых ещё нет в списке. У каждого из списка свой переключатель.' })));
  const howCard = h('section', { class: 'zy-box' }, h('div', { class: 'zy-h' }, h('h2', { text: 'Как это работает' })),
    h('div', { class: 'dv-x' },
      h('p', { text: 'Устройство узнаётся по MAC-адресу, поэтому смена его IP ничего не ломает.' }),
      h('p', { text: 'Проверки самого роутера (мониторинг, «Проверить сайт») идут через nfqws2 всегда.' }),
      h('p', { class: 'muted', text: 'Телефоны меняют MAC для каждой сети. Если телефон появился в списке дважды, старую строку можно забыть: она вернётся сама, когда устройство подключится.' })));
  redraw();
  main.append(head, top, h('div', { class: 'dv-wide' },
    h('div', { class: 'dv-cards' }, tableBox, bar),
    h('div', { class: 'dv-cards' }, newCard, z ? zdOffCard(o, z) : null, howCard)));
}
