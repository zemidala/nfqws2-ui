'use strict';
// Interface: page: about, updates, the look settings.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ---------- О программе и обновления ----------

const ABOUT_CMDS = [['nfqws2-ui update', 'обновить до последней версии'], ['nfqws2-ui update --check', 'только проверить'], ['nfqws2-ui update v1.0.0 --force', 'поставить конкретную версию (откат)'], ['nfqws2-ui status', 'адреса, порты, HTTPS'], ['nfqws2-ui help', 'все команды']];
const SESSION_TERMS = [[3600, '1 час'], [86400, '1 день'], [604800, '7 дней'], [2592000, '30 дней'], [31536000, '1 год']];
async function aboutCheck() {
  const r = await guarded(() => api('update_check', { force: true }));
  if (!r) return;
  S.state.ui.update = { ...(S.state.ui?.update || {}), ...r };
  updateChrome();
  toast(r.error ? 'Не удалось проверить: ' + r.error : r.available ? `Есть новая версия: ${r.latest}` : 'У вас последняя версия');
  route();
}

function zPaneAbout(content) {
  const st = S.state;
  const u = st.ui?.update || {};
  const ver = st.ui?.version || '?';
  const build = BUILD.includes('-') ? BUILD.split('-').pop() : '';
  const checked = u.checked ? 'Последняя проверка — ' + fmtAgo(routerNow() - u.checked) + '.' : 'Проверок ещё не было.';
  const checkBtn = (cls = '') => btn('Проверить сейчас', aboutCheck, cls, 'refresh');
  const vd = u.available
    ? zCheckVerdict('info', 'обновления', `Вышла версия ${u.latest}`, `У вас ${ver}. Обновление ставит пакет с GitHub с проверкой контрольной суммы. nfqws2, конфиг, списки и снимки не затрагиваются.`,
      [u.can_update ? btn(`Обновить до ${u.latest}`, () => openUpdate(u, true), 'primary', 'download', { disabled: u.running }) : null, btn('Что нового', () => openUpdate(u), 'ghost')].filter(Boolean))
    : u.error
      ? zCheckVerdict('warn', 'обновления', 'Не удалось проверить обновления', `${u.error}. Попробуйте позже или посмотрите все выпуски на GitHub.`, [checkBtn()])
      : u.latest
        ? zCheckVerdict('ok', 'обновления', `У вас последняя версия: ${ver}`, 'Интерфейс сам проверяет обновления раз в 12 часов. ' + checked, [checkBtn()])
        : zCheckVerdict('info', 'обновления', `Версия ${ver}`, 'Обновления ещё не проверялись: интерфейс проверит их сам в течение 12 часов.', [checkBtn()]);
  const sess = SESSION_TERMS.find(([v]) => v === (st.ui?.session || 604800));
  const tiles = zCheckTiles([
    [u.available ? 'warn' : u.latest && !u.error ? 'ok' : '', 'Интерфейс', ver, u.available ? 'есть ' + u.latest : build ? 'сборка ' + build : 'nfqws2-ui'],
    ['', 'nfqws2', st.version ? 'v' + st.version : 'не определена', st.nfq_update?.available ? 'вышла ' + st.nfq_update.latest : 'пакет nfqws2-keenetic'],
    S.authEnabled ? ['', 'Вход без действий', sess ? sess[1] : '7 дней', 'потом попросит пароль'] : ['', 'Вход', 'без пароля', 'пароль не задан'],
    ['', 'Лицензия', 'MIT', 'код открыт']]);
  const goLink = (href, title, sub, em, ext) => h('a', ext ? { href, target: '_blank', rel: 'noopener' } : { href }, h('b', { text: title }), h('span', { text: sub }), h('em', { text: em }));
  const brand = h('section', { class: 'zy-box' }, h('div', { class: 'st-brand' }, logo(48), h('b', { text: 'nfqws2-ui' }),
    h('span', {}, 'веб-интерфейс для nfqws2 · zemidala · ', h('a', { href: REPO, target: '_blank', rel: 'noopener', text: REPO.replace('https://', '') }))));
  const help = zsCard('Помощь', null, h('div', { class: 'st-links' },
    goLink('#/settings/readme', 'Справка', 'что умеет, где что лежит, вопросы', 'в интерфейсе'),
    goLink(REPO + '/wiki/nfqws2%E2%80%90ui', 'Инструкция', 'по шагам, с картинками (Wiki)', 'github.com', true),
    goLink('#/settings/changelog', 'Изменения по версиям', 'что нового в каждом выпуске', 'в интерфейсе'),
    goLink(REPO + '/discussions/categories/q-a', 'Задать вопрос', 'обсуждения на GitHub — приложите отчёт для помощи', 'github.com', true),
    goLink('https://t.me/nfqws2_ui', 'Чат в Telegram', 'быстрый вопрос и отчёт одним сообщением', 't.me/nfqws2_ui', true),
    goLink(REPO + '/issues/new/choose', 'Сообщить о проблеме', 'issue на GitHub', 'github.com', true)));
  const cons = zsCard('Из консоли роутера', 'прежнее имя nfqws-ui тоже работает', h('div', { class: 'scroll' }, h('table', { class: 'tbl st-t' },
    h('thead', {}, h('tr', {}, h('th', { class: 'st-grow', text: 'Команда' }), h('th', { class: 'c-hide st-grow', text: 'Что делает' }), h('th', {}))),
    h('tbody', {}, ABOUT_CMDS.map(([c, w]) => h('tr', { class: 'has-btn' }, h('td', { class: 'mono', text: c }), h('td', { class: 'mut c-hide', text: w }),
      h('td', { class: 'c-act' }, h('div', { class: 'st-acts' }, btn('', () => copyText(c), 'small ghost icon', 'copy', { 'aria-label': 'Скопировать: ' + c, title: 'Скопировать' })))))))));
  const nfq = st.version ? h('div', { class: 'row' }, h('span', { class: 'st-sub', text: st.nfq_update?.available ? `nfqws2: вышла ${st.nfq_update.latest}` : 'nfqws2 v' + st.version }),
    btn(st.nfq_update?.available ? 'Обновить nfqws2' : 'Проверить nfqws2', () => openNfqUpdate(), 'small ghost')) : null;
  const upd = zsCard('Обновления', null, h('div', { class: 'st-x' },
    h('p', { text: u.available ? `Вышла ${u.latest}, у вас ${ver}.` : u.error ? 'Последняя проверка не удалась: ' + u.error : u.latest ? 'У вас последняя версия.' : 'Проверок ещё не было.' }),
    h('p', { class: 'muted', text: 'Проверка — раз в 12 часов и раз в сутки по расписанию. Когда выйдет новая версия, сверху появится полоса с кнопкой «Обновить». ' + (u.checked ? checked : '') }), nfq),
    h('div', { class: 'zy-foot' }, checkBtn('small'), h('a', { class: 'btn small ghost', href: u.url || REPO + '/releases', target: '_blank', rel: 'noopener', text: 'Все выпуски' })));
  const auth = S.authEnabled ? zsCard('Вход', newTag('about:session'), h('div', { class: 'zf-form' },
    zsLine(false, 'Не выходить', h('div', { class: 'row' }, h('select', { class: 'select', 'aria-label': 'Сколько не выходить без действий', onchange: async (e) => {
      if (await guarded(() => api('settings_set', { session: Number(e.target.value) }), 'Сохранено')) S.state.ui.session = Number(e.target.value);
    } }, SESSION_TERMS.map(([v, t]) => h('option', { value: v, text: t, selected: (st.ui?.session || 604800) === v }))))),
    h('p', { class: 'zf-hint', text: 'Сколько интерфейс помнит вход, если им не пользоваться. Пока вкладка открыта или вы заходите хотя бы раз за этот срок, входить заново не нужно. После перезагрузки роутера вход нужен всегда.' }))) : null;
  content.append(zsPage('О программе', vd, tiles, h('div', { class: 'st-wide' },
    h('div', { class: 'st-col' }, brand, help, cons), h('div', { class: 'st-col' }, upd, auth))));
}

