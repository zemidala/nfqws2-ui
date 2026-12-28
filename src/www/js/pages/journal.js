'use strict';
// Interface: page: logs.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ============ Журнал ============

const KN_SYSLOG = 'На Keenetic системный журнал ведёт прошивка: откройте его в веб-интерфейсе роутера (раздел «Диагностика») и найдите строки nfqws2. Файлы журналов nfqws2 показаны ниже.';

async function zViewLog(main, data) {
  const st = S.state;
  const conf = S.conf || await loadConf().catch(() => null);
  const dbg = conf?.vars?.LOG_LEVEL === '1';
  const sys = data.syslog;
  const files = data.files || [];
  const used = (f) => (data.logs?.files || []).find((x) => x.name === f.name)?.used ?? f.size;
  const logBytes = files.reduce((a, f) => a + (used(f) || 0), 0);
  const setDebug = async (on) => {
    if (!(await saveVars({ LOG_LEVEL: on ? '1' : '0' }, on ? 'включён отладочный журнал' : 'выключен отладочный журнал'))) return;
    toast((on ? 'Отладка включена' : 'Отладка выключена') + ' в конфиге — перезапускаю nfqws2 с проверкой');
    S.conf = null;
    await safeRestart();
    route();
  };
  const toDiag = btn('Диагноз', () => { location.hash = '#/diag'; }, 'ghost');
  const vd = dbg
    ? zCheckVerdict('warn', 'журнал nfqws2', 'Отладочный журнал включён', 'nfqws2 пишет каждое соединение: журнал растёт, роутер занят. Выключите, когда найдёте причину.', [btn('Выключить', () => setDebug(false), '', 'power')])
    : zCheckVerdict('info', 'журнал nfqws2',
      sys && sys.length ? `В системном журнале ${plural(sys.length, 'строка', 'строки', 'строк')} nfqws2` : 'Ошибок нет: nfqws2 пишет в журнал только ошибки',
      (sys && sys.length ? 'Подробный вывод выключен: здесь ошибки и сообщения о запуске. ' : 'Подробный вывод выключен. ') + 'Ищете, почему не открывается сайт, — включите отладочный журнал на время проверки или начните с «Диагноза блокировки».',
      [btn('Включить отладку', () => setDebug(true), '', 'power'), toDiag]);
  const ipt = (st.iptables || []).slice().sort((a, b) => b.pkts - a.pkts);
  const pk = ipt.reduce((a, x) => a + x.pkts, 0), by = ipt.reduce((a, x) => a + x.bytes, 0);
  const started = st.running && st.process?.started ? 'с запуска ' + fmtAgo(st.now - st.process.started) : 'с запуска nfqws2';
  const tiles = zCheckTiles([
    sys ? [sys.length ? '' : 'ok', 'Системный журнал', sys.length ? plural(sys.length, 'строка', 'строки', 'строк') : 'пусто', 'последние 300 строк logread']
      : ['', 'Системный журнал', 'в прошивке', 'веб-интерфейс Keenetic, «Диагностика»'],
    [dbg ? 'warn' : '', files.length > 1 ? 'Журналы nfqws2' : 'nfqws2.log', fmtBytes(logBytes), dbg ? 'растёт: включена отладка' : 'отладка выключена'],
    ['', 'Пакетов в nfqws2', fmtNum(pk), started],
    ['', 'Объём', fmtBytes(by), 'в обе стороны']]);

  let q = '';
  const pre = h('pre', { class: 'st-log' });
  const draw = () => drawLog(pre, (sys || []).slice().reverse().filter((l) => !q || l.toLowerCase().includes(q)), q ? 'Ничего не найдено' : 'Журнал пуст: ошибок не было.');
  const sysCard = sys
    ? zsCard('Системный журнал nfqws2', 'новые сверху',
      h('div', { class: 'st-tools' },
        h('input', { class: 'input', id: 'log-filter', placeholder: 'Фильтр', 'aria-label': 'Фильтр журнала', oninput: (e) => { q = e.target.value.toLowerCase(); draw(); } }),
        h('span', { class: 'grow' }), btn('Обновить', () => route(), 'ghost', 'refresh'), copyBtn(() => preText(pre), 'Копировать', 'ghost')), pre)
    : zsCard('Системный журнал nfqws2', null, h('div', { class: 'st-x' }, h('p', { class: 'muted', text: KN_SYSLOG })));
  if (sys) draw();
  const fileCards = (files.length ? files : [{ name: 'nfqws2.log', tail: '', none: true }]).map((f) => {
    const lines = (f.tail || '').split('\n').filter(Boolean);
    let body;
    if (lines.length) { body = h('pre', { class: 'st-log' }); drawLog(body, lines, 'пусто'); }
    else body = h('div', { class: 'st-x' }, h('p', { class: 'muted', text: dbg ? 'Подробный вывод nfqws2 появится здесь, как только пойдут соединения.' : 'Сюда nfqws2 пишет подробный вывод, когда включён отладочный журнал.' }));
    return zsCard(f.name, f.none ? 'файла пока нет' : fmtBytes(used(f)) + ' в памяти', body,
      f.none ? null : h('div', { class: 'zy-foot' }, copyBtn(() => f.tail || ''), btn('Очистить', async () => { if (await clearLog(f.name)) route(); }, 'small ghost', 'trash')));
  });
  const max = ipt[0]?.pkts || 1;
  const share = (n) => { const p = pk ? n / pk : 0; return (p * 100).toFixed(p < 0.01 ? 2 : 0).replace('.', ',') + ' %'; };
  const trafCard = zsCard('Трафик в очередь nfqws2', started, h('div', { class: 'scroll' }, h('table', { class: 'tbl st-t' },
    h('thead', {}, h('tr', {}, h('th', { text: 'Направление' }), h('th', { class: 'st-grow', text: 'Что' }), h('th', { class: 'num', text: 'Пакетов' }), h('th', { class: 'num c-hide', text: 'Объём' }), h('th', { class: 'c-hide fit', text: 'Доля' }))),
    h('tbody', {}, ipt.length ? ipt.map((x) => h('tr', {},
      h('td', { class: 'mut', text: x.dir === 'out' ? 'исходящие' : 'входящие' }),
      h('td', { text: x.proto + (x.what === 'data' ? ', первые пакеты' : ', ' + x.what) }),
      h('td', { class: 'num', text: x.pkts.toLocaleString('ru-RU') }),
      h('td', { class: 'num c-hide', text: fmtBytes(x.bytes) }),
      h('td', { class: 'c-hide' }, h('span', { class: 'st-share' }, h('i', { style: `width:${Math.max(2, Math.round(x.pkts / max * 120))}px` }), h('span', { text: share(x.pkts) })))))
      : h('tr', {}, h('td', { colspan: 5, class: 'muted', text: 'Правил нет — сервис остановлен?' }))))));
  main.append(zsPage('Журнал', vd, tiles, sysCard, ...fileCards, trafCard));
}

