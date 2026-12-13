'use strict';
// Interface: page: the settings pages in style Z (Основное, Параметры запуска, Конфиг целиком, Откат и копии, Журнал,
// Отчёт для помощи, Оформление, О программе).
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

const zsCard = (title, sub, ...body) => h('section', { class: 'zy-box' }, h('div', { class: 'zy-h' }, h('h2', { text: title }), sub ? (typeof sub === 'string' ? h('span', { text: sub }) : sub) : null), ...body);
const zsLine = (top, label, ...body) => h('div', { class: 'cf-line' + (top ? ' cf-top' : '') }, h('span', { class: 'cf-lbl au', text: label }), h('div', { class: 'au-set grow' }, ...body));
const zsSw = (on, label, onclick) => h('button', { class: 'sw', type: 'button', role: 'switch', 'aria-checked': String(!!on), 'aria-label': label, onclick });
const zsPage = (title, ...body) => h('div', { class: 'st-page' }, h('div', { class: 'vh' }, h('h1', { text: title })), ...body);

// ---------- Основное ----------

const ZS_VAR = { ISP_INTERFACE: 'интерфейс в интернет', NFQWS_EXTRA_ARGS: 'для каких сайтов обход', TCP_PORTS: 'TCP-порты', UDP_PORTS: 'UDP-порты', IPV6_ENABLED: 'IPv6', LOG_LEVEL: 'отладочный журнал' };
const ZS_MODE_INFO = {
  $MODE_LIST: 'Профили «HTTP/HTTPS» и «QUIC» по спискам трогают только сайты из ваших списков. Остальное идёт как есть.',
  $MODE_ALL: 'Обход для всего трафика этих профилей, кроме списка «Исключения». Новый заблокированный сайт откроется сам; сайт, которому обход мешает, добавляют в исключения.',
  $MODE_AUTO: 'Как «только из списков», и nfqws2 сам дописывает в «Автосписок» сайты, где увидел блокировку.',
};
const zsPorts = (s) => (s || '').split(',').map((x) => x.trim()).filter(Boolean);

