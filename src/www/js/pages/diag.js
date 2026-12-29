'use strict';
// Interface: page: blocking diagnosis, the site card.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ============ Диагноз блокировки ============
// Семь ступеней на роутере (api: diag): имя → соединение → запрос мимо nfqws2 → по имени или по адресу →
// открытый HTTP → запрос через nfqws2 → QUIC. Итог — один диагноз и что с ним делать; QUIC — отдельной строкой:
// сайт с закрытым QUIC открывается (браузер переходит на обычное соединение), но с задержкой.

const DIAG_STEPS = [['dns', 'Имя сайта (DNS)'], ['tcp', 'Соединение (TCP 443)'], ['direct', 'Запрос мимо nfqws2'],
  ['sni', 'По имени или по адресу'], ['http', 'Открытый HTTP (порт 80)'], ['via', 'Как открывается сейчас'], ['quic', 'QUIC (HTTP/3, UDP 443)']];
const DIAG_KIND = { timeout: 'нет ответа при установке шифрования', reset: 'соединение сброшено', tls: 'обрыв при установке шифрования', alert: 'сервер отказал в соединении',
  stall: 'шифрование установлено, но ответа нет', freeze: 'загрузка замирает на объёме (16–20 КБ)', connect: 'не удалось подключиться', empty: 'пустой ответ', dns: 'имя не разрешается', other: 'ошибка соединения' };

// Диагноз: уровень плашки, заголовок, пояснение
// Строка ступени QUIC: уровень и текст
function quicStepText(q, qp) {
  if (q.direct.skipped) return ['info', q.direct.skipped, 'не проверен через интерфейс'];
  if (q.direct.ok) return ['ok', `Отвечает без обхода за ${q.direct.ms} мс — QUIC не заблокирован.`, `${q.direct.ms} мс без обхода`];
  if (q.direct.reason !== 'нет ответа') return ['warn', `Проверить не удалось: ${q.direct.reason}.`, 'проверить не удалось'];
  if (q.via?.ok) return ['ok', `Без обхода ответа нет — QUIC этого сайта режут. Через ${qp || 'nfqws2'} отвечает за ${q.via.ms} мс: nfqws2 справляется.`, `${qp || 'nfqws2'}, ${q.via.ms} мс`];
  if (q.h3 === false) return ['info', 'По QUIC не отвечает, и HTTP/3 сайт не объявляет — похоже, он работает только по обычному соединению. Это не блокировка.', 'HTTP/3 не объявлен'];
  if (q.policy) return ['warn', 'Без обхода ответа нет. Через nfqws2 с роутера не проверить: включена политика доступа Keenetic, запросы самого роутера идут мимо nfqws2.', 'не проверить: политика доступа'];
  if (!q.running) return ['warn', 'Без обхода ответа нет, а nfqws2 сейчас остановлен — через него не проверить.', 'nfqws2 остановлен'];
  if (q.h3 === null) return ['warn', 'По QUIC не отвечает ни без обхода, ни через nfqws2; объявляет ли сайт HTTP/3, узнать не удалось.', 'не отвечает'];
  return ['bad', `Сайт объявляет HTTP/3, но по QUIC не отвечает ни без обхода, ни через nfqws2 (${qp ? qp + ' не помогает' : 'QUIC-профиля для него нет'}). Браузер ждёт ответа и только потом переходит на обычное соединение — страницы и видео стартуют с задержкой.`,
    qp ? `не отвечает, ${qp} не помогает` : 'не отвечает, профиля нет'];
}

