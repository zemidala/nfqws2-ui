'use strict';
// Interface: page: the settings pages in style Z (Основное, Параметры запуска, Конфиг целиком, Откат и копии, Журнал,
// Отчёт для помощи, Оформление, О программе).
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ---------- Основное ----------

const ZS_VAR = { ISP_INTERFACE: 'интерфейс в интернет', NFQWS_EXTRA_ARGS: 'для каких сайтов обход', TCP_PORTS: 'TCP-порты', UDP_PORTS: 'UDP-порты', IPV6_ENABLED: 'IPv6', LOG_LEVEL: 'отладочный журнал' };
const ZS_MODE_INFO = {
  $MODE_LIST: 'Профили «HTTP/HTTPS» и «QUIC» по спискам трогают только сайты из ваших списков. Остальное идёт как есть.',
  $MODE_ALL: 'Обход для всего трафика этих профилей, кроме списка «Исключения». Новый заблокированный сайт откроется сам; сайт, которому обход мешает, добавляют в исключения.',
  $MODE_AUTO: 'Как «только из списков», и nfqws2 сам дописывает в «Автосписок» сайты, где увидел блокировку.',
};
const zsPortOk = (s) => {
  const m = /^(\d{1,5})(?::(\d{1,5}))?$/.exec(s);
  return !!m && [m[1], m[2] ?? m[1]].every((x) => +x >= 1 && +x <= 65535) && +m[1] <= +(m[2] ?? m[1]);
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
  const typed = {}, home = location.hash;
  let pressed = false, drawing = false;
  const PRESS = ['pointerdown', 'pointerup', 'pointercancel'];
  const press = (e) => {
    if (!page.isConnected) { PRESS.forEach((t) => document.removeEventListener(t, press, true)); return; }
    pressed = e.type === 'pointerdown';
  };
  PRESS.forEach((t) => document.addEventListener(t, press, true));
  const portText = (k) => (typed[k] ?? '').trim().replace(/[–-]/, ':');
  const takePort = (k) => {
    const val = portText(k);
    if (val && !zsPortOk(val)) return false;
    const list = zsPorts(vals[k]);
    if (val && !list.includes(val)) vals[k] = [...list, val].join(',');
    delete typed[k];
    return true;
  };
  const markDirty = () => setDirty(changed().length > 0 || Object.keys(typed).some((k) => portText(k)));
  const redrawSoon = () => {
    const label = (el) => el.getAttribute('aria-label') || el.textContent;
    const run = () => setTimeout(() => {
      if (!page.isConnected) return;
      if (location.hash !== home) { setTimeout(run, 200); return; }
      const at = page.contains(document.activeElement) ? document.activeElement : null;
      draw();
      if (at && !at.isConnected) [...page.querySelectorAll(at.tagName)].find((x) => label(x) === label(at))?.focus({ preventScroll: true });
    });
    if (pressed) document.addEventListener('pointerup', run, { once: true }); else run();
  };
  const saveAll = once({}, async () => {
    const wrong = Object.keys(typed).find((k) => !takePort(k));
    if (wrong) {
      draw();
      toast('Исправьте порт или сотрите его', { err: true });
      page.querySelector(`input[data-port="${wrong}"]`)?.focus();
      return;
    }
    const vars = {};
    for (const k of changed()) vars[k] = vals[k];
    if (!await saveVars(vars, 'основные настройки')) return;
    Object.assign(orig, vars);
    if (page.isConnected) {
      draw();
      if (S.dirty) toast('Сохранено.' + dirtyLeft());
    }
    await safeRestart();
    route();
  });

  const draw = () => {
    const cur = tokensOf(vals.ISP_INTERFACE);
    const a = auto();
    const missing = cur.filter((n) => !ifaces.some((x) => x.name === n));
    const same = a.length && a.every((n) => cur.includes(n));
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
      h('td', {}, h('span', { class: 'rd' })), h('td', { class: 'mono nowrap', text: x.name }),
      h('td', {}, h('div', { class: 'st-nm' }, h('span', { text: role(x) + (x.logical.length ? ', ' + x.logical.join(', ') : '') }), x.default.length ? h('small', { text: 'маршрут по умолчанию идёт сюда' }) : null)),
      h('td', { class: 'mono nowrap c-hide', text: x.ips[0] || '' }));
    };
    const missRows = missing.map((n) => h('tr', { class: 'on' }, h('td', {}, h('span', { class: 'rd' })), h('td', { class: 'mono nowrap', text: n }),
      h('td', {}, h('div', { class: 'st-nm' }, h('span', { class: 'status-bad', text: 'нет на этом роутере' }), h('small', { text: 'nfqws2 не увидит трафик через него' }))),
      h('td', { class: 'c-hide' }, btn('', () => toggle(n), 'small icon ghost', 'x', { title: 'Убрать из ISP_INTERFACE', 'aria-label': 'Убрать ' + n + ' из ISP_INTERFACE' }))));
    const ifCard = zsCard('Интерфейс в интернет', 'ISP_INTERFACE',
      ifaces.length || missing.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl st-t st-if' },
        h('thead', {}, h('tr', {}, h('th', {}), h('th', { text: 'Интерфейс' }), h('th', { class: 'st-grow', text: 'Что это' }), h('th', { class: 'c-hide', text: 'Адрес' }))),
        h('tbody', {}, missRows, (showAll ? [...main, ...rest] : main).map(ifRow))))
        : h('div', { class: 'zf-form' }, h('p', { class: 'zf-hint', text: 'Список интерфейсов роутера не получен. Текущее значение: ' + (vals.ISP_INTERFACE || 'не задано') })),
      h('div', { class: 'zy-foot' },
        rest.length ? btn(showAll ? 'Свернуть' : 'Ещё ' + plural(rest.length, 'интерфейс', 'интерфейса', 'интерфейсов'), () => { showAll = !showAll; draw(); }, 'small ghost', showAll ? 'up' : 'down') : null,
        a.length ? btn('Определить', () => { vals.ISP_INTERFACE = a.join(' '); draw(); }, 'small', 'wand', { title: 'Интерфейс маршрута по умолчанию: ' + a.join(', ') }) : null,
        h('span', { class: 'st-sub', text: a.length ? 'Обычно это интерфейс с маршрутом по умолчанию. Два провайдера — можно отметить оба.' : 'Маршрута по умолчанию нет — интернет на роутере не настроен?' })),
      hints('ISP_INTERFACE').length ? h('div', { class: 'zf-form' }, hints('ISP_INTERFACE')) : null);

    const portLine = (k, label) => {
      const list = zsPorts(vals[k]);
      const set = (arr) => { vals[k] = arr.join(','); draw(); };
      const box = h('div', { class: 'st-ports' });
      const field = () => {
        const inp = h('input', { class: 'input mono', style: 'width:170px;padding-inline:8px', placeholder: '443 или 5000:5010', 'aria-label': 'Добавить порт ' + label, 'data-port': k, value: typed[k] });
        inp.addEventListener('input', () => { typed[k] = inp.value; markDirty(); });
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') { delete typed[k]; draw(); }
          if (e.key !== 'Enter') return;
          e.preventDefault();
          const ok = takePort(k);
          draw();
          if (!ok) page.querySelector(`input[data-port="${k}"]`)?.focus();
        });
        inp.addEventListener('blur', () => {
          if (drawing || !(k in typed) || document.activeElement === inp) return;
          takePort(k);
          markDirty();
          redrawSoon();
        });
        return inp;
      };
      const add = k in typed ? field() : h('button', { class: 'chip add', type: 'button', text: '+ порт', onclick: () => {
        typed[k] = '';
        const inp = field();
        add.replaceWith(inp);
        inp.focus();
      } });
      const wrong = portText(k) && !zsPortOk(portText(k)) ? h('div', { class: 'hint error' }, levelIcon('error'), ' Порт — число от 1 до 65535 или диапазон 5000:5010') : null;
      box.append(...list.map((p) => h('span', { class: 'chip mono' }, p.replace(':', '–'), h('button', { class: 'x', type: 'button', text: '×', 'aria-label': 'Убрать ' + p, onclick: () => set(zsPorts(vals[k]).filter((x) => x !== p)) }))), add);
      return zsLine(true, label, box, wrong, hints(k));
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
    markDirty();
    const save = c.length ? h('div', { class: 'st-save' },
      h('div', { class: 'grow' }, h('b', { text: 'Изменено: ' + c.map((k) => ZS_VAR[k]).join(', ') }), h('span', { text: 'Применится после перезапуска nfqws2. Перед сохранением делается снимок.' })),
      btn('Отменить', () => { changed().forEach((k) => { vals[k] = orig[k]; }); Object.keys(typed).forEach((k) => delete typed[k]); setDirty(false); route(); }, 'ghost'),
      btn('Сохранить и перезапустить', saveAll, 'primary')) : null;
    drawing = true;
    page.replaceChildren(h('div', { class: 'vh' }, h('h1', { text: 'Основное' })), vd, tiles, modeCard, ifCard, portCard, restartCard, save);
    drawing = false;
  };
  draw();
  content.append(page);
}

