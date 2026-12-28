'use strict';
// Interface: page: checking someone else's config.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ============ Чужой конфиг: проверить целиком, не ставя ============
// Конфиги из чатов проверяются на проверочной очереди рядом с рабочим nfqws2 и сравниваются с текущим.

const CFG_DRAFT = [];   // добавленные, но ещё не проверенные конфиги: живут, пока открыта вкладка

async function viewCfg(main) {
  const z = getLook().variant === 'z';
  const mon = (S.state.monitor?.sites || []).map((x) => x.host);
  const sites = h('input', { class: 'input mono grow', value: mon.join(', '), placeholder: 'сайты через запятую, например rutracker.org, youtube.com', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Сайты для проверки' });
  const chips = h('div', { class: z ? 'cf-list grow' : 'row' });
  const out = h('div', { class: 'stack' }, skel(1, 4));
  const startBtn = btn('Проверить', start, 'primary', 'play');
  const withMine = h('input', { type: 'checkbox', id: 'cfg-mine', checked: true });
  const mineSw = h('button', { class: 'sw', type: 'button', role: 'switch', 'aria-checked': 'true', 'aria-label': 'Проверить и текущий конфиг', onclick: () => {
    mineSw.setAttribute('aria-checked', String(mineSw.getAttribute('aria-checked') !== 'true'));
    if (!last || last.state === 'idle') zDraw(last);
  } });
  const mineOn = () => z ? mineSw.getAttribute('aria-checked') === 'true' : withMine.checked;
  const hostsOf = () => sites.value.split(/[\s,;]+/).map((x) => x.trim().replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '')).filter(Boolean);
  const vdBox = h('div', { class: 'stack' });
  let last = null;
  let detail = false;

  const drawChips = () => {
    if (z) {
      chips.replaceChildren(...CFG_DRAFT.map((c, i) => h('span', { class: 'cf-item' }, c.name,
        h('button', { type: 'button', title: 'Убрать', 'aria-label': 'Убрать ' + c.name, onclick: () => { CFG_DRAFT.splice(i, 1); drawChips(); } }, '×'))),
      CFG_DRAFT.length ? null : h('span', { class: 'sm muted', text: 'Пока ничего не добавлено.' }));
      if (!last || ['idle', 'error'].includes(last.state) || (last.busy && !['running', 'starting'].includes(last.state))) zDraw(last);
      return;
    }
    chips.replaceChildren(...CFG_DRAFT.map((c, i) => h('span', { class: 'chip accent' }, c.name,
      h('button', { class: 'x', type: 'button', 'aria-label': 'Убрать ' + c.name, onclick: () => { CFG_DRAFT.splice(i, 1); drawChips(); } }, '×'))),
    CFG_DRAFT.length ? null : h('span', { class: 'sm muted', text: 'Пока ничего не добавлено.' }));
  };
  const add = (name, text) => {
    if (CFG_DRAFT.length >= 10) { toast('Не больше 10 конфигов за раз', { err: true }); return false; }
    CFG_DRAFT.push({ name: name.trim() || 'Конфиг ' + (CFG_DRAFT.length + 1), text });
    drawChips();
    return true;
  };
  const addText = () => {
    const ta = h('textarea', { class: 'input mono', rows: 10, style: 'width:100%;resize:vertical', placeholder: 'Вставьте содержимое nfqws2.conf целиком', spellcheck: 'false' });
    const nm = h('input', { class: 'input', placeholder: 'Имя, например «из чата» (необязательно)', style: 'max-width:320px' });
    const bg = modal('Конфиг текстом', h('div', { class: 'stack modal-b' }, ta, nm,
      h('p', { class: 'sm faint', text: 'Пути под этот роутер поправятся сами. Конфиг, в котором кроме переменных есть команды, проверяться не будет.' })),
    btn('Добавить', () => { if (!ta.value.trim()) { toast('Вставьте текст конфига', { err: true }); return; } if (add(nm.value, ta.value)) bg.close(); }, 'primary'));
    ta.focus();
  };
  const addUrl = () => {
    const u = h('input', { class: 'input mono', placeholder: 'https://raw.githubusercontent.com/…/nfqws2.conf', style: 'width:100%', autocapitalize: 'off', spellcheck: 'false' });
    const bg = modal('Конфиг по ссылке', h('div', { class: 'stack modal-b' }, u,
      h('p', { class: 'sm faint', text: 'Ссылка на сам файл. Для GitHub подойдёт и ссылка на страницу файла (…/blob/…) — роутер возьмёт его текст.' })),
    btn('Скачать', async () => {
      const r = await guarded(() => api('cfg_fetch', { url: u.value.trim() }));
      if (r && add('', r.text)) bg.close();
    }, 'primary'));
    u.focus();
  };
  // Files are read in the browser and go through the same checks as a config fetched by link
  const CFG_FILE_MAX = 65536;   // = CFG_TEXT_MAX in api.php
  const fileInput = h('input', { type: 'file', accept: '.conf,.txt,text/plain', multiple: true, hidden: true, onchange: async () => {
    for (const f of fileInput.files) {
      const bad = (why) => toast(`«${f.name}»: ${why}`, { err: true });
      if (f.size > CFG_FILE_MAX) { bad(`больше ${CFG_FILE_MAX / 1024} КБ — это не nfqws2.conf`); continue; }
      const text = (await f.text()).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
      if (text.includes('\0') || !/^[ \t]*NFQWS_\w+=/m.test(text)) { bad('не текст конфига nfqws2 (нет переменных NFQWS_…)'); continue; }
      if (!add(f.name.replace(/\.(conf|txt)$/i, ''), text)) break;
    }
    fileInput.value = '';
  } });

  if (z) {
    sites.addEventListener('input', () => { if (!last || last.state === 'idle') zDraw(last); });
    main.append(h('div', { class: 'vh' }, h('h1', { text: 'Готовые конфиги' })), vdBox,
      h('section', { class: 'zy-box cf-box' }, h('div', { class: 'zy-h' }, h('h2', { text: 'Что проверить' })), h('div', { class: 'zf-form' },
        h('p', { class: 'muted', text: 'Роутер запустит каждый конфиг отдельным nfqws2 на проверочных соединениях, откроет одни и те же сайты и сравнит с вашим текущим. Ваш конфиг и трафик при этом не меняются.' }),
        h('div', { class: 'cf-line' }, h('span', { class: 'cf-lbl', text: 'Конфиги' }), chips, newTag('cfg:file'),
          btn('Вставить', addText, 'small', 'paste'), btn('По ссылке', addUrl, 'small', 'link'),
          btn('Из файла', () => fileInput.click(), 'small', 'upload', { title: 'Файл .conf или .txt с компьютера или телефона, можно несколько' }), fileInput),
        h('div', { class: 'cf-line' }, h('span', { class: 'cf-lbl', text: 'Сайты' }), sites),
        h('div', { class: 'cf-line' }, h('span', { class: 'cf-lbl', text: 'Сравнение' }), h('span', { class: 'cf-sw grow' }, mineSw, 'проверить и текущий конфиг', newTag('cfg:mine'))),
        h('div', { class: 'zf-foot' }, startBtn, h('span', { text: 'Каждый сайт — до трёх раз. Обычно 1–3 минуты на конфиг. Без текущего проверка короче на один конфиг, но сравнения не будет.' })))),
      out);
    drawChips();
    poll();
    return;
  }
  main.append(
    h('div', { class: 'vh' }, h('h1', { text: 'Готовые конфиги' })),
    panel(null, null,
      h('p', { text: 'Проверьте конфиг из чата раньше, чем ставить его вместо своего. Роутер запустит каждый отдельным nfqws2 на проверочных соединениях, откроет одни и те же сайты и сравнит с вашим текущим конфигом (если галочка «Сравнение» стоит). Ваш конфиг и трафик при этом не меняются.' }),
      h('div', { class: 'row cfg-add' }, h('b', { class: 'grow', text: 'Конфиги для проверки' }), newTag('cfg:file'),
        h('span', { class: 'cfg-btns' }, btn('Вставить', addText, 'small', 'paste'), btn('По ссылке', addUrl, 'small', 'link'),
          btn('Из файла', () => fileInput.click(), 'small', 'upload', { title: 'Файл .conf или .txt с компьютера или телефона, можно несколько' })), fileInput),
      chips,
      h('div', { class: 'frow' }, h('span', { class: 'lbl', text: 'Сайты' }), sites),
      h('div', { class: 'frow' }, h('span', { class: 'lbl', text: 'Сравнение' }), h('div', { class: 'stack lines' },
        h('label', { class: 'chk' }, withMine, 'проверить и текущий конфиг', newTag('cfg:mine')),
        h('span', { class: 'sm muted', text: 'Чтобы видеть, лучше или хуже ваш. Без него проверка короче на один конфиг, но сравнения не будет.' }))),
      h('div', { class: 'row' }, startBtn, h('span', { class: 'sm muted grow note-wide', text: 'Каждый сайт — до трёх раз. Обычно 1–3 минуты на конфиг.' }))),
    out);
  drawChips();

  async function start() {
    if (!CFG_DRAFT.length) { toast('Добавьте хотя бы один конфиг', { err: true }); return; }
    const hosts = hostsOf();
    if (!hosts.length) { toast('Укажите сайты для проверки', { err: true }); return; }
    if (!await guarded(() => api('cfg_start', { configs: CFG_DRAFT, hosts, mine: mineOn() }))) return;
    poll();
  }
  function poll() {
    pollTest(async () => {
      if (!out.isConnected) return false;
      const s = await api('cfg_get').catch(() => null);
      if (!s) return true;
      draw(s);
      return ['running', 'starting'].includes(s.state);
    }, 2000);
  }

  const score = (c) => c.skip ? -1 : c.opened;
  function draw(s) {
    if (z) { zDraw(s); return; }
    last = s;
    const running = ['running', 'starting'].includes(s.state);
    startBtn.disabled = running || !!s.busy;
    // brought up to date in place (morph): cards and the table fill in while the check runs, nothing blinks
    if (s.busy && !running) { morphKids(out, [keyed(notice('info', 'Сейчас идёт подбор или другая проверка', 'Проверку конфигов можно запустить, когда она закончится.'), 'busy')]); return; }
    if (s.state === 'idle') { morphKids(out, []); return; }
    if (s.state === 'error') { morphKids(out, [keyed(notice('bad', 'Проверка не удалась', s.error || ''), 'error')]); return; }
    const all = s.configs || [];
    const mine = all.find((c) => c.mine);
    const theirs = all.filter((c) => !c.mine).sort((a, b) => score(b) - score(a) || (a.ms ?? 1e9) - (b.ms ?? 1e9));
    const hosts = (s.sites || []).map((x) => x.host);
    const total = hosts.length;
    const failed = (c) => hosts.filter((x) => c.per?.[x] && !(c.per[x].ok > 0 && c.per[x].ok === c.per[x].tries));
    const card = (c) => {
      const bad = failed(c);
      const why = (x) => `${x} (${c.per[x].reason || c.per[x].ok + ' из ' + c.per[x].tries})`;
      const better = mine && !c.mine && !c.skip && !mine.skip ? hosts.filter((x) => failed(mine).includes(x) && !bad.includes(x)) : [];
      const worse = mine && !c.mine && !c.skip && !mine.skip ? bad.filter((x) => !failed(mine).includes(x)) : [];
      const tag = c.mine || c.skip || !mine || mine.skip ? null
        : c.opened > mine.opened ? h('span', { class: 'chip ok', text: 'лучше вашего' }) : c.opened === mine.opened ? h('span', { class: 'chip', text: 'как ваш' }) : h('span', { class: 'chip bad', text: 'хуже вашего' });
      return h('div', { class: 'cfg-card' + (tag && c.opened > mine.opened ? ' best' : ''), 'data-key': (c.mine ? 'mine:' : 'cfg:') + c.name },
        h('div', { class: 'stack lines' },
          h('div', { class: 'row', style: 'gap:8px' }, h('b', { text: c.name }), tag),
          c.skip ? h('div', { class: 'sm', style: 'color:var(--warn)', text: c.skip }) : [
            // что не открылось: то, что хуже вашего, — отдельной красной строкой; общее с вашим — серым
            !bad.length ? h('div', { class: 'sm muted', text: 'Открылись все сайты' }) : null,
            worse.length ? h('div', { class: 'sm', style: 'color:var(--bad)', text: 'У вас открываются, а с ним нет: ' + worse.map(why).join(', ') }) : null,
            bad.length > worse.length ? h('div', { class: 'sm muted', text: (c.mine || !mine || mine.skip ? 'Не открылись: ' : 'Не открылись, как и у вас: ') + bad.filter((x) => !worse.includes(x)).map(why).join(', ') }) : null,
            better.length ? h('div', { class: 'sm', style: 'color:var(--ok)', text: 'Открылись, а у вас нет: ' + better.join(', ') }) : null],
          c.changes?.length ? h('div', { class: 'sm faint', text: 'Поправлено под этот роутер: ' + plural(c.changes.length, 'изменение', 'изменения', 'изменений'), title: c.changes.join('\n') }) : null,
          !c.mine && !c.skip && c.warnings ? h('div', { class: 'sm faint', text: `Проверка конфига: ${plural(c.warnings, 'замечание', 'замечания', 'замечаний')} — видны после применения на странице «Конфиг целиком»` }) : null),
        h('div', { class: 'row cfg-act' },
          c.skip ? null : h('div', { class: 'cfg-score' }, h('b', { text: `${c.opened}/${total}` }), h('span', { class: 'cfg-bar' }, h('i', { style: `width:${total ? Math.round(c.opened / total * 100) : 0}%` })),
            c.ms ? h('span', { class: 'sm faint', text: c.ms + ' мс' }) : null),
          !c.mine && !c.skip && c.text ? btn('Применить', () => apply(c), 'small' + (tag && c.opened > mine.opened ? ' primary' : ''), 'ok') : null,
          !c.mine && c.profiles?.length ? btn('Профили…', () => profiles(c), 'small') : null));
    };
    const table = () => h('div', { class: 'scroll', 'data-key': 'tbl' }, h('table', { class: 'tbl cfg-tbl' },
      h('thead', {}, h('tr', {}, h('th', { text: 'Сайт' }), h('th', { text: 'без обхода' }), [mine, ...theirs].filter(Boolean).map((c) => h('th', { text: c.name })))),
      h('tbody', {}, (s.sites || []).map((x) => h('tr', {}, h('td', { class: 'mono' }, x.host, x.dns_pin ? [' ', chip('DNS подменяет адрес', 'warn')] : null),
        h('td', { class: 'sm ' + (x.baseline?.ok ? 'ok' : 'muted'), text: x.baseline?.ok ? (x.dns_pin ? 'открывается по настоящему адресу' : 'открывается') : (x.baseline?.reason || '—') }),
        [mine, ...theirs].filter(Boolean).map((c) => {
          const p = c.per?.[x.host];
          if (!p) return h('td', { class: 'sm faint', text: c.skip ? 'не проверен' : '—' });
          const ok = p.ok > 0 && p.ok === p.tries;
          return h('td', { class: 'sm ' + (ok ? 'ok' : 'bad'), text: ok ? `${p.ok}/${p.tries}` + (p.ms ? ` · ${p.ms} мс` : '') : (p.reason || `${p.ok}/${p.tries}`) });
        }))))));
    morphKids(out, [
      keyed(podkopNote(s), 'podkop'),
      keyed(running ? h('section', { class: 'panel' }, h('div', { class: 'row' }, h('span', { class: 'spin' }), h('b', { text: 'Проверяю конфиги' }), h('span', { class: 'grow' }),
        h('span', { class: 'sm muted num', text: s.total ? `${s.done} из ${s.total}` : 'запуск…' }), btn('Остановить', () => api('test_stop'), 'small danger', 'stop')),
        s.current ? h('p', { class: 'sm muted', text: 'Сейчас: ' + s.current }) : null) : null, 'run'),
      keyed(all.length ? panel('Итог', h('span', { class: 'row' }, h('span', { class: 'sm muted', text: (s.finished ? fmtDate(s.finished) + ' · ' : '') + plural(total, 'сайт', 'сайта', 'сайтов') }),
        btn(detail ? 'Свернуть' : 'По сайтам', () => { detail = !detail; draw(last); }, 'small ghost', detail ? 'up' : 'down')),
      h('div', { class: 'stack' }, ...theirs.map(card), mine ? card(mine) : null),
      detail ? table() : null,
      h('p', { class: 'sm faint', text: 'Сайт считается открытым, если открылся каждый раз. «Применить» ставит конфиг целиком: снимок, перезапуск с проверкой мониторинга и откат, если сайты перестанут открываться или вы не подтвердите за 3 минуты. «Профили…» — взять из конфига отдельный профиль, остальное у вас не меняется.', 'data-key': 'note' })) : null, 'result')]);
  }

  // Z: verdict, tiles and the site × config table; before a check the tiles show what will run
  function zDraw(s) {
    last = s;
    const running = ['running', 'starting'].includes(s?.state);
    startBtn.disabled = running || !!s?.busy;
    const busy = s?.busy && !running;
    const pre = !s || busy || ['idle', 'error'].includes(s.state);
    const ph = pre ? 'idle' : running ? 'run' : 'res';
    const hosts = pre || !(s.sites || []).length ? hostsOf() : s.sites.map((x) => x.host);
    const siteRows = pre || !(s.sites || []).length ? hosts.map((host) => ({ host })) : s.sites;
    const total = hosts.length;
    const all = pre ? [...CFG_DRAFT.map((c) => ({ name: c.name })), ...(mineOn() ? [{ name: 'мой', mine: true }] : [])] : s.configs || [];
    const okAt = (c, x) => c.per?.[x] && c.per[x].ok > 0 && c.per[x].ok === c.per[x].tries;
    const opened = (c) => hosts.filter((x) => okAt(c, x)).length;
    const doneN = (c) => hosts.filter((x) => c.per?.[x]).length;
    const fin = (c) => !!c.skip || (total > 0 && doneN(c) === total);
    const mine = all.find((c) => c.mine);
    const theirs = all.filter((c) => !c.mine).sort((a, b) => (b.skip ? -1 : opened(b)) - (a.skip ? -1 : opened(a)) || (a.ms ?? 1e9) - (b.ms ?? 1e9));
    const label = (c) => c.mine ? 'Ваш текущий' : c.name;
    const cmp = (c) => c.mine || c.skip || !mine || mine.skip || !fin(c) || !fin(mine) ? null : opened(c) > opened(mine) ? 'ok' : opened(c) === opened(mine) ? 'same' : 'bad';
    const CMP = { ok: 'лучше вашего', same: 'как ваш', bad: 'хуже вашего' };
    const cellK = (c, x) => c.per?.[x] ? (okAt(c, x) ? 'ok' : 'bad') : ph !== 'res' && !c.skip ? 'wait' : 'skip';
    const cellTip = (c, x) => { const p = c.per?.[x];
      if (!p) return `${x}: ${ph !== 'res' && !c.skip ? 'ещё не проверен' : 'не проверен'}`;
      return `${x}: ` + (okAt(c, x) ? `открылся ${p.ok} из ${p.tries}` + (p.ms ? `, ${p.ms} мс` : '') : `не открылся (${p.reason || p.ok + ' из ' + p.tries})`); };
    const cells = (list) => h('span', { class: 'cf-tc' }, list);
    const siteCells = (c) => cells(hosts.map((x) => h('i', { class: cellK(c, x), title: cellTip(c, x) })));

    // verdict
    const best = theirs.find((c) => !c.skip && doneN(c));
    const when = s?.finished ? fmtDate(s.finished) : 'Готовые конфиги';
    let vd;
    if (busy) vd = zCheckVerdict('info', 'Готовые конфиги', 'Сейчас идёт подбор или другая проверка', 'Проверку конфигов можно запустить, когда она закончится.', null);
    else if (s?.state === 'error') vd = zCheckVerdict('bad', 'Готовые конфиги', 'Проверка не удалась', s.error || null, null);
    else if (pre) vd = zCheckVerdict('skip', 'Готовые конфиги', 'Конфиги ещё не проверялись', 'Добавьте конфиг из чата текстом, ссылкой или файлом, проверьте и сравните с вашим, прежде чем ставить его вместо своего.', null);
    else if (running) vd = zCheckVerdict('now', s.total ? `Проверка, ${s.done} из ${s.total}` : 'Запуск проверки', 'Проверяю конфиги',
      (s.current ? `Сейчас: ${s.current}. ` : '') + 'Итог по каждому конфигу появляется, как только он проверен.', [btn('Остановить', () => api('test_stop'), 'danger', 'stop')]);
    else if (!best) vd = zCheckVerdict('warn', when, 'Ни один конфиг не проверился', theirs.map((c) => `${c.name}: ${c.skip || 'нет данных'}`).join('. '), null);
    else if (mine && !mine.skip && opened(best) > opened(mine)) vd = zCheckVerdict('ok', when, `«${best.name}» лучше вашего: ${opened(best)} из ${total} против ${opened(mine)}`,
      'Его можно поставить целиком («Применить») или взять отдельный профиль («Профили…»). Перед применением сохранится снимок, и при сбое вернётся ваш конфиг.', null);
    else if (mine && !mine.skip && opened(best) === opened(mine)) vd = zCheckVerdict('skip', when, 'Ни один не лучше вашего', `Лучший — «${best.name}»: ${opened(best)} из ${total}, как ваш.`, null);
    else if (mine && !mine.skip) vd = zCheckVerdict('warn', when, 'Ваш конфиг лучше проверенных', `Ваш открыл ${opened(mine)} из ${total}, лучший из чужих — «${best.name}», ${opened(best)}. Менять не стоит.`, null);
    else vd = zCheckVerdict(opened(best) === total ? 'ok' : 'warn', when, `Лучший — «${best.name}»: ${opened(best)} из ${total}`, 'Ваш конфиг не проверялся, сравнения нет.', null);

    // tiles
    const skipped = theirs.filter((c) => c.skip).length;
    const checked = theirs.filter((c) => !c.skip && fin(c)).length;
    const base = siteRows.filter((x) => x.baseline?.ok).length;
    const tone = (c) => !c || c.skip || !doneN(c) ? 'skip' : !fin(c) ? '' : opened(c) === total ? 'ok' : opened(c) ? 'warn' : 'bad';
    const cfgK = (c) => c.skip ? 'skip' : fin(c) && ph !== 'idle' ? 'ok' : 'wait';
    const cfgTip = (c) => c.name + ': ' + (c.skip || (ph === 'idle' ? 'ещё не проверен' : fin(c) ? `проверен, открыл ${opened(c)} из ${total}` : doneN(c) ? `проверяется, ${doneN(c)} из ${total} сайтов` : 'ждёт очереди'));
    const cfgCells = cells(theirs.map((c) => h('i', { class: cfgK(c), title: cfgTip(c) })));
    const baseCells = cells(siteRows.map((x) => h('i', { class: !x.baseline ? 'wait' : x.baseline.ok ? 'info' : 'skip',
      title: x.host + ': ' + (!x.baseline ? 'ещё не проверен' : x.baseline.ok ? 'открывается и без обхода' : 'без обхода не открывается, ' + (x.baseline.reason || 'нет данных')) })));
    const tile = (cls, label, value, sub, extra) => h('div', { class: ('dg-k ' + cls).trim() }, h('small', { text: label }), h('b', { text: value }), h('span', { text: sub }), extra);
    const tiles = h('div', { class: 'dg-kpi' },
      ph === 'idle' ? tile('', 'Конфигов к проверке', String(theirs.length), theirs.length ? 'проверятся по очереди' : 'добавьте текстом, ссылкой или файлом', cfgCells)
        : tile(skipped ? 'warn' : '', 'Проверено конфигов', `${checked} из ${theirs.length}`, skipped ? plural(skipped, 'не проверяется', 'не проверяются', 'не проверяются') : running ? 'остальные в очереди' : 'все, что добавлены', cfgCells),
      tile(tone(best), 'Лучший из чужих', best ? `${opened(best)} из ${total}` : '—',
        best ? best.name + (fin(best) ? (best.ms ? `, ${best.ms} мс` : '') : ', ещё проверяется') : ph === 'idle' ? 'ещё не проверялись' : 'ещё ни один не проверен',
        best ? siteCells(best) : cells(hosts.map((x) => h('i', { class: 'wait', title: x + ': ещё не проверен' })))),
      tile(tone(mine), 'Ваш текущий', mine && doneN(mine) ? `${opened(mine)} из ${total}` : '—',
        !mine ? 'не сравнивается' : ph === 'idle' ? 'проверится для сравнения' : mine.ms ? `${mine.ms} мс` : 'для сравнения', mine ? siteCells(mine) : null),
      tile(base ? 'info' : '', 'Сайтов', String(total), ph === 'idle' ? 'сначала откроются без обхода' : base ? `${base} открываются и без обхода` : 'без обхода не открывается ни один', baseCells));
    morphKids(vdBox, [keyed(vd, 'vd'), keyed(tiles, 'tiles')]);
    if (pre) { morphKids(out, []); return; }

    // the table: sites down, configs across; the site column stays, the configs scroll inside
    const cols = [mine, ...theirs].filter(Boolean);
    const head = (c) => { const cm = cmp(c);
      return h('th', { class: cm === 'ok' ? 'best' : null }, h('b', { text: label(c) }),
        cm ? h('span', { class: 'cf-tag ' + cm, text: CMP[cm] }) : c.skip ? h('span', { class: 'cf-tag same', text: 'не проверяется' }) : null); };
    const cell = (c, x) => { const p = c.per?.[x], cm = cmp(c);
      return h('td', { class: 'c' + (cm === 'ok' ? ' best' : '') }, h('span', { title: cellTip(c, x) }, h('i', { class: cellK(c, x) }),
        !p ? h('small', { text: '—' }) : okAt(c, x) ? [`${p.ok}/${p.tries}`, p.ms ? [' ', h('small', { text: p.ms + ' мс' })] : null] : h('small', { text: p.reason || `${p.ok}/${p.tries}` }))); };
    const foot = (c) => { const n = doneN(c), cm = cmp(c);
      return h('td', { class: cm === 'ok' ? 'best' : null },
        c.skip ? h('small', { class: 'muted', title: c.skip, text: 'не проверяется' })
          : n < total ? h('small', { class: 'muted', text: n ? `проверяется, ${n} из ${total}` : 'ждёт очереди' })
          : h('div', { class: 'cf-score' }, h('b', { text: `${opened(c)} из ${total}` }), c.ms ? h('span', { text: c.ms + ' мс' }) : null),
        !c.mine && !c.skip && n === total && c.changes?.length ? h('small', { class: 'cf-fix', title: c.changes.join('\n'), text: 'поправлено под роутер: ' + plural(c.changes.length, 'изменение', 'изменения', 'изменений') }) : null,
        !c.mine && !c.skip && n === total && c.warnings ? h('small', { class: 'cf-fix', title: 'Видны после применения на странице «Конфиг целиком»', text: 'проверка конфига: ' + plural(c.warnings, 'замечание', 'замечания', 'замечаний') }) : null,
        n === total || c.skip ? h('div', { class: 'cf-acts' },
          !c.mine && !c.skip && c.text ? btn('Применить', () => apply(c), 'small' + (cm === 'ok' ? ' primary' : ''), 'ok') : null,
          !c.mine && c.profiles?.length ? btn('Профили…', () => profiles(c), 'small') : null) : null); };
    const baseCell = (x) => h('td', { class: 'c' }, h('span', { title: !x.baseline ? 'Ещё не проверен' : x.baseline.ok ? 'Открывается и без обхода' : 'Без обхода: ' + (x.baseline.reason || 'нет данных') },
      h('i', { class: !x.baseline ? 'wait' : x.baseline.ok ? 'ok' : 'bad' }),
      h('small', { text: !x.baseline ? '—' : x.baseline.ok ? (x.dns_pin ? 'открывается по настоящему адресу' : 'открывается') : x.baseline.reason || '—' })));
    const table = h('section', { class: 'zy-box cf-box z-fit' }, h('div', { class: 'zy-h' }, h('h2', { text: 'Сайты и конфиги' })),
      h('div', { class: 'cf-scr' }, h('div', { class: 'scroll' }, h('table', { class: 'cf-mx' },
        h('thead', {}, h('tr', {}, h('th', { text: 'Сайт' }), h('th', { text: 'без обхода' }), cols.map(head))),
        h('tbody', {}, siteRows.map((x) => h('tr', {}, h('td', { class: 'site' }, x.host, x.dns_pin ? h('span', { class: 'ph-chip', title: 'DNS роутера подменяет адрес сайта: проверка шла по настоящему адресу', text: 'DNS подменяет адрес' }) : null),
          baseCell(x), cols.map((c) => cell(c, x.host))))),
        h('tfoot', {}, h('tr', {}, h('td', {}, h('small', { class: 'muted', text: 'Итог' })), h('td'), cols.map(foot)))))),
      h('div', { class: 'zy-foot' }, h('div', { class: 'cf-legend' }, h('span', {}, h('i', { class: 'ok' }), 'открылся каждый раз'), h('span', {}, h('i', { class: 'bad' }), 'не открылся'),
        running ? h('span', {}, h('i', { class: 'wait' }), 'ещё не проверен') : null, h('span', {}, h('i', { class: 'skip' }), 'не проверялся')),
      h('p', { class: 'sm', text: 'Сайт считается открытым, если открылся каждый раз. «Применить» ставит конфиг целиком: снимок, перезапуск с проверкой мониторинга и откат, если сайты перестанут открываться или вы не подтвердите за 3 минуты. «Профили…» — взять из конфига отдельный профиль, остальное у вас не меняется.' })));
    morphKids(out, [keyed(podkopNote(s), 'podkop'), keyed(table, 'tbl')]);
    for (const w of out.querySelectorAll('.cf-scr')) {
      const sc = w.firstElementChild;
      const f = () => { w.classList.toggle('at-l', sc.scrollLeft > 0); w.classList.toggle('more-r', sc.scrollLeft + sc.clientWidth < sc.scrollWidth - 1); };
      sc.onscroll = f;
      if (!sc._ro) { sc._ro = new ResizeObserver(() => sc.onscroll?.()); sc._ro.observe(sc); }
      f();
    }
  }

  async function apply(c) {
    if (!await ask(`Поставить «${c.name}» вместо вашего конфига?\n\nПеред этим сохранится снимок. nfqws2 перезапустится с проверкой: если сайты мониторинга перестанут открываться или вы не подтвердите за 3 минуты, вернётся ваш конфиг. Вернуть вручную — «Отменить» в шапке или «История изменений».`, 'Поставить')) return;
    if (!await guarded(() => api('conf_save_raw', { content: c.text, force: true, note: 'готовый конфиг: ' + c.name }))) return;
    S.conf = null;
    await safeRestart();
    go(PAGES.raw[0]);
  }

  function profiles(c) {
    const label = (pt) => {
      const nm = pt.find((t) => t.startsWith('--name='));
      const f = pt.filter((t) => /^--filter-(tcp|udp|l7)=/.test(t)).map((t) => t.replace(/^--filter-/, '')).join(' ');
      const d = pt.filter((t) => t.startsWith('--lua-desync=')).map((t) => t.slice(13).split(':')[0]);
      // для кого: списки сайтов и адресов (у одинаковых по фильтру профилей отличаются именно они)
      const base = (t) => t.split('=')[1].split(/[,/]/).pop();
      const who = [...pt.filter((t) => /^--(hostlist|ipset|hostlist-auto)=/.test(t)).map(base), ...pt.filter((t) => /^--(hostlist|ipset)-exclude=/.test(t)).map((t) => 'кроме ' + base(t))];
      return (nm ? nm.slice(7) + ' · ' : '') + (f || 'без фильтра') + (who.length ? ' · ' + who.join(', ') : '') + (d.length ? ' → ' + [...new Set(d)].join(', ') : '');
    };
    const bg = modal(`Профили «${c.name}»`, h('div', { class: 'stack modal-b' },
      h('p', { class: 'sm muted', text: 'Возьмите профиль, который открыл нужный сайт: он добавится в ваши «свои профили» первым, остальное у вас не изменится.' }),
      ...c.profiles.map((pt, i) => h('div', { class: 'row', style: 'flex-wrap:nowrap' }, h('span', { class: 'mono sm grow', style: 'min-width:0;overflow-wrap:anywhere', text: `#${i + 1} ${label(pt)}` }),
        btn('Взять', () => { bg.close(); pasteProfile(pt.join('\n')); }, 'small', 'plus')))));
  }

  poll();
}