function diagVerdictText(R) {
  const v = R.verdict;
  const p = v.profile ? `профиль #${v.profile}` : null;
  const how = R.direct && !R.direct.ok ? DIAG_KIND[R.direct.kind] || 'не открывается' : 'не открывается';
  const noPick = 'Подбор стратегии по адресу пока не умеет: если знаете имя сайта, проверьте его.';
  if (R.dns?.status === 'ip') {
    const t = { tls_block: ['bad', 'Соединение рвётся при установке шифрования', 'Похоже на блокировку DPI. ' + noPick],
      isp_page: ['bad', 'Вместо ответа — страница провайдера о блокировке', 'Провайдер подменяет ответ этого адреса. ' + noPick],
      unknown: ['warn', 'Причину определить не удалось', 'Адрес не отвечает, но ни под один известный вид блокировки это не подходит. ' + noPick] }[v.code];
    if (t) return t;
  }
  return {
    // checked from the router and for this one name: a device can still fail (other addresses of the service, QUIC,
    // TLS 1.2, its own DNS) — the verdict says what was checked, the block under it — what to check next
    ok: ['ok', 'С роутера сайт открывается', (p ? `Страница ${R.host || 'сайта'} открывается и мимо nfqws2, и через него (${p}).` : `Страница ${R.host || 'сайта'} открывается без обхода — nfqws2 её не обрабатывает.`)],
    fixed: ['ok', 'Заблокирован, но nfqws2 справляется', `Мимо nfqws2: ${how}. Через ${p || 'nfqws2'} страница сайта открывается с роутера.`],
    broken_by_nfqws: ['warn', 'Сайт не заблокирован — его ломает nfqws2', `Мимо nfqws2 сайт открывается, а через ${p || 'nfqws2'} — нет. Исключите сайт из этого профиля или подберите для него другую стратегию.`],
    nxdomain: ['warn', 'Имя сайта не находится', 'Такого имени нет ни у роутера, ни у защищённого DNS. Проверьте написание — подбор стратегии тут не поможет.'],
    dns_noanswer: ['bad', 'Роутер не получает адрес сайта', 'Защищённый DNS адрес знает, а резолвер роутера — нет. Дело в DNS, а не в nfqws2: стратегии и списки тут не помогут.'],
    dns_fake: dnsSinkhole(R.dns?.system)
      ? ['bad', 'DNS роутера блокирует это имя', `Резолвер роутера отвечает ${R.dns.system[0]}, а защищённый DNS даёт настоящий адрес, и по нему сайт открывается. Так отвечают DNS-серверы с фильтром рекламы и фишинга и списки блокировки. Дело в DNS, а не в nfqws2: уберите имя из блокировки или смените DNS-сервер.`]
      : ['bad', 'Роутер получает не тот адрес (подмена DNS)', 'По адресу от резолвера роутера сайт не открывается, а по адресу от защищённого DNS — открывается. Дело в DNS, а не в nfqws2.'],
    podkop_ok: ['info', 'Сайт идёт через podkop и открывается', 'Соединение уходит в туннель, nfqws2 его не видит.' + (R.direct ? (R.direct.ok ? ' Напрямую, мимо туннеля, сайт тоже открывается.' : ' Напрямую, мимо туннеля, сайт не открывается — туннель ему нужен.') : '')],
    podkop_fail: ['bad', 'Сайт идёт через podkop и не открывается', 'Соединение уходит в туннель, nfqws2 его не видит. Проблема на стороне туннеля или самого сайта.'],
    sni_block: ['bad', 'Блокировка по имени сайта (DPI)', 'Это тот случай, с которым справляется nfqws2. ' + (p ? `Нынешний ${p} не помогает — нужна другая стратегия.` : 'Сейчас nfqws2 этот сайт не обрабатывает.')],
    tls_block: ['bad', 'Соединение рвётся при установке шифрования', 'Похоже на блокировку DPI, но подтвердить, что режут именно по имени, не удалось. Подбор стратегии стоит попробовать.'],
    dns_other: ['warn', 'Закрыт адрес, который выдаёт ваш DNS', `Закрыт по IP только адрес, который получает роутер; адрес ${R.other?.ip} от DNS ${R.other?.from} отвечает` + (R.other?.open ? ', и сайт по нему открывается даже без обхода' : '') + `. У больших сетей разные DNS выдают разные адреса — дело в DNS, туннель не нужен. Смените DNS роутера (например, на ${R.other?.from}) или настройте для этого сайта отдельный DNS` + (R.other?.open ? '.' : ', а если сайт и тогда не откроется — подберите стратегию: блокировку по имени nfqws2 снимает.')],
    ip_block: ['bad', 'Заблокирован адрес (по IP)', 'Пакеты до сервера не доходят вовсе. nfqws2 меняет пакеты, а не маршрут, поэтому подбор стратегии не поможет — нужен туннель (podkop, VPN).'],
    port_block: ['bad', 'Не отвечает порт 443', 'Открытый HTTP на этом адресе отвечает, а HTTPS — нет. Стратегии nfqws2 это не исправят — нужен туннель (podkop, VPN).'],
    freeze: ['bad', 'Ограничение «16–20 КБ»', FREEZE_HINT],
    isp_page: ['bad', 'Вместо сайта — страница провайдера о блокировке', 'Провайдер подменяет ответ сайта. Подбор стратегии может помочь.'],
    site_error: ['warn', 'Сервер сайта отказал в соединении', 'Отказ пришёл от самого сервера, а не от провайдера — похоже на неполадку сайта.'],
    http_fail: ['warn', HTTP_FAIL_TITLE, R.via?.http ? httpFailText(R.via.http) : ''],
    unknown: ['warn', 'Причину определить не удалось', 'Сайт не открывается, но ни под один известный вид блокировки это не подходит. Можно попробовать подбор стратегии.'],
  }[v.code] || ['warn', 'Причину определить не удалось', ''];
}

// The site opens from the router, but not on a device — what is worth checking next. The diagnosis checks one name over
// TLS 1.3 from the router itself: a service's video and pictures come from other names, a browser may go over QUIC,
// a TV may speak only TLS 1.2, a device may use its own DNS
function deviceNext(host, R) {
  return h('div', { class: 'notice info diag-next' }, icon('info'), h('div', { class: 'grow' },
    h('b', { text: 'Если на устройстве всё равно не открывается' }), deviceNextList(host, R)));
}

function deviceNextList(host, R) {
  const q = encodeURIComponent(host);
  const quicBad = R.quic?.blocked;
  return h('ul', { class: 't sm' },
      h('li', {}, 'Сервис может брать видео и картинки с других адресов (у YouTube — googlevideo.com, ytimg.com). ', h('a', { href: '#/tests/conns', text: 'Соединения устройства' }), ' покажут, куда оно ходит и где нет ответа.'),
      h('li', {}, quicBad ? 'По QUIC (HTTP/3) сайт не отвечает — браузер ждёт и только потом уходит на обычное соединение. ' : 'Браузер мог пойти по QUIC (HTTP/3). ',
        h('a', { href: `#/tests?host=${q}&proto=quic`, text: 'Подбор для QUIC' }), '.'),
      h('li', {}, 'Программа (игровой клиент, лаунчер) может качать с других серверов, и соединения с ними замирают после 16–20 КБ. ', h('a', { href: PAGES.frz[0], text: 'DPI-детектор' }), ' проверит крупные зарубежные сети.'),
      h('li', {}, 'Смарт-ТВ и приставки часто умеют только TLS 1.2. ', h('a', { href: `#/tests?host=${q}&tls12=1`, text: 'Подбор как для старых устройств (TLS 1.2)' }), '.'),
      h('li', { text: 'У устройства может быть свой DNS (защищённый DNS в браузере) или IPv6 — тогда оно ходит другими адресами, чем роутер.' }));
}

const DIAG_BREAK = { timeout: 'при шифровании', reset: 'сброс соединения', tls: 'при шифровании', alert: 'отказ сервера', stall: 'после шифрования',
  freeze: 'на 16–20 КБ', connect: 'при подключении', empty: 'пустой ответ', dns: 'в DNS', other: 'ошибка соединения' };