// ---------- Параметры запуска ----------

const ZS_LUA_INFO = { 'nfqws-ui.lua': 'обучение (learn) от интерфейса' };

async function zPaneBase(content) {
  const [sys] = await Promise.all([api('sysinfo').catch(() => null), loadCatalog()]);
  let orig = tokensOf(S.conf.vars.NFQWS_BASE_ARGS).join('\n');
  let issues = (S.state.lint?.issues || []).filter((x) => x.var === 'NFQWS_BASE_ARGS');
  const help = h('div', { class: 'help' });
  const sug = createSuggest();
  const issBox = h('div', {});
  const page = h('div', { class: 'st-page' });
  const top = h('div', { class: 'st-col' });
  const saveBox = h('div', {});
  const relint = debounce(async (val) => {
    const r = await api('lint', { vars: { NFQWS_BASE_ARGS: val } }).catch(() => null);
    if (!r) return;
    issues = r.issues.filter((x) => x.var === 'NFQWS_BASE_ARGS');
    ed.setIssues(issues);
    showIss();
  }, 700);
  const changed = (val) => { setDirty(val !== orig); drawSave(val); relint(val); drawParts(); };
  const ed = codeEditor({ value: orig, mode: 'args', gutter: true, suggest: sug, maxHeight: 520,
    onInput: changed,
    onCaret: (pos, t) => { const tk = tokenize(t).map((x, i) => ({ ...x, i })).find((x) => pos >= x.start && pos <= x.end); renderHelp(help, tk ? helpFor(tk.text, pos - tk.start) : null, tk ? issues.filter((x) => x.tok === tk.i) : null); } });
  const setText = (text) => { ed.setValue(text); changed(text); };
  const addTok = (tok, needValue = false) => {
    const cur = ed.ta.value.replace(/\s+$/, '');
    const text = (cur ? cur + '\n' : '') + tok;
    setText(text);
    ed.ta.focus();
    ed.select(text.length, text.length);
    if (needValue) toast('Впишите значение после «=»');
  };
  const dropTok = (tok) => setText(tokensOf(ed.ta.value).filter((t) => t !== tok).join('\n'));
  const pick = (label, items, onPick) => h('select', { class: 'select dd-fit', 'aria-label': label, disabled: !items.length, onchange: (e) => { const x = items[e.target.selectedIndex - 1]; e.target.selectedIndex = 0; if (x) onPick(x); } },
    h('option', { text: items.length ? label : label + ' — всё уже добавлено' }), items.map((x) => h('option', { text: x.text })));
  const fileState = (path, dir, list) => {
    if (!sys) return ['skip', 'список файлов роутера не получен'];
    if (path.replace(/\/[^/]*$/, '') !== dir) return ['skip', 'файл вне папки ' + dir + ' — не проверяется'];
    return list.includes(base(path)) ? ['ok', 'файл на месте'] : ['bad', 'файла нет на роутере'];
  };
  const tblOf = (head, rows) => h('div', { class: 'scroll' }, h('table', { class: 'tbl st-t' }, h('thead', {}, h('tr', {}, head.map(([t, cls]) => h('th', { class: cls || null, text: t })))), h('tbody', {}, rows)));

  function drawParts() {
    const toks = tokensOf(ed.ta.value);
    const luaToks = toks.filter((t) => t.startsWith('--lua-init=@'));
    const blobToks = toks.filter((t) => t.startsWith('--blob='));
    const luaOn = luaToks.map((t) => base(t.slice(12)));
    const blobNames = blobToks.map((t) => t.slice(7).split(':')[0]);
    const blobFiles = blobToks.map((t) => base(t.replace(/^[^@]*@/, '')));
    const usedSet = new Set(S.conf?.blobs_used || []);
    const lua = luaToks.map((t) => [t, t.slice(12), ...fileState(t.slice(12), sys?.lua_dir, sys?.lua || [])]);
    const blobs = blobToks.map((t) => [t, t.slice(7).split(':')[0], t.replace(/^[^@]*@/, ''), ...(t.includes(':@') ? fileState(t.replace(/^[^@]*@/, ''), sys?.blob_dir, sys?.blobs || []) : ['skip', 'блоб задан значением, без файла'])]);
    const missing = [...lua, ...blobs].filter((x) => x[x.length - 2] === 'bad');
    const n = lua.length + blobs.length;
    const fileOf = (m) => base(m[0].replace(/^[^@]*@/, ''));
    const vd = missing.length
      ? zCheckVerdict('bad', 'параметры запуска', missing.length === 1 ? 'Нет файла ' + fileOf(missing[0]) : `Нет ${plural(missing.length, 'файла', 'файлов', 'файлов')}: ${missing.map(fileOf).join(', ')}`,
        'nfqws2 не запустится с этим конфигом: при запуске он загружает ' + (missing.length === 1 ? 'файл, которого' : 'файлы, которых') + ' нет на роутере. Уберите ' + (missing.length === 1 ? 'строку' : 'строки') + ' или верните ' + (missing.length === 1 ? 'файл' : 'файлы') + '.',
        [btn(missing.length === 1 ? 'Убрать строку' : 'Убрать строки', () => setText(tokensOf(ed.ta.value).filter((t) => !missing.some((m) => m[0] === t)).join('\n')), '', 'x')])
      : !sys ? zCheckVerdict('skip', 'параметры запуска', 'Файлы не проверены', 'Список файлов роутера не получен. Здесь меняют редко: при обновлении nfqws2 или по совету из чата.')
        : zCheckVerdict(n ? 'ok' : 'warn', 'параметры запуска', n ? 'Скрипты и блобы на месте' : 'Lua-скрипты не подключены',
          (!n ? 'Стратегии --lua-desync без них работать не будут.' : n === 1 ? 'Файл, который nfqws2 загружает при запуске, есть на роутере.' : `Все ${plural(n, 'файл', 'файла', 'файлов')}, которые nfqws2 загружает при запуске, есть на роутере.`) + ' Здесь меняют редко: при обновлении nfqws2 или по совету из чата.');
    const luaRows = lua.map(([t, path, k, tip]) => h('tr', { class: 'has-btn' }, h('td', { class: 'c-l' }, phLamp(k, tip)), h('td', { class: 'mono nowrap', text: base(path) }),
      h('td', { class: 'mut' }, ...((info) => info ? [info, k === 'bad' ? h('small', { class: 'status-bad', text: 'файла нет: nfqws2 не запустится' }) : null]
        : [k === 'bad' ? h('span', { class: 'status-bad', text: 'файла нет: nfqws2 не запустится' }) : ''])(LUA_INFO[base(path)] || ZS_LUA_INFO[base(path)])),
      h('td', { class: 'c-act' }, h('div', { class: 'st-acts' }, btn('', () => dropTok(t), 'small icon ghost', 'x', { title: 'Убрать из параметров запуска', 'aria-label': 'Убрать ' + base(path) })))));
    const blobRows = blobs.map(([t, n, path, k, tip]) => h('tr', { class: 'has-btn' }, h('td', { class: 'c-l' }, phLamp(k, tip)), h('td', { class: 'mono nowrap', text: n }),
      h('td', { class: 'mono' }, base(path), usedSet.has(n) ? null : h('small', { text: 'не используется в стратегиях' }), k === 'bad' ? h('small', { class: 'status-bad', text: 'файла нет: nfqws2 не запустится' }) : null),
      h('td', { class: 'c-act' }, h('div', { class: 'st-acts' }, btn('', () => dropTok(t), 'small icon ghost', 'x', { title: 'Убрать из параметров запуска', 'aria-label': 'Убрать ' + n })))));
    const luaAdd = sys ? pick('+ lua-скрипт', sys.lua.filter((f) => !luaOn.includes(f)).map((f) => ({ f, text: f + (LUA_INFO[f] ? ' — ' + LUA_INFO[f] : '') })), (x) => addTok('--lua-init=@' + sys.lua_dir + '/' + x.f)) : null;
    const blobAdd = sys ? pick('+ блоб', sys.blobs.filter((f) => !blobFiles.includes(f)).map((f) => ({ f, text: f })),
      (x) => { let n = x.f.replace(/\.[^.]+$/, '').replace(/[^\w-]/g, '_'); while (blobNames.includes(n)) n += '_2'; addTok('--blob=' + n + ':@' + sys.blob_dir + '/' + x.f); toast('Блоб «' + n + '» — это имя подставляется в шаги: blob=' + n); }) : null;
    top.replaceChildren(vd,
      zsCard(lua.length ? 'Lua-скрипты, ' + lua.length : 'Lua-скрипты', 'загружаются при запуске',
        lua.length ? tblOf([[''], ['Файл'], ['Что это', 'st-grow'], ['']], luaRows) : h('div', { class: 'zf-form' }, h('p', { class: 'zf-hint status-warn', text: 'Не подключены — стратегии --lua-desync работать не будут.' })),
        h('div', { class: 'zy-foot' }, luaAdd, h('span', { class: 'st-sub', text: 'В списке — скрипты из папки lua, которых ещё нет в параметрах.' }))),
      zsCard(blobs.length ? 'Блобы, ' + blobs.length : 'Блобы', 'имена для шагов стратегий: blob=…',
        blobs.length ? tblOf([[''], ['Имя'], ['Файл', 'st-grow'], ['']], blobRows) : h('div', { class: 'zf-form' }, h('p', { class: 'zf-hint', text: 'Блобов нет.' })),
        h('div', { class: 'zy-foot' }, blobAdd, h('span', { class: 'st-sub', text: sys ? `В папке блобов ${plural(sys.blobs.length, 'файл', 'файла', 'файлов')}. Блоб с именем можно подставлять в шаги: blob=${blobNames[0] || 'имя'}.` : 'Блоб с именем можно подставлять в шаги: blob=имя.' }))));
  }
  const paramAdd = () => {
    const used = new Set(tokensOf(ed.ta.value).map((t) => t.replace(/^--/, '').split('=')[0]));
    const SKIP = ['user', 'uid', 'qnum', 'lua-init', 'blob', 'daemon', 'pidfile', 'dry-run', 'debug', 'bind-fix4', 'bind-fix6', 'version', 'help', 'intercept', 'fwmark'];
    const opts = Object.entries(S.catalog?.help?.options || {}).filter(([n, o]) => o.global && !SKIP.includes(n) && !used.has(n));
    return pick('+ параметр', opts.map(([n, o]) => ({ n, o, text: o.syntax + (o.desc ? ' — ' + o.desc.slice(0, 70) : '') })), (x) => addTok('--' + x.n + (x.o.value ? '=' : ''), x.o.value));
  };
  const foot = h('div', { class: 'st-ed-foot' });
  const drawFoot = () => foot.replaceChildren(h('span', { text: 'Поставьте курсор на аргумент — ниже появится справка из nfqws2.' }), h('span', { class: 'grow' }), paramAdd(), copyBtn(() => ed.ta.value, 'Копировать', 'small ghost'));
  const saveAll = once({}, async () => {
    const sent = ed.ta.value;
    if (!await saveVars({ NFQWS_BASE_ARGS: sent }, 'параметры запуска')) return;
    orig = sent;
    if (ed.ta.isConnected) {
      setDirty(ed.ta.value !== orig);
      drawSave(ed.ta.value);
      if (S.dirty) toast('Сохранено.' + dirtyLeft());
    }
    await safeRestart();
    route();
  });
  function drawSave(val) {
    drawFoot();
    saveBox.replaceChildren(val === orig ? '' : h('div', { class: 'st-save' },
      h('div', { class: 'grow' }, h('b', { text: 'Изменено: параметры запуска' }), h('span', { text: 'Применится после перезапуска nfqws2. Перед сохранением делается снимок.' })),
      btn('Отменить', () => { setDirty(false); route(); }, 'ghost'),
      btn('Сохранить и перезапустить', saveAll, 'primary')));
  }
  const showIss = () => issBox.replaceChildren(issuesListEl(issues, (x) => { const t = tokenize(ed.ta.value)[x.tok]; if (t) ed.select(t.start, t.end); }));
  ed.setIssues(issues);
  showIss();
  drawParts();
  drawSave(orig);
  renderHelp(help, null);
  page.append(h('div', { class: 'vh' }, h('h1', { text: 'Параметры запуска' })), top,
    zsCard('Текст', 'NFQWS_BASE_ARGS', h('div', { class: 'zf-form' }, ed.el, sug.el, issBox, help), foot),
    saveBox);
  content.append(page);
}