async function viewLog(main) {
  const data = await api('log');
  if (getLook().variant === 'z') return zViewLog(main, data);
  const st = S.state;
  let q = '';
  const pre = h('pre', { class: 'box', style: 'max-height:65vh;max-height:round(down,65vh,2px)' });
  const draw = () => {
    const lines = (data.syslog || []).slice().reverse().filter((l) => !q || l.toLowerCase().includes(q));
    drawLog(pre, lines, q ? 'Ничего не найдено' : 'Журнал пуст');
  };
  const search = h('input', { class: 'input', id: 'log-filter', placeholder: 'Фильтр', 'aria-label': 'Фильтр журнала', oninput: (e) => { q = e.target.value.toLowerCase(); draw(); } });
  draw();
  main.append(h('div', { class: 'vh' }, h('h1', { text: 'Журнал' }), h('span', { class: 'grow' }), btn('Обновить', () => route(), 'small', 'refresh')),
    data.syslog
      ? panel('Системный журнал nfqws2', copyBtn(() => preText(pre)), h('p', { class: 'sm muted', text: 'Последние 300 строк logread, новые сверху.' }), search, pre)
      : panel('Системный журнал nfqws2', null, h('p', { class: 'sm muted', text: KN_SYSLOG })),
    // note and buttons straight in the heading row: when it wraps, the note goes under the heading, the buttons stay together
    (data.files || []).map((f) => panel(f.name, [
      h('span', { class: 'sm muted', text: fmtBytes((data.logs?.files || []).find((x) => x.name === f.name)?.used ?? f.size) + ' в памяти' }),
      h('span', { class: 'grow' }),
      copyBtn(() => f.tail || ''),
      btn('Очистить', async () => { if (await clearLog(f.name)) route(); }, 'small ghost', 'trash')], (() => { const p = h('pre', { class: 'box' }); drawLog(p, (f.tail || '').split('\n').filter(Boolean), 'пусто'); return p; })())),
    panel('Трафик в очередь nfqws2', null, h('div', { class: 'scroll' }, h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, h('th', { text: 'Направление' }), h('th', { text: 'Что' }), h('th', { class: 'num', text: 'Пакетов' }), h('th', { class: 'num', text: 'Объём' }))),
      h('tbody', {}, st.iptables.length ? st.iptables.map((x) => h('tr', {}, h('td', { text: x.dir === 'out' ? 'исходящие' : 'входящие' }), h('td', { text: x.proto + (x.what === 'data' ? ', первые пакеты' : ', ' + x.what) }),
        h('td', { class: 'num', text: x.pkts.toLocaleString('ru-RU') }), h('td', { class: 'num', text: fmtBytes(x.bytes) })))
        : h('tr', {}, h('td', { colspan: 4, class: 'muted', text: 'Правил нет — сервис остановлен?' })))))));
}