function diagTiles(R, done) {
  const wait = (label) => ['skip', label, done ? 'не проверялось' : 'ждёт', ''];
  const d = R.dns, dr = R.direct, tunnel = d?.podkop;
  const bypass = tunnel ? 'напрямую, мимо туннеля' : 'мимо nfqws2';
  let block = wait('Блокировка');
  if (d?.status === 'nxdomain') block = ['warn', 'Блокировка', 'имени нет', 'ни у роутера, ни у защищённого DNS'];
  else if (d?.status === 'fake') block = ['bad', 'Блокировка', 'в DNS', `роутер получил ${d.system[0]}`];
  else if (R.sni) block = ['warn', 'Блокировка', R.sni.by_name ? 'по имени (SNI)' : 'есть',
    R.sni.foreign_addr?.blocked ? 'имя рвётся и на чужом адресе' : R.sni.foreign_name?.reached ? 'с именем ya.ru адрес отвечает' : 'по имени или по адресу — не показательно'];
  else if (dr?.isp_page) block = ['bad', 'Блокировка', 'страница провайдера', bypass];
  else if (dr?.ok) block = ['ok', 'Блокировка', 'нет', `${bypass} сайт отвечает`];
  else if (dr) block = ['bad', 'Блокировка', 'есть', DIAG_KIND[dr.kind] || 'не открывается'];
  else if (R.tcp && !R.tcp.some((x) => x.ok)) block = R.other?.ok ? ['warn', 'Блокировка', 'адрес от вашего DNS', `${R.other.ip} от ${R.other.from} отвечает`] : ['bad', 'Блокировка', 'по адресу (IP)', 'пакеты не доходят'];
  let brk = wait('Где рвётся');
  if (d?.status === 'nxdomain') brk = ['skip', 'Где рвётся', 'не проверялось', 'имени нет'];
  else if (dr?.isp_page) brk = ['bad', 'Где рвётся', 'подмена ответа', bypass];
  else if (dr?.ok) brk = ['ok', 'Где рвётся', 'нигде', `HTTP ${dr.code}, ${dr.ms} мс ${bypass}`];
  else if (dr) brk = ['bad', 'Где рвётся', DIAG_BREAK[dr.kind] || 'не открывается', bypass];
  else if (R.tcp && !R.tcp.some((x) => x.ok)) brk = ['bad', 'Где рвётся', 'при подключении', 'нет ответа на TCP 443'];
  const v = R.via;
  const where = tunnel ? 'через podkop' : v?.profile ? `через профиль #${v.profile}` : 'без обхода';
  const https = !v ? wait('Обычный HTTPS') : v.ok ? ['ok', 'Обычный HTTPS', where, `HTTP ${v.code}, ${v.ms} мс`] : ['bad', 'Обычный HTTPS', 'не открывается', v.reason];
  let quic = wait('QUIC (HTTP/3)');
  if (tunnel) quic = ['skip', 'QUIC (HTTP/3)', 'не проверялся', 'сайт идёт через podkop'];
  else if (d?.status === 'ip') quic = ['skip', 'QUIC (HTTP/3)', 'не проверялся', 'нужно имя сайта'];
  else if (R.quic) {
    const q = R.quic, qp = q.profile ? `профиль #${q.profile}` : null;
    const [lvl] = quicStepText(q, qp);
    quic = q.direct.skipped ? ['info', 'QUIC (HTTP/3)', 'не проверен', 'маршрут не через интерфейс']
      : q.direct.ok ? ['ok', 'QUIC (HTTP/3)', 'не заблокирован', `${q.direct.ms} мс без обхода`]
      : q.via?.ok ? ['ok', 'QUIC (HTTP/3)', `через ${qp || 'nfqws2'}`, `без обхода режут, ${q.via.ms} мс`]
        : q.h3 === false ? ['info', 'QUIC (HTTP/3)', 'не нужен', 'сайт не объявляет HTTP/3']
          : lvl === 'bad' ? ['bad', 'QUIC (HTTP/3)', 'нет ответа', qp ? `${qp} не помогает` : 'QUIC-профиля для сайта нет']
            : ['warn', 'QUIC (HTTP/3)', 'не проверить', q.policy ? 'политика доступа Keenetic' : !q.running ? 'nfqws2 остановлен' : 'нет ответа'];
  }
  return [block, brk, https, quic];
}

const DIAG_LEARN = ['не подменяет ли DNS адрес сайта', 'доходят ли пакеты до адреса', 'открывается ли сайт без обхода', 'режут по имени сайта или по адресу',
  'отвечает ли сайт без шифрования', 'через что сайт открывается сейчас: nfqws2, podkop или напрямую', 'отвечает ли сайт по HTTP/3'];
const DIAG_OPENS = ['ok', 'fixed', 'podkop_ok', 'http_fail'];
const DIAG_HIST = 'nfqws-ui-diag-hist';
const diagHistGet = () => { try { const a = JSON.parse(localStorage.getItem(DIAG_HIST)); return Array.isArray(a) ? a.filter((e) => e && e.host && Array.isArray(e.tiles) && Array.isArray(e.steps)) : []; } catch { return []; } };
const diagHistPut = (e) => { try { localStorage.setItem(DIAG_HIST, JSON.stringify([e, ...diagHistGet().filter((x) => x.host !== e.host || x.tls12 !== e.tls12 || (x.iface || '') !== (e.iface || ''))].slice(0, 8))); } catch { /* нет хранилища */ } };
const diagWhen = (t) => `${fmtDay(t).toLowerCase()}, ${fmtTime(t)}`;