// ---------- Откат и копии (История изменений + Резервные копии) ----------

// A small menu beside a table row: fixed to the window, so a scrolling table does not clip it
function zsRowMenu(title, items) {
  const pop = h('div', { class: 'menu-list', hidden: true, role: 'menu', style: 'position:fixed' });
  const close = () => { pop.hidden = true; document.removeEventListener('click', outside, true); window.removeEventListener('scroll', close, true); };
  const outside = (e) => { if (!pop.contains(e.target) && !b.contains(e.target)) close(); };
  const b = btn('', (e) => {
    e.stopPropagation();
    if (!pop.hidden) { close(); return; }
    pop.replaceChildren(...items().map(([label, fn, attrs = {}]) => h('button', { type: 'button', role: 'menuitem', text: label, onclick: () => { close(); fn(); }, ...attrs })));
    pop.hidden = false;
    const r = b.getBoundingClientRect(), w = pop.offsetWidth;
    pop.style.top = Math.round(r.bottom + 4) + 'px';
    pop.style.left = Math.round(Math.max(8, Math.min(r.right - w, innerWidth - w - 8))) + 'px';
    document.addEventListener('click', outside, true);
    window.addEventListener('scroll', close, true);
  }, 'small ghost icon', 'more', { 'aria-haspopup': 'menu', 'aria-label': title, 'data-tip': title });
  return h('span', { class: 'menu' }, b, pop);
}