async function zPaneBasic(content) {
  const sys = await api('sysinfo').catch(() => null);
  const v = S.conf.vars;
  const orig = { ...v };
  const vals = { ISP_INTERFACE: v.ISP_INTERFACE, NFQWS_EXTRA_ARGS: v.NFQWS_EXTRA_ARGS, TCP_PORTS: v.TCP_PORTS, UDP_PORTS: v.UDP_PORTS, IPV6_ENABLED: v.IPV6_ENABLED, LOG_LEVEL: v.LOG_LEVEL };
  const iss = (k) => (S.state.lint?.issues || []).filter((x) => x.var === k);
  const hints = (k) => iss(k).map((x) => h('div', { class: 'hint ' + x.level }, levelIcon(x.level), ' ', x.msg, fixButton(x)));
  const changed = () => Object.keys(vals).filter((k) => vals[k] !== orig[k]);
  const ifaces = sys?.ifaces || [];
  const auto = () => {
    const d = ifaces.filter((x) => x.default.length && x.usable);
    const direct = d.filter((x) => x.kind !== 'tunnel');
    return (direct.length ? direct : d).map((x) => x.name);
  };
  const used = S.state.lists.filter((l) => l.used.length);
  const modeName = (m) => (MODES.find((x) => x[0] === m) || [m, 'свой: ' + m])[1];
  const page = h('div', { class: 'st-page' });
  let showAll = false;

  const draw = () => {
    const cur = tokensOf(vals.ISP_INTERFACE);
    const a = auto();
    const missing = cur.filter((n) => !ifaces.some((x) => x.name === n));
    const same = a.length && a.join(' ') === cur.join(' ');
    const errs = Object.keys(vals).flatMap((k) => iss(k)).filter((x) => x.level === 'error');
    const after = changed().length ? ' Изменения здесь вступают в силу после сохранения и перезапуска nfqws2.' : ' Изменения здесь вступают в силу после перезапуска nfqws2.';
    const modeDesc = { $MODE_LIST: 'обход — для сайтов из списков', $MODE_ALL: 'обход — для всех сайтов, кроме исключений', $MODE_AUTO: 'обход — для сайтов из списков и найденных автоматически' }[vals.NFQWS_EXTRA_ARGS] || 'режим основного профиля задан вручную';
    const vd = !sys ? zCheckVerdict('skip', 'настройки nfqws2', 'Список интерфейсов роутера не получен', 'Настройки ниже можно менять, но проверить интерфейс в интернет не удалось.' + after)
      : missing.length ? zCheckVerdict('bad', 'настройки nfqws2', 'nfqws2 не видит трафик', `Интерфейса ${missing.join(', ')} нет на этом роутере. Отметьте интерфейс в интернет ниже.` + after)
        : errs.length ? zCheckVerdict('warn', 'настройки nfqws2', 'В настройках есть ошибки', errs.map((x) => x.msg).join(' ') + after)
          : !same && a.length ? zCheckVerdict('warn', 'настройки nfqws2', 'Интерфейс не совпадает с маршрутом в интернет', `Маршрут по умолчанию идёт через ${a.join(', ')}, а nfqws2 слушает ${cur.join(', ') || 'ничего'}. Трафик в интернет может идти мимо nfqws2.` + after)
            : zCheckVerdict('ok', 'настройки nfqws2', 'nfqws2 получает нужный трафик', `Интерфейс совпадает с маршрутом в интернет, ${modeDesc}.` + after);
    const tcp = zsPorts(vals.TCP_PORTS), udp = zsPorts(vals.UDP_PORTS);
    const tiles = zCheckTiles([
      [missing.length ? 'bad' : same ? 'ok' : a.length ? 'warn' : '', 'Интерфейс в интернет', cur.join(' ') || 'не задан', missing.length ? 'нет на роутере' : same ? 'совпадает с маршрутом' : a.length ? 'маршрут через ' + a.join(', ') : 'маршрут не найден', true],
      ['', 'Для каких сайтов', { $MODE_LIST: 'из списков', $MODE_ALL: 'все, кроме исключ.', $MODE_AUTO: 'списки + авто' }[vals.NFQWS_EXTRA_ARGS] || 'свой режим',
        vals.NFQWS_EXTRA_ARGS !== orig.NFQWS_EXTRA_ARGS ? 'будет после сохранения' : `${plural(used.length, 'список', 'списка', 'списков')}, ${fmtNum(used.reduce((s, l) => s + l.entries, 0))} записей`],
      ['', 'Порты в nfqws2', `TCP ${tcp.length} · UDP ${udp.length}`, 'диапазоны считаются одним'],
      ['', 'IPv6', vals.IPV6_ENABLED === '1' ? 'включён' : 'выключен', vals.IPV6_ENABLED === '1' ? 'IPv6 тоже идёт в nfqws2' : 'IPv6 идёт мимо nfqws2'],
    ]);

    const opts = h('div', { class: 'st-opts', role: 'radiogroup', 'aria-label': 'Для каких сайтов обход' }, MODES.map(([m, t]) => {
      const on = vals.NFQWS_EXTRA_ARGS === m;
      return h('button', { type: 'button', class: 'st-opt' + (on ? ' on' : ''), role: 'radio', 'aria-checked': String(on), onclick: () => { vals.NFQWS_EXTRA_ARGS = m; draw(); } },
        h('span', { class: 'rd' }), h('b', { text: t }), h('span', { text: ZS_MODE_INFO[m] || '' }),
        on && m !== '$MODE_ALL' && used.length ? h('em', { text: `сейчас: ${plural(used.length, 'список', 'списка', 'списков')}, ${fmtNum(used.reduce((s, l) => s + l.entries, 0))} записей` }) : null);
    }));
    const modeCard = zsCard('Для каких сайтов обход', 'режим основного профиля', opts,
      MODES.some((x) => x[0] === vals.NFQWS_EXTRA_ARGS) ? null : h('div', { class: 'zf-form' }, h('p', { class: 'zf-hint', text: 'Сейчас в конфиге свой режим: ' + modeName(vals.NFQWS_EXTRA_ARGS) + '. Выбор карточки заменит его.' })),
      hints('NFQWS_EXTRA_ARGS').length ? h('div', { class: 'zf-form' }, hints('NFQWS_EXTRA_ARGS')) : null);

    const KIND = { ethernet: 'порт', ppp: 'PPPoE', tunnel: 'туннель', bridge: 'мост', wifi: 'Wi-Fi' };
    const role = (x) => [x.default.length ? 'интернет' : KIND[x.kind] || x.kind || 'интерфейс', x.up ? null : 'выключен'].filter(Boolean).join(', ');
    const toggle = (n) => { vals.ISP_INTERFACE = (cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n]).join(' '); draw(); };
    const main = ifaces.filter((x) => x.usable || cur.includes(x.name));
    const rest = ifaces.filter((x) => !main.includes(x));
    const ifRow = (x) => {
      const on = cur.includes(x.name);
      return h('tr', { class: on ? 'on' : null, role: 'checkbox', 'aria-checked': String(on), tabindex: 0, style: 'cursor:pointer', title: on ? 'Убрать из ISP_INTERFACE' : 'Добавить в ISP_INTERFACE',
        onclick: () => toggle(x.name), onkeydown: (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(x.name); } } },
      h('td', {}, h('span', { class: 'rd' })), h('td', { class: 'mono', text: x.name }),
      h('td', {}, h('div', { class: 'st-nm' }, h('span', { text: role(x) + (x.logical.length ? ', ' + x.logical.join(', ') : '') }), x.default.length ? h('small', { text: 'маршрут по умолчанию идёт сюда' }) : null)),
      h('td', { class: 'mono c-hide', text: x.ips[0] || '' }));
    };
    const missRows = missing.map((n) => h('tr', { class: 'on' }, h('td', {}, h('span', { class: 'rd' })), h('td', { class: 'mono', text: n }),
      h('td', {}, h('div', { class: 'st-nm' }, h('span', { class: 'status-bad', text: 'нет на этом роутере' }), h('small', { text: 'nfqws2 не увидит трафик через него' }))),
      h('td', { class: 'c-hide' }, btn('Убрать', () => toggle(n), 'small ghost'))));
    const ifCard = zsCard('Интерфейс в интернет', 'ISP_INTERFACE',
      ifaces.length || missing.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl st-t st-if' },
        h('thead', {}, h('tr', {}, h('th', {}), h('th', { text: 'Интерфейс' }), h('th', { text: 'Что это' }), h('th', { class: 'c-hide', text: 'Адрес' }))),
        h('tbody', {}, missRows, (showAll ? [...main, ...rest] : main).map(ifRow))))
        : h('div', { class: 'zf-form' }, h('p', { class: 'zf-hint', text: 'Список интерфейсов роутера не получен. Текущее значение: ' + (vals.ISP_INTERFACE || 'не задано') })),
      h('div', { class: 'zy-foot' },
        rest.length ? btn(showAll ? 'Скрыть ' + plural(rest.length, 'интерфейс', 'интерфейса', 'интерфейсов') : 'Ещё ' + plural(rest.length, 'интерфейс', 'интерфейса', 'интерфейсов'), () => { showAll = !showAll; draw(); }, 'small ghost') : null,
        a.length ? btn('Определить автоматически', () => { vals.ISP_INTERFACE = a.join(' '); draw(); }, 'small', null, { title: 'Интерфейс маршрута по умолчанию: ' + a.join(', ') }) : null,
        h('span', { class: 'st-sub', text: a.length ? 'Обычно это интерфейс с маршрутом по умолчанию. Два провайдера — можно отметить оба.' : 'Маршрута по умолчанию нет — интернет на роутере не настроен?' })),
      hints('ISP_INTERFACE').length ? h('div', { class: 'zf-form' }, hints('ISP_INTERFACE')) : null);

    const portLine = (k, label) => {
      const list = zsPorts(vals[k]);
      const set = (arr) => { vals[k] = arr.join(','); draw(); };
      const box = h('div', { class: 'st-ports' });
      const add = h('button', { class: 'chip add', type: 'button', text: '+ порт', onclick: () => {
        const inp = h('input', { class: 'input mono', style: 'width:170px;padding-inline:8px', placeholder: '443 или 5000:5010', 'aria-label': 'Добавить порт ' + label });
        const done = () => {
          const val = inp.value.trim().replace(/[–-]/, ':');
          if (!val) { draw(); return; }
          if (!/^\d{1,5}(:\d{1,5})?$/.test(val)) { toast('Порт — число или диапазон 5000:5010', { err: true }); inp.focus(); return; }
          if (!list.includes(val)) set([...list, val]); else draw();
        };
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } else if (e.key === 'Escape') draw(); });
        inp.addEventListener('blur', () => { if (!inp.value.trim()) draw(); });
        add.replaceWith(inp);
        inp.focus();
      } });
      box.append(...list.map((p, i) => h('span', { class: 'chip mono' }, p.replace(':', '–'), h('button', { class: 'x', type: 'button', text: '×', 'aria-label': 'Убрать ' + p, onclick: () => set(list.filter((_, j) => j !== i)) }))), add);
      return zsLine(true, label, box, hints(k));
    };
    const portCard = zsCard('Какой трафик отдавать nfqws2', 'правила межсетевого экрана', h('div', { class: 'zf-form' },
      portLine('TCP_PORTS', 'TCP-порты'), portLine('UDP_PORTS', 'UDP-порты'),
      zsLine(false, 'IPv6', h('div', { class: 'row' }, zsSw(vals.IPV6_ENABLED === '1', 'Обрабатывать IPv6', () => { vals.IPV6_ENABLED = vals.IPV6_ENABLED === '1' ? '0' : '1'; draw(); }),
        h('span', { class: 'zf-hint', text: vals.IPV6_ENABLED === '1' ? 'включено: IPv6-соединения тоже идут в nfqws2' : 'выключено: IPv6-соединения идут мимо nfqws2' })), hints('IPV6_ENABLED')),
      h('p', { class: 'muted', text: 'Порт, который не разбирает ни один профиль, — лишняя нагрузка: такой порт подсветится здесь и в «Проблемах» с кнопкой «Убрать».' })));

    const rc = S.state.ui?.restart_check !== false;
    const rcSel = h('select', { class: 'select', 'aria-label': 'После перезапуска', onchange: async (e) => {
      const val = e.target.value === '1';
      if (!await guarded(() => api('settings_set', { restart_check: val }), 'Сохранено')) { e.target.value = rc ? '1' : '0'; return; }
      S.state.ui.restart_check = val;
      updateChrome();
      updateSide();
      draw();
    } }, h('option', { value: '0', text: 'Без проверки', selected: !rc }), h('option', { value: '1', text: 'Проверять сайты мониторинга 3 минуты', selected: rc }));
    const logs = (S.state.logs?.files || []).filter((x) => x.used > 0);
    const big = logs.some((x) => x.used >= S.state.logs.warn);
    const dbg = vals.LOG_LEVEL === '1';
    const restartCard = zsCard('Перезапуск и отладка', null, h('div', { class: 'zf-form' },
      zsLine(true, 'После перезапуска', h('div', { class: 'row' }, rcSel, newTag('basic:restart')),
        h('p', { class: 'zf-hint', text: rc
          ? '«Перезапустить» проверяет сайты из мониторинга и ждёт подтверждения 3 минуты: если сайты перестали открываться или вы не подтвердили, изменения откатятся сами.'
          : '«Перезапустить» сразу применяет конфиг. Отката нет: если новый конфиг сломает обход, вернуть можно из «Отката и копий». С проверкой роутер сам вернёт прежний конфиг, если сайты мониторинга перестанут открываться.' })),
      zsLine(false, 'Отладочный журнал', h('div', { class: 'row' }, zsSw(dbg, 'Отладочный журнал', () => { vals.LOG_LEVEL = dbg ? '0' : '1'; draw(); }),
        h('span', { class: 'zf-hint', text: (dbg ? 'включён' : 'выключен') + '. Подробный вывод nfqws2 — только на время поиска проблемы: сильно нагружает журнал.' })),
        logs.length ? h('p', { class: 'zf-hint' + (big ? ' status-warn' : '') }, 'Сейчас: ' + logs.map((x) => `${x.name} — ${fmtBytes(x.used)}`).join(', ') + ` (${LOG_DIR_HINT}). Больше 50 МБ — подрезается до 1 МБ автоматически. `, h('a', { href: PAGES.log[0], text: 'Журнал' })) : null,
        hints('LOG_LEVEL'))));

    const c = changed();
    setDirty(c.length > 0);
    const save = c.length ? h('div', { class: 'st-save' },
      h('div', { class: 'grow' }, h('b', { text: 'Изменено: ' + c.map((k) => ZS_VAR[k]).join(', ') }), h('span', { text: 'Применится после перезапуска nfqws2. Перед сохранением делается снимок.' })),
      btn('Отменить', () => { setDirty(false); route(); }, 'ghost'),
      btn('Сохранить и перезапустить', async () => {
        const vars = {};
        for (const k of c) vars[k] = vals[k];
        if (!await saveVars(vars, 'основные настройки')) return;
        setDirty(false);
        await safeRestart();
        route();
      }, 'primary')) : null;
    page.replaceChildren(h('div', { class: 'vh' }, h('h1', { text: 'Основное' })), vd, tiles, modeCard, ifCard, portCard, restartCard, save);
  };
  draw();
  content.append(page);
}