async function viewDiag(main, r, bare = false) {
  const KEY = 'nfqws-ui-recent';
  const recentGet = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
  const input = h('input', { class: 'input mono grow', id: 'd-host', value: r.q.get('host') || '', placeholder: 'rutracker.org или 1.2.3.4', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', inputmode: 'url', enterkeyhint: 'go', 'aria-label': 'Сайт или адрес для диагноза' });
  // «as old devices»: every request of the diagnosis over TLS 1.2, and «Подобрать стратегию» opens the pick the same way
  const tls12 = h('input', { type: 'checkbox', id: 'd-tls12', checked: r.q.get('tls12') === '1' });
  const tlsHref = (href, on) => on ? href + (href.includes('?') ? '&' : '?') + 'tls12=1' : href;
  // «Через интерфейс» (NFQ-L540): «как обычно» или интерфейс из ISP_INTERFACE; список берём с роутера до первого запуска
  const ifaceSel = h('select', { class: 'select ml', id: 'd-iface', 'aria-label': 'Через интерфейс' }, h('option', { value: '', text: 'как обычно' }));
  const ifaceNote = h('span', { class: 'sm muted', hidden: true });
  let ifaceLoadFailed = false;
  const ifaceReady = api('diag_ifaces', {}, { quiet: true }).then((x) => {
    x.ifaces.forEach((i) => ifaceSel.append(h('option', { value: i.name, text: i.name + (i.logical.length ? ', ' + i.logical.join(', ') : '') })));
    if (x.locked) { ifaceSel.disabled = true; ifaceNote.textContent = x.locked; ifaceNote.hidden = false; }
    ifaceSel.value = r.q.get('iface') || '';
  }).catch(() => { ifaceLoadFailed = true; ifaceSel.disabled = true; });
  const ifaceRow = h('div', { class: 'row' }, h('label', { class: 'sm', for: 'd-iface', text: 'Через интерфейс' }), ifaceSel, ifaceNote);
  const ifaceHref = (href) => ifaceSel.value ? href + (href.includes('?') ? '&' : '?') + 'iface=' + encodeURIComponent(ifaceSel.value) : href;
  const headTitle = (old, via) => 'Что проверено' + (old ? ' — по TLS 1.2' : '') + (via ? ' — через ' + via : '');
  const z = getLook().variant === 'z';
  const verdictBox = h('div', { class: 'stack dg-vbox' });
  const rows = {};
  const zToggle = (row) => { const open = row.classList.toggle('open'); row.firstChild.setAttribute('aria-expanded', open); row.lastChild.hidden = !open; };
  const stepsEl = h('div', { class: 'dsteps' }, DIAG_STEPS.map(([id, title]) => (rows[id] = z
    ? h('div', { class: 'dg-row' }, h('button', { type: 'button', class: 'dg-st', 'aria-expanded': 'false', onclick: () => zToggle(rows[id]) },
      h('i', { class: 'zlamp skip' }), h('span', { class: 'nm', text: title }), h('span', { class: 'vl' }), h('span', { class: 'car', 'aria-hidden': 'true' })), h('p', { class: 'dg-more', hidden: true }))
    : h('div', { class: 'dstep' }, h('span', { class: 'lvl' }), h('b', { text: title }), h('span', { class: 'sm muted' })))));
  const panelEl = z ? h('section', { class: 'panel dg-steps', style: 'gap:0' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Что проверено' }), h('span', { class: 'dg-tap', text: 'нажмите на шаг' })), stepsEl)
    : panel('Что проверено', null, stepsEl);
  panelEl.hidden = true;
  const tilesEl = h('div', { class: 'dg-kpi', hidden: true });
  const sideEl = h('div', { class: 'dg-side' });
  const intro = h('p', { class: 'sm muted' }, (z ? 'Семь шагов, 10–30 секунд. Ваш трафик и основной nfqws2 не затрагиваются.'
    : 'Роутер по шагам выясняет, почему сайт не открывается: DNS, блокировка по имени или по адресу, заморозка — и поможет ли подбор стратегии. Занимает 10–30 секунд. Ваш трафик и основной nfqws2 не затрагиваются.')
    + ' Можно ввести и IPv4-адрес — для игр и программ, которые ходят без имени.', newTag('diag:ip'));
  const ICON = { ok: () => levelIcon('ok'), bad: () => levelIcon('error'), warn: () => levelIcon('warning'), info: () => levelIcon('info'), run: () => h('span', { class: 'spin' }), skip: () => h('span', { class: 'lvl faint', text: '–' }) };
  let R = {}, stepNo = 0, done = false, prev = null, snap = {};
  const zTileEls = (list) => tilesEl.replaceChildren(...list.map(([lvl, label, value, sub], i) => {
    const was = prev?.tiles[i]?.[2];
    return h('div', { class: 'dg-k ' + lvl }, h('small', { text: label }), h('b', { text: value }), sub ? h('span', { text: sub }) : null,
      was && was !== value ? h('span', { class: 'was', text: 'было: ' + was }) : null);
  }));
  const zTiles = () => zTileEls(diagTiles(R, done));
  const set = (id, state, text, short) => {
    snap[id] = [state, text, short || ''];
    if (z) {
      const [btnEl, more] = rows[id].children;
      btnEl.firstChild.replaceWith(state === 'run' ? h('span', { class: 'spin' }) : h('i', { class: 'zlamp ' + state }));
      btnEl.children[2].textContent = short || text;
      btnEl.children[2].className = 'vl ' + state;
      more.textContent = text;
      rows[id].classList.toggle('skip', state === 'skip');
      zTiles();
      return;
    }
    rows[id].firstChild.replaceWith(ICON[state]()); rows[id].lastChild.textContent = text; rows[id].classList.toggle('skip', state === 'skip');
  };
  const zRun = (host, old) => verdictBox.replaceChildren(h('section', { class: 'dg-vd now' },
    h('div', { class: 'dg-vd-main' }, h('div', { class: 'dg-eye' }, h('span', { class: 'spin' }), h('span', { text: `Шаг ${Math.max(stepNo, 1)} из ${DIAG_STEPS.length}` + (old ? ', по TLS 1.2' : '') })),
      h('div', { class: 'dg-title', text: `Проверяю ${host}` }), h('p', { class: 'dg-desc', text: 'Роутер по шагам выясняет, почему сайт не открывается. Ваш трафик и основной nfqws2 не затрагиваются.' }),
      h('div', { class: 'dg-prog' }, h('i', { style: `width:${Math.round(Math.max(stepNo - 1, 0) / DIAG_STEPS.length * 100)}%` })))));
  const zVerdict = (lvl, title, text, acts, old, t, via) => h('section', { class: 'dg-vd ' + lvl },
    h('div', { class: 'dg-vd-main' }, h('div', { class: 'dg-eye' }, h('i', { class: 'zlamp ' + lvl }),
      h('span', { text: (t ? `Итог, проверено ${fmtDay(t).toLowerCase()} в ${fmtTime(t)}` : 'Итог') + (old ? ', по TLS 1.2' : '') + (via ? ', через ' + via : '') })),
      h('div', { class: 'dg-title', text: title }), text ? h('p', { class: 'dg-desc', text }) : null), acts);
  const makeActs = (host, v, quicBlocked, old) => {
    const prof = v.profile;
    return h('div', { class: z ? 'dg-acts' : 'notice-actions' },
      prof && v.code === 'broken_by_nfqws' ? btn('Исключить из профиля', () => excludeDialog(host, prof), 'small primary') : null,
      prof && v.code === 'broken_by_nfqws' ? newTag('diag:exclude') : null,
      v.pick ? btn('Подобрать стратегию', () => go(tlsHref(pickHref(host), old)), 'small primary', 'tests', old ? { title: 'Подбор тоже по TLS 1.2 — как для старых устройств' } : {}) : null,
      quicBlocked ? btn('Подобрать для QUIC', () => go('#/tests?host=' + encodeURIComponent(host) + '&proto=quic'), 'small', 'tests', { title: 'По QUIC (HTTP/3) сайт не отвечает ни без обхода, ни через nfqws2 — подобрать стратегию для UDP 443' }) : null,
      v.code === 'http_fail' && v.http ? httpPickBtn(host, v.http) : null,
      prof && ['broken_by_nfqws', 'sni_block', 'tls_block', 'fixed', 'http_fail'].includes(v.code) ? h('a', { class: 'btn small', href: `#/settings/p${prof}`, text: `Профиль #${prof}` }) : null,
      btn('Ещё раз', () => run((v.asked_http ? 'http://' : '') + host), 'small ghost', 'refresh'));
  };
  const zAdvice = (host, R) => sideEl.replaceChildren(h('section', { class: 'panel dg-adv diag-next' }, h('h2', { text: 'Если на устройстве всё равно не открывается' }), deviceNextList(host, R)));
  const zOpenFirstBad = () => { const first = DIAG_STEPS.map(([id]) => rows[id]).find((row) => row.querySelector('.vl.bad')); if (first) zToggle(first); };
  const zReset = () => { intro.hidden = true; firstEl.hidden = true; panelEl.hidden = false; tilesEl.hidden = false; sideEl.replaceChildren(); DIAG_STEPS.forEach(([id]) => rows[id].classList.contains('open') && zToggle(rows[id])); };
  const firstEl = h('section', { class: 'panel dg-steps dg-first', style: 'gap:0' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Что проверит диагноз' })),
    DIAG_STEPS.map(([, title], i) => h('div', { class: 'dg-row' }, h('div', { class: 'dg-st' }, h('i', { class: 'zlamp skip' }), h('span', { class: 'nm', text: title }), h('span', { class: 'vl', text: DIAG_LEARN[i] })))));
  const histEl = h('div', { class: 'dg-histbox' });
  const savedHref = (e) => { const u = diagHref(e.host); return tlsHref(u + (u.includes('?') ? '&' : '?') + 'saved=1', e.tls12) + (e.iface ? '&iface=' + encodeURIComponent(e.iface) : ''); };
  const zUrl = (hash) => { if (!z || bare || !main.isConnected || location.hash === hash) return; history.replaceState(null, '', hash); S.shownHash = location.hash; };
  if (z && !bare) input.addEventListener('input', () => { if (!input.value.trim()) zUrl('#/diag'); });
  const zHist = (cur) => {
    const list = diagHistGet();
    firstEl.hidden = !!list.length || !panelEl.hidden;
    histEl.replaceChildren(list.length ? h('section', { class: 'panel dg-hist' },
      h('div', { class: 'panel-h' }, h('h2', { text: 'Последние проверки' }), h('span', { class: 'dg-cols', 'aria-hidden': 'true' }, ['Блокировка', 'Где рвётся', 'HTTPS', 'QUIC'].map((x) => h('span', { text: x }))), h('span', { class: 'dg-tcol' })),
      list.map((e) => h('a', { class: 'dg-hrow' + (e.host === cur ? ' on' : ''), href: savedHref(e) }, h('i', { class: 'zlamp ' + e.lvl }),
        h('span', { class: 'dg-hsite' }, h('b', { text: e.host + (e.tls12 ? ', TLS 1.2' : '') + (e.iface ? ', через ' + e.iface : '') }), h('span', { class: e.lvl, text: e.title })),
        h('span', { class: 'dg-mini', title: e.tiles.map((t) => `${t[1]}: ${t[2]}`).join('\n') }, e.tiles.map((t) => h('i', { class: 'zlamp ' + t[0] }))),
        h('time', { text: diagWhen(e.t) })))) : null);
  };
  const zSaved = (e) => {
    R = { host: e.host }; done = true; prev = null;
    input.value = e.host; tls12.checked = !!e.tls12; ifaceSel.value = e.iface || '';
    zReset();
    panelEl.querySelector('.panel-h h2').textContent = headTitle(e.tls12, e.iface);
    DIAG_STEPS.forEach(([id], i) => set(id, ...(e.steps[i] || ['skip', 'Не проверялось.', 'не проверялось'])));
    zTileEls(e.tiles);
    verdictBox.replaceChildren(zVerdict(e.lvl, e.title, e.text, makeActs(e.host, e, e.quicBlocked, e.tls12), e.tls12, e.t, e.iface));
    if (DIAG_OPENS.includes(e.code)) zAdvice(e.host, { quic: { blocked: e.quicBlocked } });
    zOpenFirstBad();
    zHist(e.host);
  };
  let seq = 0;

  async function run(raw) {
    const my = ++seq;
    const askedHttp = /^\s*http:\/\//i.test(raw);
    let host = raw.trim().replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '').replace(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/, '$1');
    if (!host) return;
    input.value = host;
    panelEl.hidden = false;
    verdictBox.replaceChildren();
    R = { host };   // the name — for the verdict text («Страница … открывается»)
    stepNo = 0; done = false; snap = {};
    const old = tls12.checked;
    const ifc = ifaceSel.value;
    prev = z ? diagHistGet().find((e) => e.host === host && !!e.tls12 === old && (e.iface || '') === ifc) || null : null;
    if (z) { zReset(); zHist(host); }
    DIAG_STEPS.forEach(([id]) => set(id, 'skip', 'ожидает'));
    panelEl.querySelector('.panel-h h2').textContent = headTitle(old, ifc);
    const step = async (id, data) => {
      if (z) { stepNo = DIAG_STEPS.findIndex(([s]) => s === id) + 1; zRun(host, old); }
      set(id, 'run', 'проверяю…');
      const res = await api('diag', { step: id, host, tls12: old, iface: ifc, ...data });
      if (my !== seq || !stepsEl.isConnected) throw new Error('cancelled');
      return res;
    };
    try {
      // 1. имя
      const byIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
      const d = R.dns = byIp ? { host, status: 'ip', ips: [host], system: [], ref: [], alt: [], doh: [], podkop: false } : await step('dns');
      host = d.host;
      const names = d.doh.filter((x) => x.ok).map((x) => x.name).join(' и ') || 'защищённый DNS';
      const sys = d.system.slice(0, 3).join(', ');
      const ref = d.ref.slice(0, 3).join(', ');
      if (byIp) set('dns', 'skip', 'Введён адрес — DNS не нужен.', 'не нужно: адрес');
      else set('dns',{ ok: 'ok', podkop: 'info', differs: 'warn', unverified: 'warn' }[d.status] || 'bad', {
        ok: `Адрес ${sys} — тот же, что отвечает защищённый DNS (${names}). Подмены нет.`,
        nxdomain: d.doh_answered ? 'Такого имени нет — ни у роутера, ни у защищённого DNS.' : 'Роутер адрес не нашёл, а защищённый DNS недоступен — сверить не с чем.',
        no_system: `Роутер адрес не получил, а защищённый DNS отвечает: ${ref}.`,
        podkop: `Роутер отдаёт служебный адрес podkop (${sys}): сайт уходит в туннель. Настоящий адрес — ${ref}.`,
        fake: dnsSinkhole(d.system)
          ? `Роутер получил ${sys}: так DNS сам блокирует имя (фильтр рекламы или фишинга у DNS-сервера, свой список блокировки). Защищённый DNS отвечает: ${ref}. Уберите имя из блокировки или смените DNS-сервер — устройства сети получают тот же адрес.`
          : `Роутер получил ${sys} — это не адрес сайта (часто так выглядит заглушка провайдера). Защищённый DNS отвечает: ${ref}. Включите в роутере DNS-over-HTTPS или DNS-over-TLS — иначе устройства сети получают тот же неверный адрес.`,
        differs: `Роутер получил ${sys}, защищённый DNS — ${ref}. У больших сетей ответы различаются; решит запрос к сайту.`,
        unverified: `Адрес ${sys}. Сверить не с чем: защищённый DNS ${d.doh_answered ? 'такого имени не знает' : 'недоступен'}.`,
      }[d.status], {
        ok: 'подмены нет', nxdomain: 'имени нет', no_system: 'роутер адрес не получил', podkop: 'адрес podkop',
        fake: dnsSinkhole(d.system) ? 'DNS блокирует имя' : 'подмена адреса', differs: 'ответы различаются', unverified: 'сверить не с чем',
      }[d.status]);
      if (d.status !== 'nxdomain') {
        // 2. соединение
        const tcp = R.tcp = (await step('tcp', { ips: d.ips })).results;
        const up = tcp.filter((x) => x.ok);
        const ip = up[0]?.ip;
        set('tcp', !up.length ? 'bad' : up.length < tcp.length ? 'warn' : 'ok', !up.length ? `Нет ответа ни от одного из ${plural(tcp.length, 'адреса', 'адресов', 'адресов')} — пакеты не доходят.`
          : `Установлено за ${up[0].ms} мс` + (up.length < tcp.length ? `; не отвечают: ${tcp.filter((x) => !x.ok).map((x) => x.ip).join(', ')}.` : ' — адрес не заблокирован.'),
        !up.length ? 'нет ответа' : `${up[0].ms} мс, ` + (up.length < tcp.length ? 'часть адресов молчит' : 'адрес открыт'));
        // закрыты все адреса от своего DNS — может быть, другой DNS выдаёт рабочий (у Meta, Google, CDN так бывает)
        if (!up.length && !d.podkop && !byIp) {
          set('tcp', 'run', 'Нет ответа. Спрашиваю адреса у других DNS…');
          const o = R.other = await api('diag', { step: 'other', host, tls12: old, iface: ifc, tried: [...new Set([...d.system, ...d.ref, ...d.ips])] });
          if (my !== seq || !stepsEl.isConnected) throw new Error('cancelled');
          set('tcp', o.ok ? 'warn' : 'bad', `Нет ответа ни от одного из ${plural(tcp.length, 'адреса', 'адресов', 'адресов')}. `
            + (o.ok ? `Но адрес ${o.ip} (его выдаёт DNS ${o.from}) отвечает` + (o.open ? ' — и сайт по нему открывается даже без обхода.' : '.')
              : o.checked.length ? `Другие DNS выдают ${o.checked.map((c) => c.ip).join(', ')} — не отвечают и они.` : 'Другие DNS выдают те же адреса.'),
            o.ok ? `отвечает ${o.ip} от ${o.from}` : 'нет ответа');
        }
        // 3. запрос мимо nfqws2
        if (ip) {
          const dr = R.direct = await step('direct', { ip });
          if (!dr.ok && d.alt.length) {
            const alt = await step('direct', { ip: d.alt[0] });
            if (alt.ok) R.alt_ok = true;
          }
          set('direct', dr.isp_page ? 'bad' : dr.ok ? 'ok' : 'bad', dr.isp_page ? 'Вместо сайта пришла страница провайдера о блокировке.'
            : dr.ok ? `Сайт отвечает: HTTP ${dr.code}, ${dr.ms} мс.` : `Не открывается: ${DIAG_KIND[dr.kind] || dr.error}.` + (R.alt_ok ? ' По адресу от защищённого DNS — открывается.' : ''),
          dr.isp_page ? 'страница провайдера' : dr.ok ? `HTTP ${dr.code}, ${dr.ms} мс` : DIAG_KIND[dr.kind] || 'не открывается');
          // 4. по имени или по адресу
          if (byIp) set('sni', 'skip', 'Не нужно: у адреса нет имени.', 'не нужно: адрес');
          else if (!dr.ok && !dr.isp_page && ['timeout', 'reset', 'tls', 'alert', 'stall', 'empty'].includes(dr.kind) && !R.alt_ok) {
            const s = R.sni = await step('sni', { ip });
            set('sni', s.by_name ? 'ok' : 'warn', s.foreign_addr?.blocked ? 'Имя сайта рвётся даже на постороннем адресе — режут именно по имени.'
              : s.foreign_name?.reached ? 'С именем ya.ru этот же адрес отвечает — значит, режут именно по имени сайта.'
                : 'Не показательно: с чужим именем этот адрес тоже не отвечает.',
            s.foreign_addr?.blocked || s.foreign_name?.reached ? 'режут по имени' : 'не показательно');
          } else set('sni', 'skip', dr.ok ? 'Не нужно: сайт отвечает.' : 'Не проверялось.', dr.ok ? 'не нужно' : 'не проверялось');
        } else {
          set('direct', 'skip', 'Не проверялось: соединения нет.', 'не проверялось');
          set('sni', 'skip', 'Не проверялось: соединения нет.', 'не проверялось');
        }
        // 5. открытый HTTP — когда HTTPS не отвечает
        if (!ip || (R.direct && !R.direct.ok && R.direct.kind !== 'freeze')) {
          const ht = R.http = await step('http', { ip: ip || d.ips[0] });
          set('http', ht.isp_page ? 'bad' : ht.ok ? 'ok' : 'warn', ht.isp_page ? 'Отвечает страница провайдера о блокировке.'
            : ht.ok ? `Отвечает: HTTP ${ht.code}` + (ht.redirect ? ` → ${ht.redirect.slice(0, 60)}` : '') + '.' : `Тоже не отвечает (${ht.kind === 'timeout' || ht.kind === 'stall' ? 'нет ответа' : DIAG_KIND[ht.kind] || 'ошибка'}).`,
            ht.isp_page ? 'страница провайдера' : ht.ok ? `HTTP ${ht.code}` : 'не отвечает');
        } else set('http', 'skip', 'Не нужно.', 'не нужно');
        // 6. как сейчас
        const via = R.via = await step('via', { http: !d.podkop, force: askedHttp });
        const ht = via.http;
        const htBad = httpFailed(ht);
        if (ht?.direct) set('http', ht.direct.isp_page ? 'bad' : ht.direct.ok ? 'ok' : 'warn', ht.direct.ok ? `Мимо nfqws2 отвечает: HTTP ${ht.direct.code}.` : `Мимо nfqws2: ${ht.direct.reason}.`,
          ht.direct.ok ? `HTTP ${ht.direct.code}` : ht.direct.isp_page ? 'страница провайдера' : ht.direct.refused ? 'соединение отклонено' : 'не отвечает');
        const where = d.podkop ? 'через podkop' : via.profile ? `через профиль #${via.profile}` : 'nfqws2 его не обрабатывает';
        set('via', !via.ok ? 'bad' : htBad ? 'warn' : 'ok', (via.ok ? `Открывается: HTTP ${via.code}, ${via.ms} мс — ${where}.` : `Не открывается: ${via.reason} — ${where}.`)
          + (htBad ? ` По HTTP не открывается: ${ht.reason}${ht.profile ? ` — через профиль #${ht.profile}` : ''}.` : ht && !ht.ok ? httpNote(ht) : askedHttp && ht?.ok ? (via.ok ? ' По HTTP тоже открывается.' : ` По HTTP открывается: HTTP ${ht.code}.`) : '')
          + (via.running ? '' : ' nfqws2 сейчас остановлен.'),
        !via.ok ? 'не открывается' : htBad ? 'HTTPS открывается, HTTP нет' : `HTTP ${via.code}, ${via.ms} мс`);
        // 7. QUIC: настоящий первый пакет HTTP/3 на имя сайта — мимо nfqws2 и через него
        const qip = ip || d.ips[0];
        if (byIp) set('quic', 'skip', 'Не проверялось: первый пакет QUIC несёт имя сайта, а у адреса его нет.', 'нужно имя сайта');
        else if (d.podkop || !qip) set('quic', 'skip', d.podkop ? 'Не проверялось: сайт идёт через podkop.' : 'Не проверялось: адреса нет.', 'не проверялось');
        else {
          const q = R.quic = await step('quic', { ip: qip });
          const qp = q.profile ? `профиль #${q.profile}` : null;
          const [lvl, text, short] = quicStepText(q, qp);
          q.blocked = lvl === 'bad';
          set('quic', lvl, text, short);
        }
      } else {
        DIAG_STEPS.slice(1).forEach(([id]) => set(id, 'skip', 'Не проверялось.', 'не проверялось'));
      }
      R.verdict = await api('diag', { step: 'verdict', host, tls12: old, iface: ifc, r: R });
      if (my !== seq) return;
      const [lvl, title, text] = diagVerdictText(R);
      const next = DIAG_OPENS.includes(R.verdict.code);
      const http = R.verdict.code === 'http_fail' && R.via?.http ? { profile: R.via.http.profile, running: R.via.http.running } : null;
      const acts = makeActs(host, { ...R.verdict, http, asked_http: askedHttp }, R.quic?.blocked, old);
      done = true;
      const tiles = diagTiles(R, true);
      diagHistPut({ host, t: routerNow(), tls12: old, iface: ifc, lvl, title, text, code: R.verdict.code, pick: !!R.verdict.pick, profile: R.verdict.profile || null, http, asked_http: askedHttp,
        quicBlocked: !!R.quic?.blocked, tiles, steps: DIAG_STEPS.map(([id]) => snap[id]) });
      if (z && stepsEl.isConnected) zUrl(savedHref({ host, tls12: old, iface: ifc }));
      if (z) {
        zTileEls(tiles);
        verdictBox.replaceChildren(zVerdict(lvl, title, text, acts, old, null, ifc));
        if (next) zAdvice(host, R);
        zOpenFirstBad();
        zHist(host);
      } else verdictBox.replaceChildren(notice(lvl, title, text, acts), next ? deviceNext(host, R) : null);
      try { localStorage.setItem(KEY, JSON.stringify([host, ...recentGet().filter((x) => x !== host)].slice(0, 8))); } catch { /* нет хранилища */ }
    } catch (e) {
      if (e.message === 'cancelled' || my !== seq) return;
      done = true;
      DIAG_STEPS.forEach(([id]) => { if (rows[id].querySelector('.spin')) set(id, 'bad', 'не удалось проверить'); });
      verdictBox.replaceChildren(z ? zVerdict('bad', 'Диагноз не завершён', e.message, null, tls12.checked) : notice('bad', 'Диагноз не завершён', e.message));
    }
  }

  const start = () => {
    const v = input.value.trim();
    if (!v) return;
    const name = v.replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, ''), http = /^http:\/\//i.test(v);
    if (bare || (r.q.get('host') === name && (r.q.get('tls12') === '1') === tls12.checked && (r.q.get('http') === '1') === http && (r.q.get('iface') || '') === ifaceSel.value)) { run(v); return; }
    const u = ifaceHref(tlsHref(diagHref(name), tls12.checked));
    go(askHttpHref(u, http));
  };
  const recent = recentGet();
  main.append(
    bare ? null : h('div', { class: 'vh' }, h('h1', { text: 'Диагноз блокировки' })),
    panel(null, null,
      h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); start(); } }, input, h('button', { class: 'btn primary', type: 'submit' }, 'Проверить', z ? null : icon('arrow'))),
      z ? h('label', { class: 'chk' }, tls12, 'проверять как старые устройства (TLS 1.2), для смарт-ТВ и приставок', newTag('diag:tls12'))
        : h('label', { class: 'chk' }, tls12, 'проверять как старые устройства (TLS 1.2)', newTag('diag:tls12'),
          h('span', { class: 'sm muted', text: ' — для смарт-ТВ и приставок' })),
      ifaceRow,
      z || bare ? null : h('div', { class: 'recent' }, recent.map((x) => h('button', { class: 'chip', type: 'button', text: x, onclick: () => go(ifaceHref(tlsHref(diagHref(x), tls12.checked))) }))),
      intro),
    verdictBox, z ? tilesEl : null, z ? h('div', { class: 'dg-two' }, panelEl, sideEl) : panelEl, z ? firstEl : null, z && !bare ? histEl : null);
  await ifaceReady;
  const qh = r.q.get('host');
  const wantIface = r.q.get('iface') || '';
  const saved = z && qh && r.q.get('saved') === '1' ? diagHistGet().find((e) => e.host === qh && !!e.tls12 === (r.q.get('tls12') === '1') && (e.iface || '') === wantIface) : null;
  if (wantIface && ifaceSel.value !== wantIface) {
    verdictBox.replaceChildren(notice('bad', 'Диагноз не запущен', ifaceLoadFailed
      ? 'Не удалось получить список интерфейсов с роутера. Диагноз через ' + wantIface + ' не запущен: проверка по обычному маршруту дала бы другой результат.'
      : 'Интерфейс ' + wantIface + ' не указан в настройке nfqws2 или не работает. Выберите «как обычно» или другой интерфейс.'));
  } else if (saved) zSaved(saved);
  else if (qh) run((r.q.get('http') === '1' ? 'http://' : '') + qh);
  else if (z) zHist('');
}