const ZS_SRC = { 'интерфейс': 'через интерфейс', 'вне интерфейса': 'вне интерфейса', 'обновление пакета': 'обновление пакета', 'восстановление': 'восстановление' };

async function zPaneRollback(content, r, tab0) {
  const [snaps, hist] = await Promise.all([api('snapshots'), api('history_log', { limit: 300 })]);
  const R = snaps.remote, c = snaps.settings.remote, st = R.state || {};
  const now = routerNow();
  const total = hist.total ?? hist.items.length;
  const allFiles = hist.files || [...new Set(hist.items.map((e) => e.file).filter((f) => f !== '*'))].sort();
  const firstTs = hist.first_ts ?? hist.items.at(-1)?.ts;
  const sortEdits = (items) => [...items].sort((a, b) => b.ts - a.ts);
  const edits = sortEdits(hist.items);
  let shown = { items: edits, total };
  const loadFile = async (file) => {
    if (!file) { shown = { items: edits, total }; return; }
    const x = await api('history_log', { file, limit: 300 });
    shown = { items: sortEdits(x.items), total: x.total ?? x.items.length };
  };
  const nasBad = R.on && st.error;
  let tab = r.q.get('tab') || tab0;
  let fileF = r.q.get('file') || '', srcF = 'all', kindF = 'all';
  if (fileF) await loadFile(fileF);
  const open = new Set();
  const page = h('div', { class: 'st-page' });
  const left = h('div', { class: 'st-col' });
  const right = h('div', { class: 'st-col' });

  const snapNow = async () => {
    const note = await askText('Создать снимок', { hint: 'Подпись к снимку (необязательно):', ok: 'Создать', empty: true });
    if (note === null) return;
    if (await guarded(() => api('snapshot_create', { note }), 'Снимок создан')) route(true);
  };
  const testNas = async () => {
    const x = await guarded(() => api('remote_test'));
    if (x) toast('Связь есть' + (x.count != null ? ` · на NAS ${plural(x.count, 'снимок', 'снимка', 'снимков')}` : ''));
  };
  const lastSnap = snaps.items[0];
  const lastEdit = edits[0];
  const editText = (e) => e.file === '*' ? e.note : [e.file === 'nfqws2.conf' ? 'Конфиг' : listName(e.file), e.to === null ? 'удалён' : e.from === null ? 'создан' : null, e.note].filter(Boolean).join(': ');
  const editWhen = lastEdit ? `Последняя правка — ${fmtDay(lastEdit.ts).toLowerCase()}, ${ZS_SRC[lastEdit.source] || lastEdit.source}.` : 'Правок конфига и списков пока не было.';
  const snapWhen = lastSnap ? ` Снимок делается каждый день и перед каждой правкой${R.on ? ', все уходят на NAS' : ''}; последний — ${fmtDay(lastSnap.ts).toLowerCase()} в ${fmtTime(lastSnap.ts)}.` : ' Снимков пока нет.';
  const vd = nasBad ? zCheckVerdict('warn', 'откат и копии', 'Вернуться есть куда, но NAS не отвечает', `Последняя отправка не удалась${st.error_ts ? ' ' + fmtAgo(now - st.error_ts) : ''}: ${st.error}. Снимки делаются и копятся на роутере. ` + editWhen, [btn('Проверить связь', testNas)])
    : !lastSnap && !lastEdit ? zCheckVerdict('info', 'откат и копии', 'Возвращаться пока не к чему', 'Правок ещё не было, снимков тоже. Первый снимок появится перед первой правкой и каждую ночь.', [btn('Создать снимок', snapNow, '', 'plus')])
      : zCheckVerdict('ok', 'откат и копии', 'Есть к чему вернуться', editWhen + snapWhen, [btn('Создать снимок', snapNow, '', 'plus')]);

  const u = S.state.undo, rb = S.state.rollback;
  const way = (n, k, title, text, b) => h('div', { class: 'st-way' }, h('small', { text: n + ' · ' + k }), h('b', { text: title }), h('span', {}, ...[].concat(text)), b);
  const nt = isNewF('backup:rollback') ? NEW_TAG() : null;
  for (const p of ['backup', 'hist']) seenPage(p);
  const ways = zsCard('Если что-то перестало работать', nt ? h('span', {}, 'от мягкого к сильному ', nt) : 'от мягкого к сильному', h('div', { class: 'st-ways' },
    way(1, 'Одну правку', 'Отменить последнюю правку', u ? [u.note || 'последнее изменение', u.files?.length ? ' · ' : '', u.files?.length ? h('code', { text: u.files.join(', ') }) : ''] : 'Отменять нечего: правок через интерфейс ещё не было.',
      btn('Отменить', () => undoLast(true), '', 'undo', { disabled: !u })),
    way(2, 'Всё после проверки', 'Вернуть рабочее состояние', rb?.files.length ? [`Как было на ${fmtDate(rb.since)}, до правок после последней проверки: `, h('code', { text: rb.files.join(', ') })] : 'После последнего перезапуска правок не было — возвращать нечего. Кнопка появится после правки.',
      btn('Вернуть', rollbackToWorking, 'ghost', 'undo', { disabled: !rb?.files.length })),
    way(3, 'На любой день', 'Восстановить снимок', `Конфиг, списки и блобы целиком — на момент снимка. ${snaps.local} на роутере${R.stored ? `, ${R.stored} на NAS` : ''}${snaps.items.length ? ', с ' + fmtDay(snaps.items.at(-1).ts).toLowerCase() : ''}.`,
      btn('Выбрать снимок', () => { tab = 'snaps'; drawLeft(); left.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 'ghost', null, { disabled: !snaps.items.length })),
    way(4, 'С нуля', 'Вернуть как при установке', `Конфиг и списки — как ${firstTs ? fmtDay(firstTs).toLowerCase() : 'в начале истории'}, когда интерфейс начал вести историю. Свои новые списки останутся.`,
      btn('Вернуть…', resetInitial, 'danger ghost', 'undo'))));

  const tools = (...kids) => h('div', { class: 'st-tools' }, ...kids);
  const segOf = (label, opts, cur, set) => h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label }, opts.map(([v, t]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(v === cur), class: v === cur ? 'on' : null, text: t, onclick: () => { set(v); drawLeft(); } })));
  const tblOf = (head, rows) => h('div', { class: 'scroll' }, h('table', { class: 'tbl st-t' }, h('thead', {}, h('tr', {}, head.map(([t, cls]) => h('th', { class: cls || null, text: t })))), h('tbody', {}, rows)));

  function editsCard() {
    const files = allFiles;
    const list = shown.items.filter((e) =>(srcF === 'all' || (srcF === 'ui') === (e.source === 'интерфейс')));
    const rows = [];
    let day = '';
    for (const e of list) {
      const d = fmtDay(e.ts);
      if (d !== day) { day = d; rows.push(h('tr', { class: 'st-day' }, h('td', { colspan: 5 }, h('span', { class: 'pill ok' }, h('span', { class: 'dot' }), d)))); }
      const diff = h('div', { class: 'st-diff', hidden: !open.has(e.id) });
      if (open.has(e.id)) api('history_diff', { id: e.id }).then((df) => diff.replaceChildren(renderDiff(diffLines(df.from ?? '', df.to ?? '')))).catch(() => diff.replaceChildren('Не удалось загрузить изменения'));
      const hasFile = e.file !== '*';
      rows.push(h('tr', { class: 'has-btn' }, h('td', { class: 'num st-time', text: fmtTime(e.ts) }),
        h('td', {}, h('div', { class: 'st-nm' }, h('b', { text: editText(e) }), hasFile ? h('small', { class: 'mono', text: e.file }) : null, diff)),
        h('td', { class: 'mut c-hide', text: ZS_SRC[e.source] || e.source }),
        h('td', { class: 'c-hide' }, e.n_added || e.n_removed ? h('span', { class: 'st-pm' }, h('span', { class: 'p', text: '+' + (e.n_added || 0) }), ' ', h('span', { class: 'm', text: '−' + (e.n_removed || 0) })) : null),
        h('td', { class: 'c-act' }, h('div', { class: 'st-acts' }, hasFile ? btn(open.has(e.id) ? 'Свернуть' : 'Что изменилось', () => { open.has(e.id) ? open.delete(e.id) : open.add(e.id); drawLeft(); }, 'small ghost', open.has(e.id) ? 'up' : 'down') : null,
          hasFile && e.path ? btn('Откатить', async () => {
            if (!await ask(`Вернуть ${e.file} к состоянию до этого изменения (${fmtDate(e.ts)})? Текущая версия останется в истории.`, 'Откатить')) return;
            if (await guarded(() => api('history_revert', { id: e.id }), 'Изменение откачено')) route(true);
          }, 'small ghost', 'undo') : null))));
    }
    const fileSel = h('select', { class: 'select', 'aria-label': 'Файл', onchange: async (ev) => { fileF = ev.target.value; await guarded(() => loadFile(fileF)); drawLeft(); } },
      h('option', { value: '', text: 'Все файлы' }), files.map((f) => h('option', { value: f, text: f, selected: f === fileF })));
    return h('section', { class: 'zy-box z-fit' }, h('div', { class: 'zy-h' }, h('h2', { text: total ? 'Правки, ' + total : 'Правки' }), h('span', { text: 'конфиг и списки' + (firstTs ? ' · с ' + fmtDay(firstTs).toLowerCase() : '') })),
      tools(fileSel, segOf('Откуда', [['all', 'Все'], ['ui', 'Через интерфейс'], ['out', 'Вне интерфейса']], srcF, (v) => { srcF = v; }), h('span', { class: 'grow' }),
        h('span', { class: 'st-sub', text: 'Правки по SSH и при обновлении пакета тоже видны.' })),
      rows.length ? tblOf([['Время'], ['Что', 'st-grow'], ['Откуда', 'c-hide st-src'], ['Строк', 'c-hide st-lines'], ['']], rows)
        : h('div', { class: 'zf-form' }, h('p', { class: 'zf-hint', text: edits.length ? 'Под этот выбор правок нет.' : 'Изменений пока нет. Здесь появятся все правки конфига и списков: через интерфейс, по SSH и при обновлении пакета.' })),
      shown.total > shown.items.length ? h('div', { class: 'zf-form' }, h('p', { class: 'zf-hint', text: `Показаны последние ${shown.items.length} из ${shown.total}.` })) : null);
  }

  function snapsCard() {
    const reason = { 'перед изменением': 'before', 'ежедневный': 'daily' };
    const list = snaps.items.filter((e) => kindF === 'all' || reason[e.reason] === kindF);
    const where = (e) => e.local && e.remote ? 'роутер и NAS' : e.local ? (R.on ? 'роутер, ждёт отправки' : 'роутер') : e.remote_elsewhere ? 'другой NAS' : e.remote_unknown ? 'NAS не проверен' : 'NAS';
    const cmp = (e) => e.partial ? 'без конфига и списков: восстановить нечего' : e.differs === null ? (e.local ? 'сравнить нельзя: старый снимок' : 'сравнить — после загрузки с NAS')
      : e.differs.length ? 'отличается: ' + e.differs.map(base).join(', ') : 'как сейчас';
    const restore = async (e) => {
      const gone = e.extra?.length ? `\n\nУдалятся (их не было в снимке): ${e.extra.map(base).join(', ')}.` : e.extra ? '' : '\n\nСписки и блобы, которых не было в снимке, удалятся.';
      if (!await ask(`Вернуть конфиг и списки к снимку от ${fmtDate(e.ts)}? Текущее состояние сохранится отдельным снимком.${gone}`, 'Восстановить')) return;
      const x = await guarded(() => api('snapshot_restore', { id: e.id }));
      if (x) { toast(restoredText(x, 'Снимок совпадает с текущим состоянием')); route(true); }
    };
    const kind = { 'ежедневный': '', 'перед изменением': 'info', 'перед обновлением nfqws2': 'info', 'перед восстановлением': 'warn', 'вручную': 'ok' };
    const cmpLvl = (e) => e.partial || e.differs === null ? '' : e.differs.length ? 'warn' : 'ok';
    const rows = [];
    let day = '';
    for (const e of list) {
      const d = fmtDay(e.ts);
      if (d !== day) { day = d; rows.push(h('tr', { class: 'st-day' }, h('td', { colspan: 6 }, h('span', { class: 'pill ok' }, h('span', { class: 'dot' }), d)))); }
      rows.push(snapRow(e));
    }
    function snapRow(e) {
      return h('tr', { class: 'has-btn' }, h('td', { class: 'num st-time', text: fmtTime(e.ts) }),
      h('td', {}, h('div', { class: 'st-nm' }, h('span', { class: 'st-nm-tag' }, h('span', { class: 'st-tag ' + (kind[e.reason] ?? ''), text: e.reason })), e.note ? h('small', { text: e.note }) : null, e.pinned ? h('small', { text: 'закреплён: не удаляется с роутера' }) : null)),
      h('td', { class: 'c-hide st-cmp' }, h('span', { class: 'st-cmp-t ' + cmpLvl(e) }, cmpLvl(e) ? h('i', { class: 'zlamp ' + cmpLvl(e) }) : null, cmp(e))),
      h('td', { class: 'c-hide st-where' }, h('span', { class: 'st-tag' + (e.local ? ' ok' : ''), text: where(e) })),
      h('td', { class: 'num c-hide st-size', text: fmtBytes(e.size) }),
      h('td', { class: 'c-act' }, h('div', { class: 'st-acts' },
        btn('Сравнить', () => compareSnapshot(e), 'small ghost', null, { disabled: e.available === false || e.partial || !e.differs?.length }),
        btn('Восстановить', () => restore(e), 'small ghost', 'undo', { disabled: e.available === false || e.partial || e.differs !== null && !e.differs.length }),
        zsRowMenu('Скачать, закрепить, удалить', () => [
          ['Скачать', () => { location.href = 'api.php?download=' + e.id; }, { disabled: e.available === false, title: e.available === false ? 'Снимка нет на роутере, а его копия на NAS сейчас недоступна' : null }],
          [e.pinned ? 'Открепить' : 'Закрепить на роутере', async () => { await guarded(() => api('snapshot_pin', { id: e.id, pinned: !e.pinned })); route(); }],
          ['Удалить с роутера', () => deleteSnapshots([e], R), { disabled: !e.local, title: e.local ? null : 'Только на NAS — на роутере удалять нечего' }],
        ]))));
    }
    return h('section', { class: 'zy-box z-fit' }, h('div', { class: 'zy-h' }, h('h2', { text: snaps.items.length ? 'Снимки, ' + snaps.items.length : 'Снимки' }), newTag('backup:delete'),
      h('span', { text: `${snaps.local} на роутере${R.stored ? ` · ${R.stored} на NAS` : ''}` })),
      tools(segOf('Какие', [['all', 'Все'], ['before', 'Перед правками'], ['daily', 'Ежедневные']], kindF, (v) => { kindF = v; }), h('span', { class: 'grow' }), btn('Создать снимок', snapNow, 'small', 'plus')),
      rows.length ? tblOf([['Время'], ['Почему', 'st-why'], ['По сравнению с текущим', 'c-hide st-grow'], ['Где', 'c-hide st-where'], ['Размер', 'c-hide st-size'], ['']], rows)
        : h('div', { class: 'zf-form' }, h('p', { class: 'zf-hint', text: snaps.items.length ? 'Под этот выбор снимков нет.' : 'Снимков пока нет.' })));
  }

  const lanes = {};
  let drawn = null;
  function drawLeft() {
    if (left.querySelector('.scroll.sb-lane')) lanes[drawn] = innerWidth + 'x' + innerHeight;
    drawn = tab;
    const hash = tab === 'snaps' ? '#/settings/backup' : '#/settings/hist';
    if (location.hash.split('?')[0] !== hash) { history.replaceState(null, '', hash); S.shownHash = location.hash; }
    left.replaceChildren(h('nav', { class: 'subtabs st-tabs', role: 'tablist', 'aria-label': 'Что показать' },
      [['edits', 'Правки', total, '#/settings/hist'], ['snaps', 'Снимки', snaps.items.length, '#/settings/backup']].map(([v, t, n, href]) =>
        h('a', { href, role: 'tab', 'aria-selected': String(v === tab), class: v === tab ? 'on' : null, onclick: (e) => { e.preventDefault(); tab = v; drawLeft(); } },
          t, n ? h('span', { class: 'st-tab-n', text: n }) : null))),
    tab === 'snaps' ? snapsCard() : editsCard());
    if (lanes[tab] === innerWidth + 'x' + innerHeight) left.querySelector('.scroll')?.classList.add('sb-keep');
  }

  function nasCard() {
    const on = !!c.enabled;
    const sub = !R.tool ? 'нет ssh-клиента' : !on ? 'выключено' : nasBad ? 'не отвечает' : 'включено';
    const state = !R.tool ? [phLamp('bad', 'нет ssh-клиента'), ' На роутере нет ssh-клиента: нужен dbclient (dropbear) или ssh (OpenSSH).']
      : !on ? [phLamp('skip', 'выключено'), ' Отправка выключена — снимки хранятся только на роутере.']
        : nasBad ? [phLamp('bad', 'NAS не отвечает'), ` Последняя отправка не удалась${st.error_ts ? ' ' + fmtAgo(now - st.error_ts) : ''}: ${st.error}${R.pending ? ` Ждут отправки: ${R.pending}.` : ''} Снимки копятся на роутере и уйдут, когда NAS ответит.`]
          : [phLamp('ok', 'работает'), ` Каждый новый снимок уходит на NAS.${st.ok ? ' Последняя отправка ' + fmtAgo(now - st.ok) + '.' : ''} На NAS ${plural(R.stored, 'снимок', 'снимка', 'снимков')}.${R.pending ? ` Ждут отправки: ${R.pending}.` : ''}`];
    return zsCard('Копии на NAS', sub,
      h('div', { class: 'st-x' }, h('p', {}, ...state), on && c.host ? h('p', { class: 'st-mut mono st-addr' }, `${c.user}@${c.host}:${c.port}`, h('br'), c.dir) : null),
      h('div', { class: 'zy-foot' },
        on ? btn('Проверить связь', testNas, 'small', null, { disabled: !R.pub }) : null,
        on ? btn('Отправить', async () => {
          const x = await guarded(() => api('remote_push'));
          if (x) { x.error ? toast('Не отправлено: ' + x.error, { err: true }) : toast(x.busy ? 'Отправка уже идёт' : `Отправлено снимков: ${x.sent}`); route(); }
        }, 'small ghost', null, { disabled: !R.on }) : null,
        btn(S.zsNasEdit ? 'Свернуть' : on ? 'Изменить' : 'Подключить NAS', () => { S.zsNasEdit = !S.zsNasEdit; drawRight(); }, on ? 'small ghost' : 'small', S.zsNasEdit ? 'up' : on ? 'edit' : null, { disabled: !R.tool, 'aria-expanded': String(!!S.zsNasEdit) })),
      S.zsNasEdit ? zsRemoteForm(snaps) : h('div', { class: 'st-x' }, h('p', { class: 'st-sub', text: 'Ключ роутера и команда для NAS нужны один раз, при подключении: они откроются по «' + (on ? 'Изменить' : 'Подключить NAS') + '».' })));
  }

  function keepCard() {
    if (R.on) {
      const keep = h('select', { class: 'select', 'aria-label': 'Оставлять на роутере', onchange: async (ev) => {
        if (await guarded(() => api('remote_set', { enabled: true, host: c.host, port: c.port, user: c.user, dir: c.dir, keep_local: ev.target.value }), 'Сохранено')) route();
      } }, [...new Set([3, 5, 10, 20, 50, Number(c.keep_local)])].filter(Number.isFinite).sort((a, b) => a - b).map((n) => h('option', { value: n, text: String(n), selected: n === Number(c.keep_local) })));
      return zsCard('Хранение на роутере', snaps.dir, h('div', { class: 'zf-form' },
        zsLine(false, 'Оставлять', h('div', { class: 'row' }, keep, h('span', { class: 'zf-hint', text: 'последних снимков, плюс закреплённые и ещё не отправленные' }))),
        h('p', { class: 'muted', text: `Остальные хранятся только на NAS. Сейчас на роутере ${plural(snaps.local, 'снимок', 'снимка', 'снимков')}, ${fmtBytes(snaps.total)}.` })));
    }
    const maxDays = h('input', { class: 'input num', type: 'number', min: 1, max: 3650, value: snaps.settings.max_days, style: 'width:90px', 'aria-label': 'Хранить дней' });
    const maxCount = h('input', { class: 'input num', type: 'number', min: 5, max: 500, value: snaps.settings.max_count, style: 'width:90px', 'aria-label': 'Не больше снимков' });
    return zsCard('Хранение на роутере', snaps.dir, h('div', { class: 'zf-form' },
      zsLine(false, 'Хранить', h('div', { class: 'row' }, maxDays, h('span', { class: 'zf-hint', text: 'дней' }))),
      zsLine(false, 'Не больше', h('div', { class: 'row' }, maxCount, h('span', { class: 'zf-hint', text: 'снимков' }))),
      h('p', { class: 'muted', text: `Снимок — конфиг, все списки, блобы и настройки интерфейса. Сейчас на роутере ${plural(snaps.local, 'снимок', 'снимка', 'снимков')}, ${fmtBytes(snaps.total)}.` })),
      h('div', { class: 'zy-foot' }, btn('Применить', async () => { if (await guarded(() => api('settings_set', { snapshots: { max_count: maxCount.value, max_days: maxDays.value } }), 'Сохранено')) route(); }, 'small')));
  }

  function archiveCard() {
    const fileInput = h('input', { type: 'file', accept: '.tar.gz,.tgz,application/gzip', hidden: true, onchange: async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      if (!await ask(`Восстановить конфиг и списки из «${f.name}»? Текущее состояние сохранится снимком. Списки и блобы, которых нет в архиве, удалятся.`, 'Восстановить')) { e.target.value = ''; return; }
      const fd = new FormData();
      fd.append('archive', f);
      const x = await fetch('api.php?upload=restore', { method: 'POST', body: fd, credentials: 'same-origin' });
      const j = await x.json().catch(() => ({}));
      if (!x.ok) { toast(j.error || 'Не удалось восстановить', { err: true }); return; }
      toast(restoredText(j, 'Архив совпадает с текущим состоянием'));
      route(true);
    } });
    return zsCard('Архив на этом компьютере', null,
      h('div', { class: 'st-x' }, h('p', { class: 'muted', text: 'Всё, что в снимке, одним файлом .tar.gz — на ПК или телефон, с которого открыт интерфейс. Из него же можно восстановить.' })),
      h('div', { class: 'zy-foot' }, h('a', { class: 'btn small', href: 'api.php?download=current' }, icon('download'), h('btn-l', {}, 'Скачать архив')),
        h('label', { class: 'btn small ghost' }, icon('upload'), h('btn-l', {}, 'Восстановить из файла'), fileInput)));
  }

  function drawRight() { right.replaceChildren(nasCard(), keepCard(), archiveCard()); }

  drawLeft();
  drawRight();
  page.append(h('div', { class: 'vh' }, h('h1', { text: 'Откат и копии' })), vd, ways, h('div', { class: 'st-wide' }, left, right));
  content.append(page);
}

