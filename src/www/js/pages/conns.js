'use strict';
// Interface: page: device connections.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ============ Device connections: what a program on a home device talks to, and whether answers come back ============

function connOffloadWarning(offload) {
  if (offload === 'unknown') {
    return ['Ускорение потоков не проверено', 'Включена разгрузка потоков, но интерфейс не узнаёт её правило. Обход для устройства может не работать, а «нет ответа» — быть ложным.'];
  }
  return [OFFLOAD_TITLE, `Включена ${offloadKind({ hw: offload === 'hw' })} разгрузка потоков: nfqws2 получает от соединений устройства только служебные пакеты, поэтому обход для него не работает. Счётчики ускоренных соединений к тому же перестают расти, и «нет ответа» может быть ложным.`];
}

async function viewConns(main) {
  const out = h('div', { class: 'stack' });
  // the chosen length and device order are kept in this browser: a page switch or a reload does not reset them
  const KEY = 'nfqws-ui-conns';
  let prefs = {};
  try { prefs = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { /* no storage */ }
  const keep = (k, v) => { prefs[k] = v; try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* no storage */ } };
  const SORTS = [['flows-desc', 'Соединения ↓'], ['flows-asc', 'Соединения ↑'], ['ip-asc', 'IP ↑'], ['ip-desc', 'IP ↓'], ['name', 'Имя']];
  const sortSel = h('select', { class: 'select', 'aria-label': 'Порядок устройств', onchange: () => { keep('sort', sortSel.value); fillDevices(devSel.value); } },
    SORTS.map(([v, t]) => h('option', { value: v, text: '⇅ ' + t, selected: v === (prefs.sort || 'flows-desc') })));
  const devSel = h('select', { class: 'select', 'aria-label': 'Устройство' });
  const secSel = h('select', { class: 'select', 'aria-label': 'Сколько записывать', onchange: () => keep('secs', Number(secSel.value)) },
    [[30, '30 секунд'], [60, '1 минута'], [120, '2 минуты']].map(([v, t]) => h('option', { value: v, text: t, selected: v === (prefs.secs || 60) })));
  // «Записать» turns into «Остановить» while recording: what was recorded so far is then annotated as usual
  const startBtn = btn('Записать', () => (rec ? stop() : start()), 'primary');
  // site names come from the device's packets (tcpdump on the router); without tcpdump — an offer to install it
  const namesChk = h('input', { type: 'checkbox', checked: prefs.names !== false, onchange: () => keep('names', namesChk.checked) });
  const namesBox = h('div', {});
  let tab = 'all', rec = false, devices = [], tcpdump = false, tcpLog = '', more = false;
  const z = getLook().variant === 'z';
  if (z) main.append(
    h('div', { class: 'vh' }, h('h1', { text: 'Соединения устройства' })),
    h('section', { class: 'zy-box' }, h('div', { class: 'zf-form' },
      h('p', { text: 'Куда ходит программа на устройстве вашей сети и приходят ли ответы. Нужно, когда сайт открывается, а приложение работает плохо: голос в Discord обрывается, игра не входит в мир. Запись только читает таблицу соединений роутера и ничего не меняет.' }),
      h('div', { class: 'conn-form' }, sortSel, devSel, secSel, startBtn),
      namesBox,
      h('div', { class: 'zf-hint' }, 'Пока идёт запись, пользуйтесь программой на этом устройстве: смотрите ролик YouTube, позвоните в Discord, зайдите в игру — и дождитесь обрыва, если он есть. Если нужное уже случилось, нажмите «Остановить запись» — записанное разберётся сразу.', newTag('conns:stop')))),
    out);
  else main.append(
    h('div', { class: 'vh' }, h('h1', { text: 'Соединения устройства' })),
    h('p', { class: 'muted dns-lead', text: 'Куда ходит программа на устройстве вашей сети и приходят ли ответы. Нужно, когда сайт открывается, а приложение работает плохо: голос в Discord обрывается, игра не входит в мир. Запись только читает таблицу соединений роутера и ничего не меняет.' }),
    panel(null, null,
      h('div', { class: 'conn-form' }, sortSel, devSel, secSel, startBtn),
      namesBox,
      h('p', { class: 'sm muted' }, 'Пока идёт запись, пользуйтесь программой на этом устройстве: смотрите ролик YouTube, позвоните в Discord, зайдите в игру — и дождитесь обрыва, если он есть. Если нужное уже случилось, нажмите «Остановить запись» — записанное разберётся сразу.', newTag('conns:stop'))),
    out);

  function drawNames() {
    namesBox.replaceChildren(tcpdump
      ? h('label', { class: 'chk' }, namesChk, 'Определять имена сайтов', h('span', { class: 'muted', text: ' — по пакетам устройства во время записи (tcpdump)' }), newTag('conns:names'))
      : h('div', { class: 'notice info' }, icon('info'), h('div', { class: 'grow' }, h('b', { text: 'Имена сайтов не определяются: нет tcpdump' }),
        h('div', { class: 't', text: 'Без него в таблице только адреса и сети. tcpdump ставится из репозитория пакетов роутера и работает только во время записи.' })),
      btn('Установить tcpdump', installTcpdump, 'small', 'download'), newTag('conns:names')),
      !tcpdump && tcpLog ? h('pre', { class: 'box sm', style: 'max-height:120px;margin-top:var(--sp-2)', text: tcpLog }) : '');
  }
  async function installTcpdump(e) {
    const b = e.currentTarget;
    b.disabled = true;
    b.querySelector('btn-l').textContent = 'Устанавливаю…';
    const r = await guarded(() => api('tcpdump_install'));
    if (r && !r.ok) toast('tcpdump не установился: ' + (r.error || ''), { err: true });
    tcpdump = !!r?.ok;
    tcpLog = r && !r.ok ? r.log || '' : '';
    drawNames();
  }
  async function loadDevices(sel) {
    const r = await api('conns_devices').catch(() => ({ items: [] }));
    if (r.noacct) out.before(notice('warn', 'Счётчики соединений выключены', 'В системе выключен учёт трафика соединений (nf_conntrack_acct = 0) — запись ничего не покажет. Включить: sysctl -w net.netfilter.nf_conntrack_acct=1 (до перезагрузки роутера).'));
    devices = r.items;
    tcpdump = !!r.tcpdump;
    drawNames();
    fillDevices(sel);
  }
  const ipNum = (ip) => ip.split('.').reduce((a, x) => a * 256 + Number(x), 0);
  function fillDevices(sel) {
    const by = {
      'flows-desc': (a, b) => (b.flows || 0) - (a.flows || 0), 'flows-asc': (a, b) => (a.flows || 0) - (b.flows || 0),
      'ip-asc': (a, b) => ipNum(a.ip) - ipNum(b.ip), 'ip-desc': (a, b) => ipNum(b.ip) - ipNum(a.ip),
      name: (a, b) => (a.name || '￿' + a.ip).localeCompare(b.name || '￿' + b.ip),
    }[sortSel.value] || (() => 0);
    devSel.replaceChildren(...(devices.length ? [...devices].sort((a, b) => by(a, b) || ipNum(a.ip) - ipNum(b.ip)).map((d) => h('option', { value: d.ip, selected: d.ip === sel,
      text: (d.name ? `${d.name} — ${d.ip}` : d.ip) + (d.flows ? ` · ${plural(d.flows, 'соединение', 'соединения', 'соединений')}` : '') }))
      : [h('option', { value: '', text: 'Устройств с соединениями нет' })]));
    devSel.dispatchEvent(new Event('change'));
  }
  async function start() {
    const s = await guarded(() => api('conns_start', { ip: devSel.value, secs: Number(secSel.value), names: tcpdump && namesChk.checked }));
    if (s) { draw(s); poll(); }
  }
  async function stop() {
    startBtn.disabled = true;   // until the job answers: annotating is not stoppable
    await guarded(() => api('conns_stop'));
  }
  function poll() {
    pollTest(async () => {
      if (!out.isConnected) return false;
      const s = await api('conns_get').catch(() => null);
      if (!s) return true;
      draw(s);
      return !!s.running;
    }, 2000);
  }

  const kb = (b) => fmtBytes(b);
  // verdict for a row, counted per connection: one answering connection must not hide the failed ones
  const of = (k, f) => f.n > 1 ? ` у ${k} из ${f.n}` : '';
  const verdict = (f) => f.noans === f.n ? ['нет ответа', 'bad'] : f.noans ? [`нет ответа${of(f.noans, f)}`, 'warn']
    : f.stalled ? [`замер на ${kb(f.stall)}${of(f.stalled, f)}`, 'warn'] : ['отвечает', 'ok'];
  const bad = (f) => verdict(f)[1] !== 'ok';
  function nfqText(f) {
    if (f.podkop) return ['идёт через podkop', ''];
    if (!f.seen) return [`порт ${f.dport} nfqws2 не видит`, 'warn'];
    if ([80, 443].includes(f.dport)) return ['видит; профиль — по имени сайта', ''];
    if (!f.profile) return ['видит, но ни один профиль не берёт', 'warn'];
    const p = prof(f.profile);
    return [`профиль #${f.profile}` + (p ? ` «${profName(p)}»` : '') + (f.l7 ? `, если это ${f.l7}` : ''), ''];
  }

  function draw(s) {
    // recording — the button stops it; annotating — it waits; done — it starts a new recording
    rec = !!s.running && s.step !== 'annotate';
    startBtn.disabled = !!s.running && !rec;
    startBtn.className = 'btn ' + (rec ? 'danger' : 'primary');
    // «Остановить запись», not just «Остановить»: the top bar has an «Остановить» that stops nfqws2
    startBtn.querySelector('btn-l').textContent = rec ? 'Остановить запись' : 'Записать';
    [sortSel, devSel, secSel, namesChk].forEach((x) => { x.disabled = !!s.running; });
    if (!s.started) {
      morphKids(out, z ? [keyed(zCheckVerdict('skip', 'Итог', 'Запись ещё не запускалась', 'Выберите устройство и нажмите «Записать», потом пользуйтесь на нём программой, которая работает плохо. Здесь появится, куда она ходила, где не было ответа и какие порты nfqws2 не видит.', null), 'idle')] : []);
      return;
    }
    const flows = s.flows || [];
    const podUdp = (f) => f.podkop && f.proto === 'udp';
    const nores = flows.filter((f) => f.noans && !podUdp(f));
    const stalled = flows.filter((f) => !f.noans && f.stalled);
    const unseen = flows.filter((f) => f.seen === false);
    const isQuic = (f) => f.proto === 'udp' && f.dport === 443;
    const udpDead = flows.filter((f) => f.proto === 'udp' && !f.podkop && f.noans === f.n);
    const udpBad = udpDead.filter((f) => !isQuic(f));
    const quicBad = s.noacct || ['sw', 'hw'].includes(s.offload) ? [] : udpDead.filter(isQuic);
    // filter buttons with their counts (mockup local/design/bbb.html, Б); an empty one is not shown, «Мимо nfqws2» —
    // once the recording is annotated, before that nobody knows
    const tabs = [['all', 'Все', flows], ['noans', 'Без ответа', nores], ['stalled', 'Замерли', stalled], ['unseen', 'Мимо nfqws2', s.running ? [] : unseen]];
    if (!tabs.some(([k, , l]) => k === tab && (k === 'all' || l.length))) tab = 'all';
    // a pick needs a site name and a web port; for anything else (games, voice) the table already says what is wrong
    // a CDN address may carry several names: the first is from the device's own greeting when it had one
    const name = (f) => f.names?.[0];
    const web = (f) => isQuic(f) || f.proto === 'tcp' && [80, 443].includes(f.dport);
    const pickable = (f) => !s.running && name(f) && web(f) && bad(f) && !f.podkop;
    const voiceRow = (f) => !s.running && f.proto === 'udp' && !f.podkop && bad(f) && (f.l7 === 'discord' || /^(CLOUDFLARENET|DISCORD)/.test(f.as_name || '') && ((f.dport >= 19294 && f.dport <= 19344) || f.dport >= 50000));
    const ytRow = (f) => !s.running && f.proto === 'tcp' && f.dport === 443 && !f.podkop && /(^|\.)(googlevideo\.com|youtube\.com|ytimg\.com|ggpht\.com)$/.test(name(f) || '');
    const pickLink = (f) => isQuic(f) ? pickProtoHref(name(f), 'quic') : (f.dport === 80 ? pickHttpHref : pickHref)(name(f));
    const quicWho = [...new Set(quicBad.map((f) => name(f) || f.dst))];
    const quicTitle = quicBad.every(name) ? 'QUIC без ответа' : 'UDP 443 без ответа';
    const quicText = `Устройство шлёт UDP на порт 443: ${quicWho.slice(0, 2).join(', ')}${quicWho.length > 2 ? ' и ещё ' + (quicWho.length - 2) : ''}. Ответов нет. Обычно это QUIC (HTTP/3), и тогда браузер открывает сайт по TCP.`
      + (quicBad.some(name) ? ' Если сайт всё равно не открывается, нажмите «Подобрать» в его строке.' : '')
      + (quicBad.every(name) ? '' : ' Но через этот порт работают и некоторые VPN и звонки. Тогда, возможно, недоступен сам сервер.');
    const noName = (f) => !s.running && !name(f) && web(f) && bad(f) && !f.podkop
      ? h('span', { class: 'sm muted zc-noname', tabindex: 0, title: 'Имя сайта определить не удалось, а подбор стратегии ищет по имени. Откройте сайт на устройстве ещё раз и запишите снова.', text: 'нет имени сайта' }) : null;
    // the full capture: for the experienced, folded away
    const pcapBox = !s.running && s.pcap ? h('details', { class: 'conn-x' }, h('summary', {}, icon('chev'), 'Для опытных'),
      h('div', { class: 'conn-xb' }, `Все пакеты устройства за эту запись (${fmtBytes(s.pcap)}${s.pcap_cut ? ', запись пакетов остановлена на 4 МБ' : ''}). Файл открывается в Wireshark: видно рукопожатие, сбросы и что именно отвечал сервер. Пропадёт со следующей записью.`,
        h('div', {}, h('a', { class: 'c-btn', href: 'api.php?download=conns-pcap' }, icon('download'), 'Скачать .pcap')))) : null;
    if (z) {
      zDraw(s, { flows, nores, stalled, unseen, udpBad, quicBad, quicTitle, quicText, tabs, name, pickable, voiceRow, ytRow, pickLink, pcapBox, noName });
      return;
    }
    const sum =h('div', { class: 'conn-tabs', role: 'group', 'aria-label': 'Показать' }, tabs.map(([k, t, l]) => k === 'all' || l.length
      ? h('button', { type: 'button', class: 'conn-tab' + (k === tab ? ' on' : ''), 'aria-pressed': String(k === tab), text: `${t} ${l.length}`, onclick: () => { tab = k; draw(s); } }) : null));
    // hints say what the table shows, without guessing the fix
    const hints = s.running ? [] : [
      udpBad.length ? notice('bad', 'UDP без ответа', `Устройство шлёт UDP на ${udpBad.slice(0, 3).map((f) => `${f.dst}:${f.dport}`).join(', ')}${udpBad.length > 3 ? ' и ещё ' + (udpBad.length - 3) : ''}, а ответов нет. Так выглядит закрытый голос или игровой сервер. Сайт программы при этом может открываться — у него другие адреса.`) : null,
      quicBad.length ? notice('warn', quicTitle, quicText) : null,
      unseen.some(bad) ? notice('warn', 'Порт мимо nfqws2', `Проблемные направления идут на порты, которых нет в TCP_PORTS/UDP_PORTS: ${[...new Set(unseen.filter(bad).map((f) => `${f.proto.toUpperCase()} ${f.dport}`))].join(', ')}. nfqws2 такой трафик не видит, и стратегии к нему не применяются. Порты задаются в «Основное».`,
        h('a', { class: 'btn small', href: '#/settings/basic' }, 'Основное')) : null,
      s.offload === 'ours' ? notice('info', 'Включено ускорение потоков', 'После первых пакетов соединения уходят в ускорение: у них перестают расти счётчики, и «нет ответа» может быть ложным. Обход для устройства при этом работает — первые пакеты идут через nfqws2.')
      : s.offload ? notice(s.offload === 'unknown' ? 'warn' : 'bad', ...connOffloadWarning(s.offload),
        h('div', { class: 'vc-act' }, btn('Открыть «Устройства»', () => { location.hash = PAGES.dev[0]; }))) : null,
      s.noacct ? notice('warn', 'Счётчики соединений выключены', 'В системе выключен учёт трафика соединений (nf_conntrack_acct = 0), поэтому записать нечего. Включить: sysctl -w net.netfilter.nf_conntrack_acct=1 — действует до перезагрузки роутера.')
        : !flows.length ? notice('info', 'Соединений не было', 'За время записи устройство никуда не ходило. Запустите программу и запишите ещё раз.') : null,
    ].map((x, i) => keyed(x, 'hint' + i)).filter(Boolean);
    const rows = (tabs.find(([k]) => k === tab)[2]).slice().sort((a, b) => bad(b) - bad(a));
    // the site's name over its address; without a name — the network, without that — the address alone
    const tbl = h('div', { class: 'conn-box' }, h('table', { class: 'conn-b' },
      h('thead', {}, h('tr', {}, ...['Куда / IP', 'Порт', 'Объём', 'Статус', 'Действие'].map((t) => h('th', { text: t })))),
      h('tbody', {}, rows.map((f) => {
        const [vt, vc] = verdict(f);
        const top = name(f) || f.as_name;
        return h('tr', { 'data-key': `${f.proto}:${f.dst}:${f.dport}` },
          h('td', {}, h('div', { class: 'c-host', text: top || f.dst }), top ? h('div', { class: 'c-ip', text: f.dst }) : null),
          h('td', { text: `${f.proto.toUpperCase()} ${f.dport}` }),
          h('td', { title: `отправлено ${plural(f.op, 'пакет', 'пакета', 'пакетов')} / получено ${plural(f.rp, 'пакет', 'пакета', 'пакетов')}`, text: `${kb(f.ob)} / ${kb(f.rb)}` }),
          // what nfqws2 does with it had a column of its own; now it is the status's hint
          h('td', { title: s.running ? null : 'nfqws2: ' + nfqText(f)[0] }, h('span', { class: 'c-st ' + vc, text: vt })),
          h('td', {}, ytRow(f) ? h('a', { class: 'c-btn', href: PAGES.yt[0], title: 'Проверить адреса YouTube, в том числе этот', text: 'Проверить YouTube' })
            : pickable(f) ? h('a', { class: 'c-btn', href: pickLink(f), title: `Подбор стратегии для ${name(f)}`, text: 'Подобрать' })
            : voiceRow(f) ? h('a', { class: 'c-btn', href: `${PAGES.voice[0]}?server=${f.dst}:${f.dport}`, title: 'Проверить голос Discord через этот сервер', text: 'Проверить голос' }) : noName(f) || '—'));
      }))));
    // brought up to date in place (morph): the table grows while recording, rows keep their place, nothing blinks
    morphKids(out, [
      keyed(s.running ? (s.step === 'annotate' ? notice('info', 'Запись закончена, определяю сети и профили…', null, h('span', { class: 'spin' }))
        : notice('info', `Записываю… ${s.elapsed || 0} из ${s.secs} с`, 'Пользуйтесь программой на устройстве.', h('span', { class: 'spin' })))
        : s.died ? notice('warn', 'Запись прервалась', 'Запустите ещё раз.') : null, 'run'),
      ...hints,
      keyed(Object.assign(panel(s.running ? 'Соединения' : `Соединения ${s.ip}`, s.finished ? h('span', { class: 'sm muted', text: fmtDate(s.finished) + (s.stopped ? ` · остановлена на ${s.elapsed || 0} с` : '') }) : null,
        sum, keyed(flows.length ? tbl : null, 'tbl'), keyed(pcapBox, 'pcap')), { className: 'panel conn-res' }), 'flows')]);
  }

  function zDraw(s, c) {
    const { flows, nores, stalled, unseen, udpBad, quicBad, quicTitle, quicText, tabs, name, pickable, voiceRow, ytRow, pickLink, pcapBox, noName } = c;
    const dev = devices.find((d) => d.ip === s.ip)?.name || '';
    const nfl = (n) => plural(n, 'направление', 'направления', 'направлений');
    const froze = (n) => n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'замерли' : 'замерло';
    const ports = (l) => [...new Set(l.map((f) => `${f.proto.toUpperCase()} ${f.dport}`))].join(', ');
    const unseenBad = s.running ? [] : unseen.filter(bad);
    let vd;
    if (s.running) {
      vd = s.step === 'annotate' ? zCheckVerdict('now', 'Разбор записи', 'Запись закончена, определяю сети и профили', null, null)
        : zCheckVerdict('now', `Запись, ${s.elapsed || 0} из ${s.secs} с`, `Записываю соединения ${dev || s.ip}`, 'Пользуйтесь программой на устройстве. Таблица ниже растёт по ходу записи; что nfqws2 видит, станет известно, когда запись закончится.', null,
          h('div', { class: 'dg-prog' }, h('i', { style: `width:${Math.min(100, Math.round((s.elapsed || 0) / (s.secs || 1) * 100))}%` })));
    } else {
      const eye = s.died || !s.finished ? 'Итог' : `Итог, ${fmtDate(s.finished)}, ${s.stopped ? `остановлена на ${s.elapsed || 0} с` : `запись ${s.secs} с`}`;
      const notes = [];
      let tone, title, desc, acts = [];
      const rest = flows.length - nores.length - stalled.length;
      if (s.died) [tone, title, desc] = ['warn', 'Запись прервалась', 'Запустите ещё раз.'];
      else if (s.offload === 'sw' || s.offload === 'hw') {
        [tone, title, desc] = ['bad', ...connOffloadWarning(s.offload)];
        if (s.noacct) notes.push(['Счётчики соединений выключены.', ' Поэтому записать нечего. Включить: sysctl -w net.netfilter.nf_conntrack_acct=1 — действует до перезагрузки роутера.']);
        acts.push(btn('Открыть «Устройства»', () => { location.hash = PAGES.dev[0]; }));
      } else if (s.noacct) [tone, title, desc] = ['warn', 'Счётчики соединений выключены', 'В системе выключен учёт трафика соединений (nf_conntrack_acct = 0), поэтому записать нечего. Включить: sysctl -w net.netfilter.nf_conntrack_acct=1 — действует до перезагрузки роутера.'];
      else if (!flows.length) [tone, title, desc] = ['info', 'Соединений не было', 'За время записи устройство никуда не ходило. Запустите программу и запишите ещё раз.'];
      else if (udpBad.length) {
        [tone, title, desc] = ['bad', 'UDP без ответа', `Устройство шлёт UDP на ${udpBad.slice(0, 3).map((f) => `${f.dst}:${f.dport}`).join(', ')}${udpBad.length > 3 ? ' и ещё ' + (udpBad.length - 3) : ''}, а ответов нет. Так выглядит закрытый голос или игровой сервер. Сайт программы при этом может открываться — у него другие адреса.`];
        const left = nores.length - udpBad.length - quicBad.length;
        const others = [left > 0 ? `без ответа ${left}` : '', stalled.length ? `${froze(stalled.length)} ${stalled.length}` : ''].filter(Boolean);
        if (others.length) notes.push(['Ещё:', ` ${others.join(', ')} — строки сверху таблицы.`]);
      } else if (quicBad.length && nores.length === quicBad.length && !stalled.length) [tone, title, desc] = ['warn', quicTitle, quicText];
      else if (nores.length || stalled.length) {
        tone = 'warn';
        title = nores.length && stalled.length ? `${nfl(nores.length)} без ответа, ${stalled.length} ${froze(stalled.length)}`
          : nores.length ? `${nfl(nores.length)} без ответа` : `${nfl(stalled.length)} ${froze(stalled.length)}`;
        desc = `Отвечают ${rest} из ${flows.length}. Проблемные строки — первые в таблице; у сайтов с именем там есть «Подобрать».`;
      } else [tone, title, desc] = ['ok', `Все ${nfl(flows.length)} отвечают`, 'Ответы пришли на каждое соединение, ни одно не замерло. Если программа всё равно работает плохо, запишите ещё раз, пока проблема видна.'];
      if (!s.died && quicBad.length && desc !== quicText) notes.push([quicTitle + '.', ' ' + quicText]);
      if (!s.died && unseenBad.length) {
        notes.push(['Порт мимо nfqws2.', ` Проблемные направления идут на порты, которых нет в TCP_PORTS/UDP_PORTS: ${ports(unseenBad)}. nfqws2 такой трафик не видит, и стратегии к нему не применяются. Порты задаются в «Основное».`]);
        acts.push(btn('Основное', () => go('#/settings/basic')));
        if (tone === 'ok') tone = 'warn';
      }
      if (!s.died && s.offload === 'unknown') {
        const [heading, text] = connOffloadWarning(s.offload);
        notes.push([heading + '.', ' ' + text]);
        acts.push(btn('Открыть «Устройства»', () => { location.hash = PAGES.dev[0]; }));
        if (tone === 'ok' || tone === 'info') tone = 'warn';
      }
      if (!s.died && s.offload === 'ours') notes.push(['Включено ускорение потоков.', ' После первых пакетов соединения уходят в ускорение: у них перестают расти счётчики, и «нет ответа» может быть ложным. Обход для устройства при этом работает — первые пакеты идут через nfqws2.']);
      vd = zCheckVerdict(tone, eye, title, desc, acts, ...notes.map(([b, t]) => h('p', { class: 'dg-note' }, h('b', { text: b }), t)));
    }

    const tcp = flows.filter((f) => f.proto === 'tcp').length;
    const noansWho = [...new Set(nores.map((f) => name(f) || f.dst))];
    const sub = {
      all: `TCP ${tcp}, UDP ${flows.length - tcp}, соединений ${flows.reduce((a, f) => a + (f.n || 1), 0)}`,
      noans: noansWho.length ? noansWho.slice(0, 2).join(', ') + (noansWho.length > 2 ? ` и ещё ${noansWho.length - 2}` : '') : 'на все пришёл ответ',
      stalled: stalled.length ? [...new Set(stalled.map((f) => 'на ' + kb(f.stall)))].join(', ') : 'ни одно не остановилось',
      unseen: s.running ? 'станет известно после записи' : unseen.length ? ports(unseen) : 'nfqws2 видит все порты',
    };
    const tone = { all: '', noans: udpBad.length ? 'bad' : nores.length ? 'warn' : '', stalled: stalled.length ? 'warn' : '', unseen: unseenBad.length ? 'warn' : '' };
    const tiles = h('div', { class: 'dg-kpi zc-kpi', role: 'group', 'aria-label': 'Показать' }, tabs.map(([k, t, l]) =>
      h('button', { type: 'button', class: ('dg-k zc-f ' + tone[k]).trim(), 'aria-pressed': String(k === tab), disabled: k !== 'all' && !l.length, onclick: () => { tab = k; more = false; draw(s); } },
        h('small', { text: k === 'all' ? 'Все направления' : t }), h('b', {}, s.running && k === 'unseen' ? h('span', { class: 'spin' }) : String(l.length)), h('span', { text: sub[k] }))));

    const SHOW = 12;
    const rows = tabs.find(([k]) => k === tab)[2].slice().sort((a, b) => bad(b) - bad(a));
    const shown = more ? rows : rows.slice(0, SHOW);
    const top = (f) => name(f) || f.as_name;
    const key = (f) => `${f.proto}:${f.dst}:${f.dport}`;
    const pc = (f) => bad(f) ? 'prob ' + verdict(f)[1] : '';
    const tip = (f) => s.running ? null : 'nfqws2: ' + nfqText(f)[0];
    const st = (f) => { const [t, k] = verdict(f); return h('span', { class: 'zc-st ' + k, title: tip(f) }, h('i', { class: 'zlamp ' + k }), t); };
    const go2 = (label, href, title) => h('a', { class: 'btn small', href, title }, h('btn-l', { text: label }));
    const act = (f) => ytRow(f) ? go2('Проверить YouTube', PAGES.yt[0], 'Проверить адреса YouTube, в том числе этот')
      : pickable(f) ? go2('Подобрать', pickLink(f), `Подбор стратегии для ${name(f)}`)
        : voiceRow(f) ? go2('Проверить голос', `${PAGES.voice[0]}?server=${f.dst}:${f.dport}`, 'Проверить голос Discord через этот сервер') : noName(f) || '';
    const tbl = h('div', { class: 'scroll zc-scroll' }, h('table', { class: 'zc-tbl' },
      h('thead', {}, h('tr', {}, ...['Куда / IP', 'Порт', 'Отправлено / получено', 'Статус', ''].map((t, i) => h('th', { class: i === 2 ? 'n' : null, text: t })))),
      h('tbody', {}, shown.map((f) => h('tr', { class: pc(f) || null, 'data-key': key(f) },
        h('td', {}, top(f) ? h('div', { class: 'zc-host', text: top(f) }) : '', h('div', { class: 'zc-ip' + (top(f) ? '' : ' fg'), text: f.dst })),
        h('td', { class: 'zc-port', text: `${f.proto.toUpperCase()} ${f.dport}` }),
        h('td', { class: 'n', title: `отправлено ${plural(f.op, 'пакет', 'пакета', 'пакетов')} / получено ${plural(f.rp, 'пакет', 'пакета', 'пакетов')}`, text: `${kb(f.ob)} / ${kb(f.rb)}` }),
        h('td', {}, st(f)), h('td', { class: 'zc-a' }, act(f)))))));
    const list = h('div', { class: 'zc-list' }, shown.map((f) => h('div', { class: ('zc-sr ' + pc(f)).trim(), 'data-key': key(f) },
      h('b', { class: top(f) ? null : 'mono', text: top(f) || f.dst }), st(f),
      h('span', {}, top(f) ? h('span', { class: 'zc-ip', text: f.dst + ', ' }) : '', `${f.proto.toUpperCase()} ${f.dport}, ${kb(f.ob)} / ${kb(f.rb)}`), act(f))));
    const moreRow = rows.length > shown.length ? h('div', { class: 'zc-more' }, btn(`Ещё ${nfl(rows.length - shown.length)}`, () => { more = true; draw(s); }, 'small', 'down')) : null;
    const box = h('section', { class: 'zy-box zc-box z-fit' },
      h('div', { class: 'zy-h' }, h('h2', { text: `Соединения ${dev || s.ip}, ${flows.length}` }),
        h('span', { text: s.running ? 'запись идёт' : [dev ? s.ip : '', s.finished ? fmtDate(s.finished) : ''].filter(Boolean).join(', ') })),
      ...[flows.length ? keyed(tbl, 'tbl') : null, flows.length ? keyed(list, 'list') : null, keyed(moreRow, 'more'), pcapBox ? keyed(h('div', { class: 'zc-foot' }, pcapBox), 'pcap') : null].filter(Boolean));
    const pod = flows.filter((f) => f.podkop && f.seen !== false).length;
    const shares = s.running || s.died ? null : zShares([
      { title: 'Ответы', sub: nfl(flows.length), segs: [['ok', 'отвечают', flows.length - nores.length - stalled.length], [udpBad.length ? 'bad' : 'warn', 'без ответа', nores.length], ['warn hatch', 'замерли', stalled.length]] },
      { title: 'Кто ведёт трафик', segs: [['mid', 'nfqws2 видит', flows.length - unseen.length - pod], ['info', 'через podkop', pod], ['warn', 'мимо nfqws2', unseen.length]] }]);
    morphKids(out, [keyed(vd, 'vd'), keyed(shares, 'shares'), keyed(tiles, 'tiles'), keyed(box, 'flows')]);
  }

  const s0 = await api('conns_get').catch(() => ({}));
  await loadDevices(s0.ip);
  draw(s0);
  if (s0.running) poll();
}