// ============ Карточка сайта: проверка, подбор и трассировка одного сайта (компоновка «Вокруг сайта») ============

async function viewSite(main, r) {
  const host = r.arg;
  if (!host) { go(PAGES.mon[0]); return; }
  const sub = ['diag', 'pick', 'trace', 'hist'].includes(r.sub) ? r.sub : 'check';
  const http = r.q?.get('http') === '1';
  const href = (s) => askHttpHref('#/site/' + encodeURIComponent(host) + (s === 'check' ? '' : '/' + s), http && ['check', 'diag'].includes(s));
  main.append(
    h('div', { class: 'vh' }, h('a', { class: 'btn ghost small', href: PAGES.mon[0] }, icon('back'), h('btn-l', {}, 'Сайты')), h('h1', { class: 'site-name', text: host })),
    h('nav', { class: 'subtabs', 'aria-label': 'Сайт' },
      [['check', 'Проверка'], ['diag', 'Диагноз'], ['pick', 'Подбор стратегии'], ['trace', 'Трассировка'], ['hist', 'История подборов']].map(([s, t]) => h('a', { href: href(s), class: s === sub ? 'on' : null, text: t }))));
  if (sub === 'hist') return viewPickHist(main, { q: new URLSearchParams({ host }) }, true);
  // «as old devices» from the diagnosis; the protocol from «Соединения устройства» (an HTTP flow → a pick for HTTP)
  const q = new URLSearchParams({ host, ...(r.q?.get('tls12') === '1' ? { tls12: '1' } : {}), ...(http ? { http: '1' } : {}), ...(['http', 'quic'].includes(r.q?.get('proto')) ? { proto: r.q.get('proto') } : {}) });
  if (sub === 'diag') return viewDiag(main, { q }, true);
  if (sub !== 'check') return viewTests(main, { arg: sub, q }, true);
  if (overviewCol()) main.append(h('p', { class: 'muted', text: 'Результат проверки — в колонке слева.' }));
  else main.append(S.check.el);
  if (S.check.shown() !== host || (http && !S.check.shownHttp())) S.check.run((http ? 'http://' : '') + host);
}
