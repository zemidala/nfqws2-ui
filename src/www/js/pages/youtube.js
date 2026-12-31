'use strict';

const YT_PROFILE = 'YouTube-узлы';
const YT_LIST = 'youtube-nodes.list';
const YT_EMPTY = 'd41d8cd98f00b204e9800998ecf8427e';
const YT_FIXED = ['www.youtube.com', 'redirector.googlevideo.com', 'i.ytimg.com'];

async function viewYoutube(main) {
  const z = getLook().variant === 'z';
  const box = h('div', { class: 'stack' });
  const lead = 'Для случая, когда YouTube не открывается, ролики не начинаются или долго грузятся в самом начале. Роутер проверит адреса YouTube сам: отвечают ли они без обхода и через ваш конфиг. Если нет, подберёт настройку nfqws2 и включит её профилем только на эти адреса.';
  main.append(
    h('div', { class: 'vh' }, h('h1', { text: 'YouTube' })),
    h('p', { class: 'muted dns-lead', text: z ? lead : lead + ' От равномерного замедления, когда видео идёт, но медленно, эта страница не поможет.' }),
    z ? box : h('section', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: 'Проверка YouTube' })), box));

  const sec = (ms) => String(Math.round(ms / (ms < 1000 ? 10 : 100)) / (ms < 1000 ? 100 : 10)).replace('.', ',');
  const mb = (kb) => String(Math.round(kb / 1024 * 100) / 100).replace('.', ',');
  const ownProf = () => (S.state?.profiles || []).find((p) => p.name === YT_PROFILE && !p.skip);
  const fail = (list, key) => list.filter((t) => !t[key]?.ok);
  const reasonOf = (list, key) => { const r = [...new Set(list.map((t) => t[key]?.reason).filter(Boolean))]; return r.length === 1 ? ': ' + r[0] : ''; };

  const listOnly = (s) => !!s.best?.current && !!ownProf();

  function kind(s) {
    if (['running', 'starting'].includes(s.state)) return 'run';
    if (['idle', 'stopped', 'error'].includes(s.state)) return s.state;
    if (s.verdict === 'tunnel') return 'tunnel';
    if (s.verdict === 'offline') return 'offline';
    if (s.foreign && !['open', 'unresolved'].includes(s.verdict)) return 'foreign';
    if (s.manual && ['blocked', 'harm', 'found'].includes(s.verdict)) return 'manual';
    if (s.verdict === 'unstable') return s.unstable ? 'unstable' : 'none';
    if (s.verdict === 'found' && s.best) return s.best.slow ? 'slow' : s.harm ? 'harm' : 'found';
    if (['blocked', 'harm', 'found'].includes(s.verdict)) return s.harm || s.verdict === 'harm' ? 'harmb' : 'blocked';
    return s.verdict || 'idle';
  }

  function rows(s, k) {
    const t = s.targets || [], n = t.length;
    const row = (lv, title, text) => h('li', {}, lv === 'run' ? h('span', { class: 'spin' }) : levelIcon(lv), h('b', { text: title }), h('span', { class: 'r sm', text }));
    const fb = fail(t, 'base'), fc = fail(t, 'conf').filter((x) => x.tcp !== false);
    const unreach = t.filter((x) => x.tcp === false).length;
    const unreachTail = unreach ? `; ещё ${plural(unreach, 'адрес недоступен', 'адреса недоступны', 'адресов недоступно')} даже по TCP — их стратегия не откроет` : '';
    const prof = ownProf();
    const r1 = k === 'tunnel' ? row('info', 'Без обхода', 'не проверялось: YouTube идёт через туннель')
      : !n ? row(k === 'run' ? 'run' : 'info', 'Без обхода', k === 'run' ? 'проверяю…' : 'не проверялось')
      : !fb.length ? row('ok', 'Без обхода', `отвечают все ${plural(n, 'адрес', 'адреса', 'адресов')}`)
      : row('error', 'Без обхода', `не отвечают ${plural(fb.length, 'адрес', 'адреса', 'адресов')} из ${n}${reasonOf(fb, 'base')}`);
    const r2 = k === 'tunnel' ? row('info', 'Через ваш конфиг', 'не проверялось')
      : !n || !t[0].conf ? row(k === 'run' && n ? 'run' : 'info', 'Через ваш конфиг', k === 'run' && n ? 'проверяю…' : 'не проверялось')
      : !fc.length && !unreach ? row('ok', 'Через ваш конфиг', `отвечают все ${n}` + (prof ? `, профиль #${prof.index} «${YT_PROFILE}»` : ''))
      : !fc.length && unreach < n ? row('ok', 'Через ваш конфиг', `отвечают все доступные: ${n - unreach} из ${n}` + (prof ? `, профиль #${prof.index} «${YT_PROFILE}»` : '') + unreachTail)
      : fc.length + unreach < n ? row('warning', 'Через ваш конфиг', `отвечают ${n - fc.length - unreach} из ${n}` + unreachTail)
      : row('error', 'Через ваш конфиг', `не отвечают ${fc.length + unreach} из ${n}` + unreachTail);
    const tried = (s.results || []).length;
    const b = s.best;
    const missed = (s.missed || []).length;
    const r3 = k === 'run' && ['pick', 'confirm'].includes(s.phase) ? row('run', 'Настройка для YouTube', `пробую ${s.current || '…'} — ${s.done} из ${s.total}`)
      : k === 'found' && listOnly(s) ? row('ok', 'Настройка для YouTube', `${b.name} открывает и новые адреса — менять её не нужно`)
      : k === 'found' && missed ? row('warning', 'Настройка для YouTube', `${b.name} — отвечают ${(s.blocked || []).length - missed} из ${(s.blocked || []).length}, повторная проверка тоже`)
      : k === 'found' ? row('ok', 'Настройка для YouTube', `${b.name} — отвечают все ${plural((s.blocked || []).length, 'адрес', 'адреса', 'адресов')}, повторная проверка тоже`)
      : k === 'unreach' ? row('error', 'Настройка для YouTube', 'не поможет: адреса закрыты по IP')
      : k === 'slow' ? row('warning', 'Настройка для YouTube', `${b.name} — адреса отвечают, быстрых настроек не нашлось`)
      : k === 'harm' ? row('ok', 'Настройка для YouTube', `${b.name} — отвечают все ${plural((s.blocked || []).length, 'адрес', 'адреса', 'адресов')}`)
      : k === 'open' || k === 'tunnel' ? row('ok', 'Настройка для YouTube', 'не нужна')
      : k === 'works' ? row('ok', 'Настройка для YouTube', 'не нужна — конфиг уже справляется')
      : k === 'freeze' ? row('info', 'Настройка для YouTube', 'здесь не подбирается')
      : k === 'foreign' ? row('info', 'Настройка для YouTube', 'не подбирается: на роутере уже есть схема с yt_cdn_observe')
      : k === 'manual' ? row('info', 'Настройка для YouTube', `не подбирается: профиль «${YT_PROFILE}» настроен вручную`)
      : k === 'offline' ? row('info', 'Настройка для YouTube', 'не подбиралась: пропала связь')
      : k === 'unstable' ? row('error', 'Настройка для YouTube', `${s.unstable.name} открыла ${s.unstable.opened} из ${s.unstable.total}, при повторной проверке — нет`)
      : k === 'none' ? row('error', 'Настройка для YouTube', `ни одна из ${tried} не помогла`)
      : k === 'stopped' ? row('info', 'Настройка для YouTube', tried ? `проверка остановлена после ${plural(tried, 'настройки', 'настроек', 'настроек')}` : 'не подбиралась')
      : k === 'error' ? row('error', 'Настройка для YouTube', 'проверка прервалась')
      : k === 'blocked' || k === 'harmb' ? row('info', 'Настройка для YouTube', 'не подбиралась')
      : row('info', 'Настройка для YouTube', 'подбирается, если адреса не отвечают');
    const sp = (b && (b.confirm_speed || b.speed)) || s.speed?.conf;
    const via = b ? 'с этой настройкой' : 'через ваш конфиг';
    const r4 = sp?.freeze ? row('error', 'Страница YouTube', 'замирает после 16 КБ')
      : sp?.ok && sp.ms ? row(b?.slow ? 'warning' : 'ok', 'Страница YouTube', `${via} ${mb(sp.kb)} МБ за ${sec(sp.ms)} с${b?.slow ? ' — медленно' : ''}`)
      : sp && !sp.ok && sp.slow && b?.slow ? row('warning', 'Страница YouTube', `${via}: ${sp.reason} — медленно`)
      : sp && !sp.ok && sp.nohs && !b ? row('warning', 'Страница YouTube', `${via}: адрес то отвечает, то нет`)
      : sp && !sp.ok ? row('error', 'Страница YouTube', `${via}: ${sp.reason}`)
      : sp?.ok && sp.reason ? row('info', 'Страница YouTube', `${via}: ${sp.reason}`)
      : row('info', 'Страница YouTube', k === 'run' ? 'проверится с найденной настройкой' : 'не проверялась');
    return h('ul', { class: 'vc-checks' }, r1, r2, r3, r4);
  }

  function headText(s, k) {
    const prof = ownProf();
    const un = (s.unreach || []).length;
    const unNote = un ? ` Ещё ${plural(un, 'адрес недоступен', 'адреса недоступны', 'адресов недоступно')} даже по TCP: их закрывают по IP или они не отдают видео вашей сети. Видео пойдёт с остальных.` : '';
    const manualWhere = s.manual === 'список не задан' ? 'в NFQWS_ARGS_CUSTOM без списка адресов (--ipset)'
      : s.manual?.startsWith('список') ? `в NFQWS_ARGS_CUSTOM, но читает ${s.manual.replace('список ', '')}, а не ${YT_LIST}` : `в ${s.manual}`;
    const someConf = (s.targets || []).some((x) => x.conf?.ok);
    const ms = (s.missed || []).length;
    const msNote = ms ? ` ${plural(ms, 'адрес не открыла', 'адреса не открыла', 'адресов не открыла')} ни одна настройка: провайдер режет приветствие к ${ms === 1 ? 'нему' : 'ним'}, видео с ${ms === 1 ? 'него' : 'них'} может замирать. В список профиля ${ms === 1 ? 'он не попадёт' : 'они не попадут'}.` : '';
    const t = {
      idle: ['YouTube ещё не проверялся', 'Проверка займёт около 30 секунд. Если адреса не отвечают, роутер сам подберёт настройку — это ещё одна-две минуты.'],
      found: listOnly(s) ? ['Новые адреса YouTube не входят в список профиля', `Настройка профиля «${YT_PROFILE}» их открывает, менять её не нужно: адреса только добавятся в список.${unNote}`]
        : [someConf ? 'Часть адресов YouTube не открывается' : 'YouTube сейчас не открывается', `Провайдер не пропускает приветствие TLS к ${someConf ? 'части адресов' : 'адресам'} YouTube, и ваш конфиг с этим не справляется. Нашлась настройка, с которой ${ms ? 'отвечает большинство из них' : 'они отвечают'} и страница грузится быстро.${msNote}${unNote}`],
      unreach: ['Адреса YouTube недоступны', 'До адресов YouTube не устанавливается даже соединение TCP — их закрывают по IP. nfqws2 меняет пакеты, а не маршрут, и тут не поможет: нужен туннель (podkop, VPN).'],
      slow: ['YouTube откроется, но медленно', 'Быстрые настройки не помогли. Сработала только wssize: она уменьшает окно TCP на всё соединение, и страница грузится в 15–20 раз дольше. Видео пойдёт, но может буферизоваться.' + msNote + unNote],
      works: ['YouTube открывается', `Провайдер не пропускает адреса YouTube напрямую, но ваш конфиг справляется${prof ? ` (профиль #${prof.index} «${YT_PROFILE}», в списке ${plural((s.listed || []).length, 'адрес', 'адреса', 'адресов')})` : ''}.${unNote}`],
      open: ['YouTube не блокируют', (un ? 'Доступные адреса YouTube отвечают и без обхода' : 'Адреса YouTube отвечают и без обхода') + ', nfqws2 для них не нужен. Если ролики всё равно тормозят, это замедление или сеть устройства — настройкой nfqws2 его обычно не снять.' + unNote],
      tunnel: ['YouTube идёт через туннель', 'DNS отдаёт для YouTube адреса podkop (198.18.x.x): трафик уходит в туннель, nfqws2 в нём не участвует. Если видео тормозит, дело в туннеле или его сервере.'],
      freeze: ['YouTube обрывается на 16 КБ', 'Адреса отвечают, но страница YouTube замирает после первых 16 КБ. Это обрыв на объёме: его снимает подбор имени на странице «Обрыв» для сети Google.'],
      harm: ['YouTube ломает ваш конфиг', `Провайдер адреса YouTube не трогает — их ломает ваш конфиг. Профиль «${YT_PROFILE}» заберёт эти адреса себе и пропустит их без обхода.${unNote}`],
      none: [someConf ? 'Часть адресов YouTube не открывается, и подобрать не вышло' : 'YouTube не открывается, и подобрать не вышло',
        `Ни одна из ${(s.results || []).length} настроек не открыла ${plural((s.blocked || []).length, 'адрес', 'адреса', 'адресов')}${s.harm ? ': без обхода они отвечают, а через ваш конфиг нет — мешает его стратегия. Уберите эти адреса из профиля, который их ловит. ' : ': соединение с ними устанавливается, а приветствие TLS режется. '}${someConf ? 'Остальные адреса отвечают через ваш конфиг, видео может идти с них, поэтому оно то идёт, то замирает. ' : ''}${s.harm ? '' : 'Настройкой nfqws2 это не снять. Стабильно работает только туннель: YouTube и googlevideo через VPN (podkop на OpenWrt, WireGuard на Keenetic), остальное напрямую.'}${unNote}`],
      unstable: s.unstable ? [someConf ? 'Часть адресов YouTube не открывается, и надёжной настройки нет' : 'YouTube не открывается, и надёжной настройки нет',
        `${s.unstable.name} при подборе открыла ${plural(s.unstable.opened, 'адрес', 'адреса', 'адресов')} из ${s.unstable.total}, а при повторной проверке ${s.unstable.why}. Настройка, которая срабатывает через раз, видео не спасёт: оно будет то идти, то замирать. Стабильно работает только туннель: YouTube и googlevideo через VPN (podkop на OpenWrt, WireGuard на Keenetic), остальное напрямую.${unNote}`] : null,
      blocked: ['YouTube сейчас не открывается', 'Адреса YouTube не отвечают, и ваш конфиг с этим не справляется. Подбор найдёт настройку, это одна-две минуты.'],
      harmb: ['YouTube ломает ваш конфиг', 'Провайдер адреса YouTube не трогает, а через ваш конфиг они не отвечают. Подбор найдёт настройку, которая не мешает, это одна-две минуты.'],
      offline: ['Во время проверки пропала связь с интернетом', 'Через ваш конфиг YouTube не ответил, и контрольные адреса Яндекса, Google и Cloudflare тоже не ответили даже по TCP. Это не блокировка YouTube: проверьте подключение роутера к интернету и повторите проверку.'],
      manual: [`Профиль «${YT_PROFILE}» настроен вручную`, `Он задан ${manualWhere}. Страница такой профиль не меняет, чтобы не испортить вашу настройку. Ниже — что показала проверка; найденные адреса и настройку перенесите в профиль сами.`],
      foreign: ['На роутере уже стоит другая схема для YouTube', 'В конфиге есть yt_cdn_observe и профиль на youtube-cdn-ip.list. Свой профиль эта страница поверх не ставит: два профиля на одни адреса мешают друг другу. Проверка показывает, как YouTube работает сейчас, вместе с этой схемой.'],
      unresolved: ['Адреса YouTube не находятся', 'Ни одно имя YouTube не нашлось в DNS. Проверьте DNS роутера и повторите.'],
      stopped: ['Проверка остановлена', ''],
      error: ['Проверка прервалась', s.error || 'Повторите; если не выходит — пришлите «Отчёт для помощи».'],
    }[k];
    return t || null;
  }

  function head(s, k) {
    const t = headText(s, k);
    if (!t || k === 'run') return null;
    return h('p', { class: 'sm' }, h('b', { text: t[0] + '.' }), t[1] ? ' ' + t[1] : '');
  }

  function addrList(s) {
    const t = s.targets?.length ? s.targets
      : [...YT_FIXED.map((h0) => ({ host: h0, ip: '', from: 'fixed' })), ...(s.recorded?.nodes || [])];
    const from = (x) => ({ fixed: 'постоянный', record: 'из записи' + (x.stalled ? ', замер' : ''), list: 'из списка' }[x.from] || '') + (x.tcp === false ? ', недоступен по TCP' : '');
    const cell = (label, r) => {
      const [lv, text] = s.verdict === 'tunnel' ? ['info', 'через туннель'] : !r ? ['info', '—'] : r.ok ? ['ok', `отвечает, ${sec(r.ms)} с`] : ['error', 'нет ответа'];
      return h('span', { class: 'st sm', 'data-l': label + ': ' }, levelIcon(lv), h('span', { text }));
    };
    const rec = (s.recorded?.nodes || []).length;
    return h('details', { class: 'own-st' }, h('summary', {}, `Адреса — ${t.length}${rec ? `, из них ${rec} из записи соединений` : ''}`),
      h('ul', { class: 'yt-addr' }, h('li', { class: 'h' }, ...['Адрес', 'IP', 'Без обхода', 'Через конфиг'].map((x) => h('span', { text: x }))),
        t.map((x) => h('li', { 'data-key': x.ip || x.host }, h('span', { class: 'host' }, h('code', { text: x.host }), h('span', { class: 'sm muted', text: from(x) })),
          h('code', { class: 'ip sm muted', text: x.ip || '—' }), cell('Без обхода', x.base), cell('Через конфиг', x.conf)))));
  }

  function triedList(s) {
    const res = s.results || [];
    if (!res.length) return null;
    const item = (x) => {
      const part = x.opened && x.all === false;
      const lv = !x.ok ? 'error' : x.slow || part ? 'warning' : 'ok';
      const answer = part ? `отвечают ${x.opened.length} из ${(s.blocked || []).length}` : 'все адреса отвечают';
      const text = !x.ok ? x.reason || 'не помогла' : x.speed?.ms && !x.speed.ok ? `${answer}, но ${x.speed.reason}` : x.speed?.ms ? `${answer}, ${x.slow ? 'но ' : ''}страница ${mb(x.speed.kb)} МБ за ${sec(x.speed.ms)} с` : answer + (x.speed?.reason ? `, ${x.speed.reason}` : '');
      return h('li', { 'data-key': x.steps.join(' ') }, levelIcon(lv),
        h('span', { class: 'r' }, h('b', { text: x.name }), h('code', { class: 'sm muted', style: 'overflow-wrap:anywhere', text: x.steps.filter((t) => t.startsWith('--lua-desync=')).map((t) => t.replace('--lua-desync=', '')).join('  ') })),
        h('span', { class: 'r sm', text }));
    };
    return h('details', { class: 'own-st' }, h('summary', {}, `Что пробовали — ${plural(res.length, 'настройка', 'настройки', 'настроек')}`), h('ul', { class: 'vc-checks' }, res.map(item)));
  }

  function actList(s, k) {
    const canEnable = ['found', 'slow', 'harm'].includes(k) && s.profile;
    const again = btn('Проверить', () => start(true), '', 'refresh');
    return k === 'idle' ? [btn('Проверить', () => start(true), 'primary', 'play')]
      : canEnable ? [k === 'slow' ? btn('Всё равно включить', () => enable(s), '', 'power') : btn(listOnly(s) ? 'Добавить адреса' : 'Включить', () => enable(s), 'primary', listOnly(s) ? 'plus' : 'power'), again]
      : k === 'freeze' ? [btn('К DPI-детектору', () => { location.hash = PAGES.frz[0]; }, 'primary'), again]
      : k === 'blocked' || k === 'harmb' ? [btn('Подобрать', () => start(true), 'primary', 'tests'), btn('Проверить', () => start(false), '', 'refresh')]
      : k === 'works' && ownProf() && !s.manual ? [again, btn('Убрать профиль', () => remove(), 'danger', 'trash')]
      : [again];
  }

  function profNoteText(s, k) {
    if (!(['found', 'slow', 'harm'].includes(k) && s.profile)) return null;
    return listOnly(s) ? `Настройка профиля «${YT_PROFILE}» не меняется, в списке ${YT_LIST} станет ${plural(s.profile.ips.length, 'адрес', 'адреса', 'адресов')}. nfqws2 перезапустится с проверкой, и адреса проверятся ещё раз.`
      : `Добавится профиль «${YT_PROFILE}» первым: TCP 443, только адреса из списка ${YT_LIST} (сейчас ${s.profile.ips.length}). Перед изменением делается снимок, nfqws2 перезапустится с проверкой, и адреса проверятся ещё раз. QUIC профиль не касается: если браузер ходит к YouTube по QUIC и ваш конфиг его не обрабатывает, ролики пойдут мимо профиля.`;
  }

  const YT_TONE = { idle: 'skip', unreach: 'bad', slow: 'warn', works: 'ok', open: 'ok', tunnel: 'info', freeze: 'bad', harm: 'warn', none: 'bad', unstable: 'bad', blocked: 'bad', harmb: 'bad',
    offline: 'warn', manual: 'info', foreign: 'info', unresolved: 'warn', stopped: 'skip', error: 'bad' };
  const size = (kb) => kb < 1024 ? `${kb} КБ` : `${mb(kb)} МБ`;

  function zTileData(s, k) {
    const t = s.targets || [], n = t.length, run = k === 'run';
    const prof = ownProf();
    const fb = fail(t, 'base'), fc = fail(t, 'conf').filter((x) => x.tcp !== false);
    const unreach = t.filter((x) => x.tcp === false).length;
    const why = (list, key) => reasonOf(list, key).replace(/^: /, '');
    const adr = (m) => `${m} из ${plural(n, 'адреса', 'адресов', 'адресов')}`;
    const base = k === 'tunnel' ? ['skip', 'Без обхода', 'не проверялось', 'YouTube идёт через туннель']
      : !n ? [run ? 'run' : 'skip', 'Без обхода', run ? 'проверяю…' : 'не проверялось', '']
        : [fb.length ? 'bad' : 'ok', 'Без обхода', adr(n - fb.length), fb.length ? why(fb, 'base') : 'отвечают без обхода'];
    const conf = k === 'tunnel' ? ['skip', 'Через ваш конфиг', 'не проверялось', '']
      : !n || !t[0].conf ? [run && n ? 'run' : 'skip', 'Через ваш конфиг', run && n ? 'проверяю…' : 'не проверялось', '']
        : [!fc.length && unreach < n ? 'ok' : fc.length + unreach < n ? 'warn' : 'bad', 'Через ваш конфиг', adr(n - fc.length - unreach),
          unreach ? `${plural(unreach, 'адрес недоступен', 'адреса недоступны', 'адресов недоступно')} даже по TCP` : fc.length ? why(fc, 'conf') : prof ? `профиль #${prof.index} «${YT_PROFILE}»` : ''];
    const b = s.best, res = s.results || [], tried = res.length;
    const good = res.filter((x) => x.ok).length;
    const L = 'Настройка для YouTube';
    const pick = run && ['pick', 'confirm'].includes(s.phase) ? ['run', L, `пробую ${s.done} из ${s.total}`, s.current || '']
      : k === 'found' && listOnly(s) ? ['ok', L, b.name, 'открывает и новые адреса', true]
      : k === 'found' || k === 'harm' ? ['ok', L, b.name, `подошли ${good} из ${tried}, повторная проверка тоже`, true]
      : k === 'slow' ? ['warn', L, b.name, 'быстрых настроек не нашлось', true]
      : k === 'unreach' ? ['bad', L, 'не поможет', 'адреса закрыты по IP']
      : k === 'open' || k === 'tunnel' ? ['ok', L, 'не нужна', '']
      : k === 'works' ? ['ok', L, 'не нужна', 'конфиг уже справляется']
      : k === 'freeze' ? ['skip', L, 'здесь не подбирается', 'обрыв на 16 КБ']
      : k === 'foreign' ? ['skip', L, 'не подбирается', 'есть схема с yt_cdn_observe']
      : k === 'manual' ? ['skip', L, 'не подбирается', 'профиль настроен вручную']
      : k === 'offline' ? ['skip', L, 'не подбиралась', 'пропала связь']
      : k === 'unstable' ? ['bad', L, 'ненадёжна', `${s.unstable.name}: ${s.unstable.opened} из ${s.unstable.total}, повторно — нет`]
      : k === 'none' ? ['bad', L, 'не нашлась', `ни одна из ${tried} не помогла`]
      : k === 'stopped' ? ['skip', L, 'не подбиралась', tried ? `остановлено после ${plural(tried, 'настройки', 'настроек', 'настроек')}` : '']
      : k === 'error' ? ['bad', L, 'не подбиралась', 'проверка прервалась']
      : k === 'blocked' || k === 'harmb' ? ['skip', L, 'не подбиралась', 'подбор — одна-две минуты']
      : ['skip', L, 'не подбиралась', 'подбирается, если адреса не отвечают'];
    const sp = (b && (b.confirm_speed || b.speed)) || s.speed?.conf || (run ? res.find((x) => x.ok && x.speed?.ok)?.speed : null);
    const via = b ? 'с этой настройкой' : run && sp ? 'с первой подошедшей' : 'через ваш конфиг';
    const P = 'Страница YouTube';
    const page = sp?.freeze ? ['bad', P, 'замирает после 16 КБ', via]
      : sp?.ok && sp.ms ? [b?.slow ? 'warn' : 'ok', P, `${size(sp.kb)} за ${sec(sp.ms)} с`, via + (b?.slow ? ', медленно' : '')]
      : sp && !sp.ok && sp.slow && b?.slow ? ['warn', P, 'медленно', `${via}: ${sp.reason}`]
      : sp && !sp.ok && sp.nohs && !b ? ['warn', P, 'то отвечает, то нет', via]
      : sp && !sp.ok ? ['bad', P, 'не грузится', `${via}: ${sp.reason}`]
      : sp?.ok && sp.reason ? ['skip', P, 'не замерялась', sp.reason]
      : ['skip', P, 'не проверялась', run ? 'проверится с найденной настройкой' : ''];
    return [base, conf, pick, page];
  }

  function zAddr(s, k, running) {
    const t = s.targets?.length ? s.targets : [...YT_FIXED.map((h0) => ({ host: h0, ip: '', from: 'fixed' })), ...(s.recorded?.nodes || [])];
    const rec = (s.recorded?.nodes || []).length;
    const cell = (label, r, x) => {
      const [lv, text] = s.verdict === 'tunnel' ? ['skip', 'через туннель'] : x.tcp === false ? ['bad', 'недоступен по TCP'] : !r ? ['skip', running ? 'ждёт' : '—'] : r.ok ? ['ok', `отвечает, ${sec(r.ms)} с`] : ['bad', 'нет ответа'];
      return h('span', { class: 'zy-c ' + lv, 'data-l': label + ': ' }, h('i', { class: 'zlamp ' + lv }), text);
    };
    const checked = new Set((s.targets || []).map((x) => x.ip));
    const fresh = (s.recorded?.nodes || []).filter((x) => !checked.has(x.ip));
    const foot = running || k === 'tunnel' ? null
      : s.targets?.length && fresh.length ? h('div', { class: 'zy-foot' }, h('p', { text: `В записи ${plural(fresh.length, 'узел', 'узла', 'узлов')} видео, ещё не проверены. Проверка возьмёт их вместе с постоянными адресами YouTube.` }),
        btn('Проверить узлы', () => start(true), 'small', 'refresh'))
      : !rec ? h('div', { class: 'zy-foot' }, h('p', { text: 'Чтобы проверить серверы, с которых идёт видео, запишите соединения устройства, пока смотрите ролик, и вернитесь сюда.' }),
        btn('К соединениям', () => { location.hash = PAGES.conns[0]; }, 'small', null)) : null;
    return h('section', { class: 'zy-box' }, h('div', { class: 'zy-h' }, h('h2', { text: `Адреса YouTube, ${t.length}` }), h('span', { text: rec ? `из них ${rec} из записи соединений` : 'постоянные, узлов видео из записи нет' })),
      h('div', { class: 'zy-a h', 'aria-hidden': 'true' }, h('span', { text: 'Адрес' }), h('span', { text: 'Без обхода' }), h('span', { text: 'Через конфиг' })),
      t.map((x) => h('div', { class: 'zy-a', 'data-key': x.ip || x.host }, h('span', { class: 'zy-host' }, h('b', { text: x.host }),
        h('span', { text: [x.ip, { record: 'из записи', list: 'из списка' }[x.from]].filter(Boolean).join(', ') || ' ' })), cell('Без обхода', x.base, x), cell('Через конфиг', x.conf, x))), foot);
  }

  function zTried(s, running) {
    const res = s.results || [];
    if (!res.length) return null;
    const max = Math.max(...res.map((x) => x.speed?.ms || 0), 1);
    return h('section', { class: 'zy-box zy-tried' }, h('div', { class: 'zy-h' }, h('h2', { text: `Что пробовали, ${res.length}` + (running && s.total ? ` из ${s.total}` : '') }), h('span', { text: 'полоса — время загрузки страницы YouTube' })),
      res.map((x) => {
        const lv = !x.ok ? 'bad' : x.slow ? 'warn' : 'ok';
        const ms = x.speed?.ok && x.speed.ms;
        return h('div', { class: 'zy-t' + (s.best && x.name === s.best.name ? ' best' : ''), 'data-key': x.steps.join(' ') }, h('i', { class: 'zlamp ' + lv }),
          h('span', { class: 'zy-n' }, h('b', { text: x.name }), h('code', { text: x.steps.filter((t) => t.startsWith('--lua-desync=')).map((t) => t.replace('--lua-desync=', '')).join('  ') })),
          !x.ok ? h('span', { class: 'zy-v bad', text: x.reason || 'не помогла' })
            : ms ? h('span', { class: 'zy-v' }, `${sec(ms)} с, ${size(x.speed.kb)}`, h('span', { class: 'zy-bar' + (x.slow ? ' slow' : '') }, h('i', { style: `width:${Math.max(4, Math.round(ms / max * 100))}%` })))
              : h('span', { class: 'zy-v', text: 'все адреса отвечают' + (x.speed?.reason ? `, ${x.speed.reason}` : '') }));
      }));
  }

  function zDraw(s, k) {
    const running = k === 'run';
    const picking = running && s.pick && ['pick', 'confirm'].includes(s.phase);
    const vd = running
      ? zCheckVerdict('now', (picking ? 'Подбор, ' : '') + (s.total ? `${s.done} из ${s.total}` : 'запуск…'), picking ? 'Подбираю настройку для YouTube' : 'Проверяю YouTube',
        `Сейчас: ${s.current || 'запуск'}. ${picking ? 'Всего около двух минут.' : 'Около 30 секунд.'}`, [btn('Остановить', () => api('test_stop'), 'danger', 'stop')],
        s.total ? h('div', { class: 'dg-prog' }, h('i', { style: `width:${Math.round(s.done / s.total * 100)}%` })) : null)
      : (() => {
        const t = headText(s, k) || ['Проверка YouTube', ''];
        const tone = k === 'found' ? (listOnly(s) ? 'ok' : 'warn') : YT_TONE[k] || 'skip';
        const note = profNoteText(s, k);
        return zCheckVerdict(tone, 'Итог', t[0], t[1], actList(s, k), note ? h('p', { class: 'dg-note', text: note }) : null);
      })();
    morphKids(box, [keyed(vd, 'vd'), keyed(zCheckTiles(zTileData(s, k)), 'tiles'),
      keyed(h('div', { class: 'zy-two' }, zAddr(s, k, running), zTried(s, running)), 'two')]);
  }

  function draw(s) {
    const k = kind(s);
    const running = k === 'run';
    const runBlock = running ? [h('div', { class: 'row' }, h('span', { class: 'spin' }), h('b', { text: 'Проверяю YouTube' }), h('span', { class: 'grow' }),
      h('span', { class: 'sm muted num', text: s.total ? `${s.done} из ${s.total}` : 'запуск…' }), btn('Остановить', () => api('test_stop'), 'small danger', 'stop')),
      s.total ? h('div', { class: 'progress', style: 'height:6px;border-radius:99px;background:var(--soft);overflow:hidden' }, h('i', { style: `display:block;height:100%;width:${Math.round(s.done / s.total * 100)}%;background:var(--accent)` })) : null,
      h('p', { class: 'sm muted', text: `Сейчас: ${s.current || 'запуск'}. ${s.pick && ['pick', 'confirm'].includes(s.phase) ? 'Всего около двух минут.' : 'Около 30 секунд.'}` })] : [];
    if (z) { zDraw(s, k); return; }
    const acts = running ? null : h('div', { class: 'vc-act' }, actList(s, k));
    const pn = profNoteText(s, k);
    const profNote = pn ? h('p', { class: 'sm muted', text: pn }) : null;
    const hint = !running && k !== 'tunnel' && !(s.recorded?.nodes || []).length
      ? [notice('info', 'Узлов видео из записи нет', 'Проверены только постоянные адреса YouTube. Чтобы проверить серверы, с которых идёт видео: «Соединения устройства» → устройство, с которого смотрите YouTube → «Записать» и смотрите ролик, пока идёт запись. Потом вернитесь сюда и нажмите «Проверить»: узлы из записи проверятся вместе с остальными.'),
        h('div', { class: 'vc-act' }, btn('К соединениям', () => { location.hash = PAGES.conns[0]; }, '', null))] : [];
    const checked = new Set((s.targets || []).map((t) => t.ip));
    const fresh = (s.recorded?.nodes || []).filter((n) => !checked.has(n.ip));
    const freshNote = !running && s.targets?.length && fresh.length
      ? [notice('info', `В записи ${plural(fresh.length, 'узел', 'узла', 'узлов')} видео, ещё не проверены`, 'Проверка возьмёт их вместе с постоянными адресами YouTube.'),
        h('div', { class: 'vc-act' }, btn('Проверить узлы', () => start(true), '', 'refresh'))] : [];
    morphKids(box, [...runBlock.map((el, i) => keyed(el, 'run' + i)), keyed(rows(s, k), 'rows'), keyed(running ? null : head(s, k), 'head'),
      ...freshNote.map((el, i) => keyed(el, 'fresh' + i)), keyed(acts, 'acts'), keyed(profNote, 'prof'), ...hint.map((el, i) => keyed(el, 'hint' + i)), keyed(addrList(s), 'addr'), keyed(running ? null : triedList(s), 'tried')].filter(Boolean));
  }

  async function start(pick) {
    if (!await guarded(() => api('yt_start', { pick }))) return;
    poll();
  }

  async function enable(s) {
    await loadConf();
    const cur = S.conf.vars.NFQWS_ARGS_CUSTOM.trim() ? splitParts(tokensOf(S.conf.vars.NFQWS_ARGS_CUSTOM)) : [];
    const rest = cur.filter((p) => !p.includes('--name=' + YT_PROFILE));
    const replaced = rest.length !== cur.length;
    const only = listOnly(s) && replaced;
    if (!await ask(only ? `Обновить список адресов профиля «${YT_PROFILE}»?\n\nНастройка профиля не меняется. В списке ${YT_LIST} станет ${plural(s.profile.ips.length, 'адрес', 'адреса', 'адресов')}: новые из проверки и прежние, которые отвечают.\n\nПосле сохранения nfqws2 перезапустится с проверкой: если сайты перестанут открываться или вы не подтвердите за 3 минуты, всё вернётся как было.` : `${replaced ? 'Заменить' : 'Добавить'} профиль для YouTube?\n\n«${YT_PROFILE}» (${s.best.name}): TCP 443, только ${plural(s.profile.ips.length, 'адрес', 'адреса', 'адресов')} из списка ${YT_LIST}. Он встанет первым в списке профилей.\n\nПосле сохранения nfqws2 перезапустится с проверкой: если сайты перестанут открываться или вы не подтвердите за 3 минуты, всё вернётся как было. Потом адреса проверятся ещё раз.`, only ? 'Обновить список' : replaced ? 'Заменить' : 'Включить')) return;
    const custom = joinParts([s.profile.tokens, ...rest]);
    const next = s.profile.ips.map((ip) => ip + '/32').join('\n') + '\n';
    const was = await guarded(() => api('list_get', { name: YT_LIST }).catch((e) => { if (e.status === 404) return { content: null, rev: YT_EMPTY }; throw e; }));
    if (!was) return;
    let refused = false;
    const put = (cmd, data) => guarded(() => api(cmd, { name: YT_LIST, ...data }).catch((e) => { refused = !!e.data?.error; throw e; }));
    if (was.content === null && !await put('list_create')) {
      if (!refused) await listBack(null, null);
      return;
    }
    if (!await put('list_save', { content: next, note: 'адреса YouTube', rev: was.rev })) { await listBack(was.content, refused ? null : next); return; }
    if (!only && !await saveVars({ NFQWS_ARGS_CUSTOM: custom }, `YouTube: ${s.best.name}`)) {
      let conf;
      try { conf = await loadConf(); } catch { toast(`Роутер не ответил: неизвестно, сохранились ли профиль и ${YT_LIST}. Обновите страницу и проверьте «Профили»`, { err: true }); return; }
      if (tokensOf(conf.vars.NFQWS_ARGS_CUSTOM).join(' ') !== tokensOf(custom).join(' ')) await listBack(was.content, next);
      return;
    }
    if (!await safeRestart()) return;
    if (await guarded(() => api('yt_start', { pick: false })) && box.isConnected) poll();
  }

  async function listBack(was, next) {
    try {
      const now = await api('list_get', { name: YT_LIST }).catch((e) => { if (e.status === 404) return null; throw e; });
      if (!now || now.content !== next && !(was === null && now.content === '')) return;
      if (was === null) await api('list_delete', { name: YT_LIST });
      else await api('list_save', { name: YT_LIST, content: was, note: 'возврат: включить YouTube не вышло', rev: now.rev });
    } catch {
      toast(`Включить не вышло, а в ${YT_LIST} могли остаться новые адреса. ` + (was === null ? 'До этого списка не было' : 'Прежний список есть в «Истории изменений»'), { err: true });
    }
  }

  async function remove() {
    await loadConf();
    const cur = splitParts(tokensOf(S.conf.vars.NFQWS_ARGS_CUSTOM));
    const rest = cur.filter((p) => !p.includes('--name=' + YT_PROFILE));
    if (rest.length === cur.length) return;
    if (!await ask(`Убрать профиль «${YT_PROFILE}»?\n\nАдреса YouTube снова пойдут по вашим обычным профилям. nfqws2 перезапустится с проверкой.`, 'Убрать', 'danger')) return;
    if (!await saveVars({ NFQWS_ARGS_CUSTOM: joinParts(rest) }, 'YouTube: профиль убран')) return;
    if (!await safeRestart()) return;
    if (await guarded(() => api('yt_start', { pick: false })) && box.isConnected) poll();
  }

  function poll() {
    pollTest(async () => {
      if (!box.isConnected) return false;
      const s = await api('yt_get').catch(() => null);
      if (!s) return true;
      draw(s);
      return ['running', 'starting'].includes(s.state);
    }, 1500);
  }

  const s0 = await api('yt_get').catch(() => ({ state: 'idle' }));
  draw(s0);
  if (['running', 'starting'].includes(s0.state)) poll();
}
