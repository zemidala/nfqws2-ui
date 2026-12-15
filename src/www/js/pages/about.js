'use strict';
// Interface: page: about, updates, the look settings.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ---------- О программе и обновления ----------

const ABOUT_CMDS = [['nfqws-ui update', 'обновить до последней версии'], ['nfqws-ui update --check', 'только проверить'], ['nfqws-ui update v1.0.0 --force', 'поставить конкретную версию (откат)'], ['nfqws-ui status', 'адреса, порты, HTTPS'], ['nfqws-ui help', 'все команды']];
const SESSION_TERMS = [[3600, '1 час'], [86400, '1 день'], [604800, '7 дней'], [2592000, '30 дней'], [31536000, '1 год']];
async function aboutCheck() {
  const r = await guarded(() => api('update_check', { force: true }));
  if (!r) return;
  S.state.ui.update = { ...(S.state.ui?.update || {}), ...r };
  updateChrome();
  toast(r.error ? 'Не удалось проверить: ' + r.error : r.available ? `Есть новая версия: ${r.latest}` : 'У вас последняя версия');
  route();
}

function paneAbout(content) {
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
    goLink('#/settings/readme', 'Справка', 'что где на страницах (README)', 'в интерфейсе'),
    goLink(REPO + '/wiki/nfqws2%E2%80%90ui', 'Инструкция', 'по шагам, с картинками (Wiki)', 'github.com', true),
    goLink('#/settings/changelog', 'Изменения по версиям', 'что нового в каждом выпуске', 'в интерфейсе'),
    goLink(REPO + '/discussions/categories/q-a', 'Задать вопрос', 'обсуждения на GitHub — приложите отчёт для помощи', 'github.com', true),
    goLink('https://t.me/nfqws2_ui', 'Чат в Telegram', 'быстрый вопрос и отчёт одним сообщением', 't.me/nfqws2_ui', true),
    goLink(REPO + '/issues/new/choose', 'Сообщить о проблеме', 'issue на GitHub', 'github.com', true)));
  const cons = zsCard('Из консоли роутера', 'короткое имя nfqws-ui = nfqws-ui-setup', h('div', { class: 'scroll' }, h('table', { class: 'tbl st-t' },
    h('thead', {}, h('tr', {}, h('th', { text: 'Команда' }), h('th', { class: 'c-hide', text: 'Что делает' }), h('th', {}))),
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


// ---------- Оформление ----------

// Схемы компоновок для выбора
const LAYOUT_THUMB = {
  menu: '<rect width="120" height="68" rx="4" fill="var(--bg)" stroke="var(--line)"/><rect width="120" height="10" rx="4" fill="var(--surface)" stroke="var(--line)"/><rect y="10" width="30" height="58" fill="var(--surface)" stroke="var(--line)"/><path d="M5 17h18M5 23h14M5 35h18M5 41h12M5 47h16M5 59h14" stroke="var(--faint)" stroke-width="2" stroke-linecap="round"/><rect x="3" y="26" width="24" height="6" rx="2" fill="var(--accent-soft)"/><rect x="36" y="16" width="78" height="20" rx="2" fill="var(--surface)" stroke="var(--line)"/><rect x="36" y="40" width="78" height="22" rx="2" fill="var(--surface)" stroke="var(--line)"/>',
  tabs: '<rect width="120" height="68" rx="4" fill="var(--bg)" stroke="var(--line)"/><rect width="120" height="10" rx="4" fill="var(--surface)" stroke="var(--line)"/><rect x="30" y="3" width="50" height="4" rx="2" fill="var(--accent)"/><rect y="10" width="28" height="58" fill="var(--surface)" stroke="var(--line)"/><rect x="34" y="16" width="44" height="3" rx="1.5" fill="var(--faint)"/><rect x="34" y="24" width="80" height="16" rx="2" fill="var(--surface)" stroke="var(--line)"/><rect x="34" y="44" width="80" height="18" rx="2" fill="var(--surface)" stroke="var(--line)"/>',
  site: '<rect width="120" height="68" rx="4" fill="var(--bg)" stroke="var(--line)"/><rect width="120" height="10" rx="4" fill="var(--surface)" stroke="var(--line)"/><rect x="30" y="3" width="40" height="4" rx="2" fill="var(--accent)"/><rect x="88" y="3" width="26" height="4" rx="2" fill="var(--line)"/><rect x="18" y="16" width="84" height="6" rx="2" fill="var(--accent-soft)"/><rect x="18" y="26" width="84" height="36" rx="2" fill="var(--surface)" stroke="var(--line)"/><path d="M22 34h76M22 41h76M22 48h76M22 55h76" stroke="var(--line)"/>',
};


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

function paneLook(content) {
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
  const theme = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Тема' }, [['auto', 'Как в системе'], ['light', 'Светлая'], ['dark', 'Тёмная']].map(([m, t]) =>
    h('button', { type: 'button', role: 'radio', 'aria-checked': String(look.mode === m), class: look.mode === m ? 'on' : '', text: t, onclick: () => { setLook({ mode: m }); route(); } })));
  const curColors = LOOK_COLORS.includes(look.colors) ? look.colors : LOOK_DEFAULT.colors;
  const colors = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Цвета' }, [['keenetic', 'Как в Keenetic'], ['graphite', 'Графит'], ['z', 'Z']].map(([c, t]) =>
    h('button', { type: 'button', role: 'radio', 'aria-checked': String(curColors === c), class: curColors === c ? 'on' : '', text: t, onclick: () => { setLook({ colors: c }); route(); } })));
  content.append(zsPage('Оформление', h('div', { class: 'st-wide' },
    h('div', { class: 'st-col' },
      zsCard('Тема', 'в этом браузере',
        h('div', { class: 'st-x' }, h('div', { class: 'row' }, theme), h('span', { class: 'st-sub', text: 'На телефоне и компьютере можно выбрать разное.' }))),
      zsCard('Цвета', h('span', {}, 'в этом браузере', newTag('look:colors') ? [' ', newTag('look:colors')] : null),
        h('div', { class: 'st-x' }, h('div', { class: 'row' }, colors), h('span', { class: 'st-sub', text: '«Как в Keenetic» — цвета веб-интерфейса Keenetic. «Графит» — мягкий серый: фон не чёрный и не белый. «Z» — цвета версии 1.42. Меняются только цвета, страницы те же.' }))),
      zsCard('Раскладка', 'в этом браузере', h('div', { class: 'st-looks' }, lookLayoutFs()),
        h('div', { class: 'st-sw-list st-sw-top' }, swRow('Упрощённый вид', null, 'Шесть разделов в меню, страницы раздела — вкладками над страницей; «Обзор» по умолчанию «Кратко». Функции те же.', !!look.simple, (v) => { setLook({ simple: v }); renderShell(); route(); })))),
    h('div', { class: 'st-col' },
      zsCard('Подсказки и движение', null, h('div', { class: 'st-sw-list' },
        swRow('Нагрузка роутера в шапке', newTag('look:load'), 'Загрузка процессора и память рядом с nfqws2. Цифра желтеет, если процессор занят больше 80 % или памяти меньше 15 %.', !!look.showLoad, (v) => { setLook({ showLoad: v }); drawLoad(); }),
        swRow('Предупреждения в «Конфиге целиком»', newTag('raw:nowarn'), 'Советы под редактором и подчёркивания в тексте. Без них — только ошибки.', !look.rawNoWarn, (v) => setLook({ rawNoWarn: !v })),
        swRow('Метки TCP в Windows', newTag('look:wints'), `Пункт в «Проблемах» у профиля, стратегия которого держится только на tcp_ts: в Windows она работает, только если включены метки TCP (${WIN_TS_CMD}).`, !look.hideWinTs, (v) => { setLook({ hideWinTs: !v }); updateSide(); }),
        swRow('Анимации', newTag('look:anim'), 'Плавное появление страниц, меню и окон. Если в системе включено «уменьшить движение», их нет и так.', !look.noanim, (v) => setLook({ noanim: !v })))),
      pins))));
}