// NAS connection: address, key of the router, the one-time command for the NAS side
function zsRemoteForm(data) {
  const R = data.remote, c = data.settings.remote;
  const f = {};
  const field = (k, label, value, attrs = {}, hint = null) => {
    f[k] = h('input', { class: 'input', value: value ?? '', spellcheck: 'false', autocapitalize: 'off', 'aria-label': label, ...attrs });
    return zsLine(!!hint, label, f[k], hint ? h('p', { class: 'zf-hint', text: hint }) : null);
  };
  const on = c.enabled;
  const save = async (enabled, quiet) => {
    const r = await guarded(() => api('remote_set', { enabled, host: f.host.value.trim(), port: f.port.value.trim(), user: f.user.value.trim(), dir: f.dir.value.trim(), keep_local: c.keep_local }), quiet ? null : 'Сохранено');
    if (r && !quiet) route();
    return r;
  };
  const st = R.state || {};
  return h('div', { class: 'zf-form st-nas' },
    field('host', 'Адрес', c.host, { class: 'input mono', placeholder: 'адрес NAS в домашней сети' }),
    field('port', 'Порт ssh', c.port, { type: 'number', min: 1, max: 65535, style: 'width:110px' }),
    field('user', 'Пользователь', c.user, { class: 'input mono', placeholder: 'имя пользователя на NAS' }),
    field('dir', 'Папка на NAS', c.dir, { class: 'input mono', placeholder: '/volume1/папка/для/снимков' }, 'Полный путь. Другую папку роутер выбрать не сможет — она записывается в разрешение ключа на NAS.'),
    zsLine(true, 'Ключ роутера', R.pub
      ? [h('code', { class: 'mono st-key', text: R.pub }),
        h('div', { class: 'row' }, copyBtn(() => R.pub),
          btn('Удалить ключ', async () => {
            if (!await ask('Удалить ключ роутера?\n\nОтправка на NAS перестанет работать' + (c.enabled ? ' и выключится' : '') + ': чтобы вернуть её, понадобятся новый ключ и команда на NAS ещё раз.', 'Удалить', 'danger')) return;
            if (await guarded(() => api('remote_key_del'), 'Ключ удалён')) route();
          }, 'small ghost', 'trash'), newTag('backup:keydel')),
        h('p', { class: 'zf-hint', text: 'Этим ключом роутер сам заходит на NAS и кладёт туда снимки. Войти по нему на роутер нельзя.' })]
      : [h('div', { class: 'row' }, btn('Создать ключ', async () => { if (await guarded(() => api('remote_key'), 'Ключ создан')) route(); }, 'small', 'plus', { disabled: !R.tool })),
        h('p', { class: 'zf-hint', text: 'Нужен, только чтобы отправлять снимки на NAS. Войти по нему на роутер нельзя.' })]),
    R.pub ? zsLine(true, 'Команда для NAS', R.setup
      ? [h('details', { open: !(R.on && st.ok && !st.error) }, h('summary', { class: 'zf-hint', text: 'Выполнить один раз под этим пользователем на NAS (по ssh): кладёт скрипт приёма снимков и разрешает ключ роутера только для него.' }),
        h('textarea', { class: 'input mono', rows: 6, readonly: true, style: 'width:100%;resize:vertical;font-size:var(--fs-xs)', text: R.setup })),
        h('div', { class: 'row' }, copyBtn(() => R.setup, 'Копировать команду', 'small ghost'))]
      : h('p', { class: 'zf-hint', text: 'Укажите папку на NAS и сохраните — здесь появится команда для NAS.' })) : null,
    h('div', { class: 'row' }, btn(on ? 'Сохранить' : 'Сохранить и включить', () => save(true, false), 'primary small'),
      btn('Проверить связь', async () => {
        if (!(await save(on, true))) return;
        const r = await guarded(() => api('remote_test'));
        if (r) toast('Связь есть' + (r.count != null ? ` · на NAS ${plural(r.count, 'снимок', 'снимка', 'снимков')}` : ''));
      }, 'small ghost', null, { disabled: !R.pub }),
      on ? btn('Выключить отправку', () => save(false, false), 'small ghost', 'power') : null));
}