async function paneAbout(content) {
  if (getLook().variant === 'z') return zPaneAbout(content);
  const st = S.state;
  const u = st.ui?.update || {};
  const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener', text });
  const row = (label, ...v) => h('div', { class: 'frow kv' }, h('span', { class: 'lbl', text: label }), h('span', {}, ...v));   // read-only «label — value»
  const check = async () => {
    const r = await guarded(() => api('update_check', { force: true }));
    if (!r) return;
    S.state.ui.update = { ...u, ...r };
    updateChrome();
    toast(r.error ? 'Не удалось проверить: ' + r.error : r.available ? `Есть новая версия: ${r.latest}` : 'У вас последняя версия');
    route();
  };
  const cmd = (c, text) => h('div', { class: 'frow cmd-row' }, h('span', { class: 'lbl' }, copyCode(c)), h('span', { class: 'sm', text }));
  content.append(h('div', { class: 'vh' }, h('h1', { text: 'О программе' })),
    panel(null, null,
      h('div', { class: 'about-brand' }, logo(48), h('div', {}, h('h2', { text: 'nfqws2-ui' }), h('div', { class: 'sm muted', text: 'веб-интерфейс для nfqws2 · zemidala' }))),
      row('Версия', h('b', { text: st.ui?.version || '?' }), BUILD.includes('-') ? h('span', { class: 'muted mono', title: 'Хеш файлов интерфейса, загруженных в браузер', text: '  сборка ' + BUILD.split('-').pop() }) : null),
      row('nfqws2', st.version ? 'v' + st.version : 'не определена',
        ...(st.version ? [' · ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); openNfqUpdate(); }, text: st.nfq_update?.available ? `вышла ${st.nfq_update.latest} — обновить` : 'проверить обновление' })] : [])),
      row('Исходный код', link(REPO, REPO.replace('https://', ''))),
      row('Описание и помощь', h('a', { href: '#/settings/readme', text: 'справка' }), ' · ', link(REPO + '/wiki/nfqws2%E2%80%90ui', 'инструкция (Wiki)'), ' · ', h('a', { href: '#/settings/changelog', text: 'изменения по версиям' }), ' · ', link(REPO + '/discussions/categories/q-a', 'задать вопрос'), ' · ', link(REPO + '/issues/new/choose', 'сообщить о проблеме'), ' · ', link('https://t.me/nfqws2_ui', 'чат в Telegram')),
      row('Лицензия', 'MIT')),
    S.authEnabled ? panel('Вход', newTag('about:session'),
      row('Не выходить', h('select', { class: 'select', 'aria-label': 'Сколько не выходить без действий', onchange: async (e) => {
        if (await guarded(() => api('settings_set', { session: Number(e.target.value) }), 'Сохранено')) S.state.ui.session = Number(e.target.value);
      } }, [[3600, '1 час'], [86400, '1 день'], [604800, '7 дней'], [2592000, '30 дней'], [31536000, '1 год']].map(([v, t]) => h('option', { value: v, text: t, selected: (st.ui?.session || 604800) === v })))),
      h('p', { class: 'sm muted', text: 'Сколько интерфейс помнит вход, если им не пользоваться. Пока вкладка открыта или вы заходите хотя бы раз за этот срок, входить заново не нужно. После перезагрузки роутера вход нужен всегда.' })) : null,
    panel('Обновления', null,
      u.available
        ? notice('info', `Доступна версия ${u.latest}`, 'Обновление ставит пакет с GitHub с проверкой контрольной суммы. nfqws2, конфиг и списки не затрагиваются.',
          h('div', { class: 'notice-actions' }, btn('Что нового', () => openUpdate(u), 'small'), u.can_update ? btn('Обновить', () => openUpdate(u, true), 'small primary', 'download', { disabled: u.running }) : null))
        : u.error ? notice('warn', 'Не удалось проверить обновления', `${u.error}. Попробуйте позже или посмотрите «все релизы».`)
        : u.latest ? notice('ok', 'У вас последняя версия', null) : null,
      row('Последняя проверка', u.checked ? fmtAgo(routerNow() - u.checked) : 'ещё не было', u.error ? h('span', { class: 'status-bad', text: ' — ' + u.error }) : null),
      h('div', { class: 'row' }, btn('Проверить сейчас', check, 'small', 'refresh'), link(u.url || REPO + '/releases', 'все релизы')),
      h('p', { class: 'sm muted', text: 'Интерфейс сам проверяет обновления раз в 12 часов и раз в сутки по расписанию. Если вышла новая версия, сверху появится плашка.' })),
    panel('Из консоли роутера', null,
      cmd('nfqws2-ui update', 'обновить до последней версии'),
      cmd('nfqws2-ui update --check', 'только проверить'),
      cmd('nfqws2-ui update v1.0.0 --force', 'поставить конкретную версию (откат)'),
      cmd('nfqws2-ui status', 'адреса, порты, HTTPS'),
      cmd('nfqws2-ui help', 'все команды; прежнее имя nfqws-ui тоже работает')));
}

// ---------- Оформление ----------

// Схемы компоновок для выбора
const LAYOUT_THUMB = {
  menu: '<rect width="120" height="68" rx="4" fill="var(--bg)" stroke="var(--line)"/><rect width="120" height="10" rx="4" fill="var(--surface)" stroke="var(--line)"/><rect y="10" width="30" height="58" fill="var(--surface)" stroke="var(--line)"/><path d="M5 17h18M5 23h14M5 35h18M5 41h12M5 47h16M5 59h14" stroke="var(--faint)" stroke-width="2" stroke-linecap="round"/><rect x="3" y="26" width="24" height="6" rx="2" fill="var(--accent-soft)"/><rect x="36" y="16" width="78" height="20" rx="2" fill="var(--surface)" stroke="var(--line)"/><rect x="36" y="40" width="78" height="22" rx="2" fill="var(--surface)" stroke="var(--line)"/>',
  tabs: '<rect width="120" height="68" rx="4" fill="var(--bg)" stroke="var(--line)"/><rect width="120" height="10" rx="4" fill="var(--surface)" stroke="var(--line)"/><rect x="30" y="3" width="50" height="4" rx="2" fill="var(--accent)"/><rect y="10" width="28" height="58" fill="var(--surface)" stroke="var(--line)"/><rect x="34" y="16" width="44" height="3" rx="1.5" fill="var(--faint)"/><rect x="34" y="24" width="80" height="16" rx="2" fill="var(--surface)" stroke="var(--line)"/><rect x="34" y="44" width="80" height="18" rx="2" fill="var(--surface)" stroke="var(--line)"/>',
  site: '<rect width="120" height="68" rx="4" fill="var(--bg)" stroke="var(--line)"/><rect width="120" height="10" rx="4" fill="var(--surface)" stroke="var(--line)"/><rect x="30" y="3" width="40" height="4" rx="2" fill="var(--accent)"/><rect x="88" y="3" width="26" height="4" rx="2" fill="var(--line)"/><rect x="18" y="16" width="84" height="6" rx="2" fill="var(--accent-soft)"/><rect x="18" y="26" width="84" height="36" rx="2" fill="var(--surface)" stroke="var(--line)"/><path d="M22 34h76M22 41h76M22 48h76M22 55h76" stroke="var(--line)"/>',
};

// «Закреплённые в меню»: the pinned pages in their order — ↑↓ move, «Открепить»; pinning itself is the star in the menu
function pinsPanel() {
  const box = h('div', { class: 'stack items' });
  const draw = () => {
    const pins = menuPins();
    const move = (i, d) => { const p = [...pins]; [p[i], p[i + d]] = [p[i + d], p[i]]; pinPage(p[i], true, p); draw(); };
    box.replaceChildren(h('div', {}, h('b', { text: 'Закреплённые в меню' }), ' ', newTag('look:pins')),
      h('span', { class: 'sm muted', text: 'Звёздочка справа у пункта бокового меню ставит его в группу «Закреплённые» под «Обзором», в своём разделе он тоже остаётся. Работает в компоновке «Боковое меню» без упрощённого вида.' }),
      pins.length ? h('div', { class: 'olist' }, pins.map((id, i) => h('div', { class: 'olist-it' }, h('span', { class: 'grow', text: PAGES[id][1] }),
        btn('', () => move(i, -1), 'small icon', 'up', { 'aria-label': 'Выше: ' + PAGES[id][1], disabled: i === 0 }),
        btn('', () => move(i, 1), 'small icon', 'down', { 'aria-label': 'Ниже: ' + PAGES[id][1], disabled: i === pins.length - 1 }),
        btn('Открепить', () => { pinPage(id, false); draw(); }, 'small ghost'))))
        : h('span', { class: 'sm muted', text: 'Пока ничего не закреплено.' }));
  };
  draw();
  return panel(null, null, box);
}

function lookStyleFs(after) {
  const look = getLook();
  const card = (v, title, text, thumb) => h('label', { class: 'look' }, h('input', { type: 'radio', name: 'look', value: v, checked: look.variant === v, onchange: () => { S.lookNext = { variant: v }; after(); } }), thumb, h('b', { text: title }), h('span', { class: 'sm muted', text }));
  const i = (cls, style) => h('i', { class: cls, style });
  return h('fieldset', { class: 'looks' }, h('legend', { class: 'sm muted', text: 'Стиль интерфейса' }),
    card('a', 'A · Консоль', 'Плотно, панель с разделителями. Больше всего данных на экране.', h('span', { class: 'thumb th-a' }, h('span', { class: 'tl' }, i('acc'), i(), i(), i()), h('span', { class: 'tr' }, i(), i('', 'width:70%'), i('acc', 'width:40%')))),
    card('b', 'B · Карточки', 'Мягкие карточки и воздух. Удобнее на телефоне.', h('span', { class: 'thumb th-b' }, h('span', { class: 'tl' }, i(), i(), i('acc')), h('span', { class: 'tr' }, i(), i()))),
    card('c', 'C · Схема', 'Путь соединения через профили — главный объект.', h('span', { class: 'thumb th-c' }, h('span', { class: 'tl' }, i(), i(), i()), h('span', { class: 'tr' }, [0, 1, 2].map((k) => h('span', { class: 'pl' }, h('span', { class: 'nd' }), i(k === 0 ? 'acc' : '')))))),
    card('k', 'K · Keenetic', 'Как веб-интерфейс Keenetic: светлое меню с разделами, белые карточки, синие кнопки.', h('span', { class: 'thumb th-k' }, h('span', { class: 'tl' }, i('acc'), i(), i(), i('acc'), i()), h('span', { class: 'tr' }, i('card'), i('card')))),
    h('div', { class: 'look-new' }, card('z', 'Z · zemidala', 'Экспериментальный: на нём пробуются новые решения, вид может меняться от версии к версии. Сине-серый фон, стальные рамки, голубые кнопки и отметки. Раскладка как у K.', h('span', { class: 'thumb th-z' }, h('span', { class: 'tl' }, i('acc'), i(), i(), i('acc'), i()), h('span', { class: 'tr' }, i('card'), i('card')))), newTag('look:zd')));
}
// Компоновка: где показаны переходы между страницами. Страницы и их адреса одни и те же.
function lookLayoutFs() {
  const look = getLook();
  const setLayout = (v) => { setLook({ layout: v }); renderShell(); route(); };
  const lay = (v, title, text) => h('label', { class: 'look' }, h('input', { type: 'radio', name: 'layout', value: v, checked: look.layout === v, onchange: () => setLayout(v) }),
    svgEl('0 0 120 68', LAYOUT_THUMB[v], 'lthumb'), h('b', { text: title }), h('span', { class: 'sm muted', text }));
  return h('fieldset', { class: 'looks' }, h('legend', { class: 'sm muted', text: 'Компоновка — как разложены разделы' }),
    lay('menu', 'Боковое меню', 'Все разделы списком слева, любой — в один клик.'),
    lay('tabs', 'Вкладки по задачам', 'Вкладки сверху, слева постоянная колонка обзора.'),
    lay('site', 'Вокруг сайта', 'Таблица сайтов и карточка сайта: проверка, подбор, трассировка рядом.'));
}

function zPaneLook(content) {
  const look = getLook();
  const swRow = (title, tag, text, on, set) => {
    const row = h('div', { class: 'st-sw' });
    const draw = (v) => row.replaceChildren(h('b', {}, title, tag ? [' ', tag] : null), h('span', { text }), zsSw(v, title, () => { set(!v); draw(!v); }));
    draw(on);
    return row;
  };
  const pins = zsCard('Закреплённые в меню', newTag('look:pins'));
  const drawPins = () => {
    const list = menuPins();
    const move = (i, d) => { const p = [...list]; [p[i], p[i + d]] = [p[i + d], p[i]]; pinPage(p[i], true, p); drawPins(); };
    pins.replaceChildren(pins.firstChild, list.length
      ? h('div', { class: 'scroll' }, h('table', { class: 'tbl st-t' }, h('tbody', {}, list.map((id, i) => h('tr', { class: 'has-btn' }, h('td', { text: PAGES[id][1] }),
        h('td', { class: 'c-act' }, h('div', { class: 'st-acts' },
          btn('', () => move(i, -1), 'small ghost icon', 'up', { 'aria-label': 'Выше: ' + PAGES[id][1], disabled: i === 0 }),
          btn('', () => move(i, 1), 'small ghost icon', 'down', { 'aria-label': 'Ниже: ' + PAGES[id][1], disabled: i === list.length - 1 }),
          btn('Открепить', () => { pinPage(id, false); drawPins(); }, 'small ghost'))))))))
      : h('div', { class: 'st-x' }, h('p', { class: 'muted', text: 'Пока ничего не закреплено. Булавка справа у пункта меню ставит его наверх, под «Обзор». Работает в раскладке «Боковое меню» без упрощённого вида.' })));
  };
  drawPins();
  const styleFs = lookStyleFs(() => route());
  const theme = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Тема' }, [['auto', 'Как в системе'], ['light', 'Светлая'], ['dark', 'Тёмная']].map(([m, t]) =>
    h('button', { type: 'button', role: 'radio', 'aria-checked': String(look.mode === m), class: look.mode === m ? 'on' : '', text: t, onclick: () => { setLook({ mode: m }); route(); } })));
  content.append(zsPage('Оформление', h('div', { class: 'st-wide' },
    h('div', { class: 'st-col' },
      zsCard('Стиль интерфейса', 'в этом браузере', h('div', { class: 'st-looks' }, styleFs),
        h('div', { class: 'zy-foot' }, h('span', { class: 'st-sub st-sub-lbl', text: 'Тема' }), theme, h('span', { class: 'st-sub', text: 'На телефоне и компьютере можно выбрать разное.' })),
        h('div', { class: 'st-sw-list st-sw-top' }, swRow('Меньше рамок', null, 'Серые кнопки и рамки, приглушённый фон. Синим выделены только главная кнопка и то, что выбрано.', !!look.calm, (v) => setLook({ calm: v })))),
      zsCard('Раскладка', 'в этом браузере', h('div', { class: 'st-looks' }, lookLayoutFs()),
        h('div', { class: 'st-sw-list st-sw-top' }, swRow('Упрощённый вид', null, 'Шесть разделов в меню, страницы раздела — вкладками над страницей; «Обзор» по умолчанию «Кратко». Функции те же.', !!look.simple, (v) => { setLook({ simple: v }); renderShell(); route(); })))),
    h('div', { class: 'st-col' },
      zsCard('Подсказки и движение', null, h('div', { class: 'st-sw-list' },
        swRow('Нагрузка роутера в шапке', newTag('look:load'), 'Загрузка процессора и память рядом с nfqws2. Цифра желтеет, если процессор занят больше 80 % или памяти меньше 15 %.', !!look.showLoad, (v) => { setLook({ showLoad: v }); drawLoad(); }),
        swRow('Предупреждения в «Конфиге целиком»', newTag('raw:nowarn'), 'Советы под редактором и подчёркивания в тексте. Без них — только ошибки.', !look.rawNoWarn, (v) => setLook({ rawNoWarn: !v })),
        swRow('Метки TCP в Windows', newTag('look:wints'), `Пункт в «Проблемах» у профиля, стратегия которого держится только на tcp_ts: в Windows она работает, только если включены метки TCP (${WIN_TS_CMD}).`, !look.hideWinTs, (v) => { setLook({ hideWinTs: !v }); updateSide(); }),
        swRow('Анимации', newTag('look:anim'), 'Плавное появление страниц, меню и окон, в декабре и январе — снег в шапке. Если в системе включено «уменьшить движение», появления нет и так, а снег выключается только здесь.', !look.noanim, (v) => setLook({ noanim: !v })))),
      pins))));
}

async function paneLook(content) {
  if (getLook().variant === 'z') return zPaneLook(content);
  const look = getLook();
  // colour scheme for every style but Z; the swatch shows the scheme's page and button colours in the current theme.
  // Same shape as «Компоновка» and «Стиль интерфейса» above: a grey caption on top, the choice under it
  const tintRow = h('div', { class: 'look-sub' });
  const drawTint = () => {
    tintRow.hidden = !SCHEME_VARIANTS.includes(getLook().variant);
    if (tintRow.hidden) return;
    const cur = SCHEMES.some(([id]) => id === getLook().scheme) ? getLook().scheme : null;
    const nt = newTag('look:scheme');
    const pick = (id) => { setLook({ scheme: id || undefined }); drawTint(); };
    tintRow.replaceChildren(h('span', { class: 'sm muted' }, 'Цветовая схема', nt ? [' ', nt] : null),
      h('div', { class: 'tints', role: 'radiogroup', 'aria-label': 'Цветовая схема' },
        h('button', { type: 'button', role: 'radio', 'aria-checked': String(!cur), class: 'tint' + (!cur ? ' on' : ''), onclick: () => pick(null) }, 'Как в стиле'),
        SCHEMES.map(([id, name, dark, light]) => {
          const p = darkNow() ? dark : light;
          return h('button', { type: 'button', role: 'radio', 'aria-checked': String(cur === id), class: 'tint' + (cur === id ? ' on' : ''), onclick: () => pick(id) },
            h('i', { style: `background:linear-gradient(135deg, ${p.bg} 0 50%, ${p.accent} 50% 100%)` }), name);
        })));
  };
  drawTint();
  content.append(h('div', { class: 'vh' }, h('h1', { text: 'Оформление' })),
    panel(null, null,
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!look.simple, onchange: (e) => { setLook({ simple: e.target.checked }); renderShell(); route(); } }),
        h('span', {}, h('b', { text: 'Упрощённый вид' }), h('br'), h('span', { class: 'sm muted', text: 'Боковое меню — шесть разделов, страницы раздела — вкладками над страницей; «Обзор» по умолчанию «Кратко»; обновить, HTTPS, GitHub и выход — под кнопкой «⋯». Для тех, кому полный вид кажется перегруженным. Функции те же.' }))),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !look.hideWinTs, onchange: (e) => { setLook({ hideWinTs: !e.target.checked }); updateSide(); } }),
        h('span', {}, h('b', { text: 'Напоминать про метки TCP в Windows' }), ' ', newTag('look:wints'), h('br'), h('span', { class: 'sm muted', text: `Пункт в «Проблемах» у профиля, стратегия которого маскируется только через tcp_ts: в Windows такие стратегии работают, только если включены временные метки TCP (${WIN_TS_CMD}). Если на ваших компьютерах они уже включены, напоминание можно убрать.` }))),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!look.showLoad, onchange: (e) => { setLook({ showLoad: e.target.checked }); drawLoad(); } }),
        h('span', {}, h('b', { text: 'Показывать нагрузку роутера' }), ' ', newTag('look:load'), h('br'), h('span', { class: 'sm muted', text: 'В шапке, рядом с nfqws2: загрузка процессора и занятая память в процентах, на широком экране — ещё средняя нагрузка. Цифра желтеет, если процессор занят больше чем на 80 % или свободной памяти меньше 15 %. Подробности — при наведении. Обновляется раз в 10 секунд, на роутере с малой памятью — раз в 30.' }))),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !look.rawNoWarn, onchange: (e) => { setLook({ rawNoWarn: !e.target.checked }); } }),
        h('span', {}, h('b', { text: 'Предупреждения в «Конфиге целиком»' }), ' ', newTag('raw:nowarn'), h('br'), h('span', { class: 'sm muted', text: 'Предупреждения и советы под редактором и подчёркивания в тексте. Если снять галочку, останутся только ошибки — с ними nfqws2 не запустится или будет работать не так, как записано. Отдельное замечание можно скрыть и там, кнопкой «Не показывать». Действует в этом браузере.' }))),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !look.noanim, onchange: (e) => { setLook({ noanim: !e.target.checked }); } }),
        h('span', {}, h('b', { text: 'Анимации' }), ' ', newTag('look:anim'), h('br'), h('span', { class: 'sm muted', text: 'Страница плавно появляется при переходе, меню и окна — при открытии, в декабре и январе в шапке идёт снег. Если в системе включено «уменьшить движение», появления нет независимо от этой галочки, а снег выключается только ею.' })))),
    panel(null, null, lookLayoutFs()),
    pinsPanel(),
    panel(null, null,
      lookStyleFs(() => route()),
      tintRow,
      h('div', { class: 'look-sub' }, h('span', { class: 'sm muted', text: 'Тема' }),
        h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Тема' }, [['auto', 'Как в системе'], ['light', 'Светлая'], ['dark', 'Тёмная']].map(([m, t]) =>
          h('button', { type: 'button', role: 'radio', 'aria-checked': String(look.mode === m), class: look.mode === m ? 'on' : '', text: t, onclick: () => { setLook({ mode: m }); route(); } })))),
      h('p', { class: 'sm muted', text: 'Выбор хранится в этом браузере: на телефоне и компьютере можно выбрать разное.' })));
}
