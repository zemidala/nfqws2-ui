'use strict';
// Interface: page: the 16 KB cut-off probe.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ============ Обрыв на 16 КБ: проба по сетям ============
// Где провайдер замораживает соединение после ~16–20 КБ и какое имя в фейке это снимает — для сети целиком.

async function viewFreeze(main) {
  const sites = h('input', { class: 'input mono grow', placeholder: 'king.hr, 203.0.113.5:8443 — через запятую, до трёх (необязательно)', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Свои сайты и адреса' });
  const only = h('input', { type: 'checkbox' });
  const out = h('div', { class: 'stack' }, skel(1, 4));
  const startBtn = btn('Запустить пробу', start, 'primary', 'play');
  const z = getLook().variant === 'z';
  if (z) main.append(
    h('div', { class: 'vh' }, h('h1', { text: 'Обрыв на 16 КБ' })),
    h('section', { class: 'zy-box' }, h('div', { class: 'zf-form' },
      h('p', { text: 'Многие провайдеры пропускают начало соединения с зарубежными хостингами (Hetzner, OVH, Linode и др.) и замораживают его после 16–20 КБ: сайт начинает открываться и зависает. Обычные стратегии тут не помогают. Помогает фейк с именем сайта, который провайдер не трогает, — и подходящее имя обычно одно для всей сети хостинга, а не для отдельного сайта.' }),
      h('p', { class: 'muted', text: 'Проба по очереди открывает опорные адреса в крупных сетях без обхода, а где есть обрыв — подбирает имя для фейка. Найденное ставится одним профилем на все адреса сети (список по ASN обновляется сам раз в сутки).' }),
      h('div', { class: 'zf-row' }, h('div', { class: 'row zf-in' }, sites, newTag('frz:ip')), h('label', { class: 'chk' }, only, 'Только свои — без опорных адресов', newTag('frz:only'))),
      h('div', { class: 'zf-hint', text: 'Адрес — IPv4, можно с портом (по умолчанию 443): например, свой VPS. Проба покажет, соединяется ли он вообще и замирает ли на объёме.' }),
      h('div', { class: 'zf-foot' }, startBtn, h('span', { text: 'Занимает 2–10 минут. Работает отдельный nfqws2 на проверочных соединениях роутера — ваш трафик не затрагивается.' })))),
    out);
  else main.append(
    h('div', { class: 'vh' }, h('h1', { text: 'Обрыв на 16 КБ' })),
    panel(null, null,
      h('p', { text: 'Многие провайдеры пропускают начало соединения с зарубежными хостингами (Hetzner, OVH, Linode и др.) и замораживают его после 16–20 КБ: сайт начинает открываться и зависает. Обычные стратегии тут не помогают. Помогает фейк с именем сайта, который провайдер не трогает, — и подходящее имя обычно одно для всей сети хостинга, а не для отдельного сайта.' }),
      h('p', { class: 'sm muted', text: 'Проба по очереди открывает опорные адреса в крупных сетях без обхода, а где есть обрыв — подбирает имя для фейка. Найденное ставится одним профилем на все адреса сети (список по ASN обновляется сам раз в сутки).' }),
      h('div', { class: 'frow' }, h('span', { class: 'lbl', text: 'Свои сайты и адреса' }),
        h('div', { class: 'stack items' }, h('div', { class: 'row' }, sites, newTag('frz:ip')),
          h('span', { class: 'sm muted', text: 'Адрес — IPv4, можно с портом (по умолчанию 443): например, свой VPS. Проба покажет, соединяется ли он вообще и замирает ли на объёме.' }),
          h('label', { class: 'chk' }, only, 'Только свои — без опорных адресов', newTag('frz:only')))),
      h('div', { class: 'row' }, startBtn, h('span', { class: 'sm muted grow note-wide', text: 'Занимает 2–10 минут. Работает отдельный nfqws2 на проверочных соединениях роутера — ваш трафик не затрагивается.' }))),
    out);

  async function start() {
    const hosts = sites.value.split(/[\s,;]+/).map((x) => x.trim().replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '')).filter(Boolean);
    if (!await guarded(() => api('freeze_start', { hosts, only: only.checked }))) return;
    poll();
  }
  function poll() {
    pollTest(async () => {
      if (!out.isConnected) return false;
      const s = await api('freeze_get').catch(() => null);
      if (!s) return true;
      draw(s);
      return ['running', 'starting'].includes(s.state);
    }, 2000);
  }

  function verdict(n) {
    if (n.baseline?.ok) return [levelIcon('ok'), h('span', { text: 'обрыва нет' })];
    if (n.no_tcp) return [levelIcon('error'), h('span', {}, 'нет соединения с адресом', h('div', { class: 'sm muted', text: 'Закрыт по IP или не отвечает на этом порту — стратегия nfqws2 тут не поможет, нужен туннель.' }))];
    if (!n.freeze) return [levelIcon('info'), h('span', { class: 'muted', text: 'не проверить: ' + (n.baseline?.reason || 'нет ответа') })];
    const what = n.stall ? 'замирает ещё до ответа' : 'обрыв есть';
    // the probe goes WITHOUT bypass; «Диагноз» checks through nfqws2 — both can be true at once, say it
    const stallNote = n.stall ? h('div', { class: 'sm muted', text: 'Без обхода соединение с этим адресом открывается, но сервер не отвечает вовсе — провайдер глушит ещё раньше 16 КБ. Проба идёт мимо nfqws2, а «Диагноз» проверяет через ваш конфиг: если там сайт открывается, ваш профиль с этим уже справляется.' }) : null;
    if (n.found) return [levelIcon(inConfWorks(n) ? 'ok' : 'warning'), h('span', {}, what + ' · снимает имя ', h('b', { class: 'mono', text: n.found.name }), h('div', { class: 'sm muted', text: n.found.via ? `найдено на ${n.found.via} — та же сеть` : n.found.strategy + (n.found.ms ? `, ${n.found.ms} мс` : '') }), inConfNote(n), stallNote)];
    return [levelIcon('error'), h('span', {}, n.tried?.length ? `${what} · не снялся (проверено ${plural(n.tried.length, 'вариант', 'варианта', 'вариантов')})` : what, stallNote)];
  }

  // Найденная стратегия уже в конфиге: сервер сверяет при каждом чтении итога (конфиг мог поменяться после пробы)
  const profLabel = (k) => { const p = prof(k); return `#${k}` + (p ? ` «${profName(p)}»` : ''); };
  const inConfWorks = (n) => !!n.in_conf?.route && n.in_conf.profiles.includes(n.in_conf.route);
  function inConfNote(n) {
    const c = n.in_conf;
    if (!c?.profiles?.length) return null;
    if (inConfWorks(n)) return h('div', { class: 'sm' }, `Уже работает: адреса сети идут через профиль ${profLabel(c.route)} с этой стратегией`, newTag('frz:inconf'));
    if (c.join) return h('div', { class: 'sm' }, `Эта стратегия уже есть в профиле ${profLabel(c.join)} — сеть можно добавить в него, без нового профиля: в конфиг допишется одна строка`);
    const list = c.profiles.map(profLabel).join(', ');
    return h('div', { class: 'sm' }, `Эта стратегия уже есть в ${c.profiles.length > 1 ? 'профилях' : 'профиле'} ${list}, но адреса сети `
      + (c.route ? `перехватывает профиль ${profLabel(c.route)}` : 'туда не попадают') + (c.why ? ` (${c.why})` : ''), newTag('frz:inconf'));
  }

  function draw(s) {
    const running = ['running', 'starting'].includes(s.state);
    startBtn.disabled = running;
    if (z) { zDraw(s, running); return; }
    // brought up to date in place (morph): rows fill in while the probe runs, nothing blinks
    if (s.state === 'idle') { morphKids(out, [keyed(panel(null, null, h('p', { class: 'muted', text: 'Проба ещё не запускалась.' })), 'idle')]); return; }
    if (s.state === 'error') { morphKids(out, [keyed(notice('bad', 'Проба не удалась', s.error || ''), 'error')]); return; }
    const nets = s.nets || [];
    // итог — по сетям (AS), а не по адресам: у одной сети бывает несколько опорных адресов
    const byAs = (list) => [...new Map(list.map((n) => [n.asn || n.host, n])).values()];
    const frozen = byAs(nets.filter((n) => n.freeze));
    const found = frozen.filter((n) => byAs(nets).length && nets.some((x) => (x.asn || x.host) === (n.asn || n.host) && x.found));
    const total = byAs(nets).length;
    const working = found.filter((n) => nets.some((x) => (x.asn || x.host) === (n.asn || n.host) && inConfWorks(x))).length;
    const foundText = !found.length ? 'Ни одно имя обрыв не сняло.'
      : `Для ${found.length} из них имя нашлось` + (working === found.length ? ', и эта стратегия уже работает в вашем конфиге — применять ничего не нужно.'
        : ' — его можно применить для всей сети.' + (working ? ` В ${plural(working, 'сети', 'сетях', 'сетях')} эта стратегия уже работает в вашем конфиге.` : ''));
    morphKids(out, [
      keyed(running ? h('section', { class: 'panel' }, h('div', { class: 'row' }, h('span', { class: 'spin' }), h('b', { text: s.phase === 'names' ? 'Подбираю имена для сетей с обрывом' : 'Проверяю сети без обхода' }), h('span', { class: 'grow' }),
        h('span', { class: 'sm muted num', text: s.total ? `${s.done} из ${s.total}` : 'запуск…' }), btn('Остановить', () => api('test_stop'), 'small danger', 'stop')),
        s.current ? h('p', { class: 'sm muted', text: 'Сейчас: ' + s.current }) : null) : null, 'run'),
      keyed(!running && nets.length ? (frozen.length
        ? notice(found.length === frozen.length ? 'ok' : 'warn', `Обрыв есть в ${plural(frozen.length, 'сети', 'сетях', 'сетях')} из ${total}`,
          foundText
          + (found.length < frozen.length ? ' Где не снялось: опорные адреса самой компании-хостинга провайдер иногда режет строже, чем сайты её клиентов, — впишите в «Свои сайты» сайт, который живёт в этой сети и не открывается у вас, или запустите на нём подбор с уточнением.' : ''))
        : notice('ok', 'Обрыва на 16 КБ не видно', 'Ни одна из проверенных сетей не замораживает соединение — значит, у вашего провайдера сейчас этого ограничения нет (или оно касается других сетей).')) : null, 'verdict'),
      keyed(!running && s.state === 'time' ? notice('warn', 'Проба остановлена по времени', 'На подбор имён отведено 10 минут; ниже — что успели проверить.') : null, 'time'),
      keyed(nets.length ? panel('Сети', h('span', { class: 'sm muted', text: s.finished ? fmtDate(s.finished) : '' }), h('div', { class: 'frz' },
        nets.map((n) => h('div', { class: 'frz-row', 'data-key': n.host + ':' + (n.pad?.port ?? 443) },
          h('div', {}, h('div', { text: n.label }), h('div', { class: 'sm muted mono', text: n.host })),
          h('div', { class: 'mono sm', text: n.asn ? 'AS' + n.asn : '—' }),
          h('div', { class: 'row', style: 'gap:6px;flex-wrap:nowrap;align-items:flex-start' }, ...verdict(n)),
          // кнопки — один раз на сеть: у адреса, где имя нашлось
          // own address on another port: «apply for the network» makes a TLS-on-443 profile — it would not cover it
          h('div', { class: 'row frz-act' }, netActs(n)))))) : null, 'nets')]);
  }

  function netActs(n) {
    return n.found && n.asn && !n.found.via && (n.pad?.port ?? 443) !== 443 ? h('span', { class: 'sm muted', text: `Найдено для порта ${n.pad.port}: профилем на сеть ставится только 443 — добавьте порт в профиль вручную` }) : n.found && n.asn && !n.found.via ? [
      inConfWorks(n) || !n.in_conf?.join ? null : [btn(`В профиль #${n.in_conf.join}`, () => joinNet(n), 'small primary', 'ok', { title: `Список адресов AS${n.asn} — строкой --ipset в профиль ${profLabel(n.in_conf.join)} с той же стратегией, без нового профиля` }), newTag('frz:join')],
      inConfWorks(n) ? null : btn(n.in_conf?.join ? 'Отдельным профилем' : 'Применить для сети', () => applyNet(n), n.in_conf?.join ? 'small' : 'small primary', n.in_conf?.join ? null : 'ok', { title: `Список адресов AS${n.asn} и профиль с найденным именем — для всех сайтов этой сети` }),
      shareBtn({ steps: n.found.steps, ok: 3, tries: 3, name: n.found.strategy }, { host: '', proto: 'https', asn: n.asn })] : null;
  }

  const ZWHERE = 'Опорные адреса самой компании-хостинга провайдер иногда режет строже, чем сайты её клиентов, — впишите в «Свои сайты» сайт, который живёт в этой сети и не открывается у вас, или запустите на нём подбор с уточнением.';
  const zMs = (v) => v >= 1000 ? String(Math.round(v / 100) / 10).replace('.', ',') + ' с' : v + ' мс';
  const zKey = (n) => n.asn || n.host;
  const zTried = (n) => [...new Set((n.tried || []).map((t) => t.name))];
  function zKind(n) {
    if (n.baseline?.ok) return 'ok';
    if (n.no_tcp) return 'notcp';
    if (!n.freeze) return 'to';
    if (n.found) return inConfWorks(n) ? 'works' : 'apply';
    return 'bad';
  }
  const zNet = (n) => h('div', { class: 'zf-net' }, h('b', { text: n.label }), h('span', { text: n.host }));
  const zAs = (n) => h('span', { class: 'zf-as', text: n.asn ? 'AS' + n.asn : '—' });
  function zBase(n) {
    const [lv, t, sub] = n.no_tcp ? ['bad', 'нет соединения с адресом', 'закрыт по IP или не отвечает на этом порту — нужен туннель']
      : n.stall ? ['bad', 'замирает ещё до ответа', 'соединение открылось, сервер молчит']
        : ['bad', 'обрыв после 16–20 КБ', `замерло через ${zMs(n.baseline?.ms || 0)}`];
    return h('div', { class: 'zf-c ' + lv }, h('em', { class: 'zf-lw' }, h('i', { class: 'zlamp ' + lv })), h('span', {}, t, h('small', { text: sub })));
  }
  function zName(n) {
    const f = n.found;
    return h('div', { class: 'zf-c warn' }, h('span', {}, h('code', { text: f.name }),
      h('small', { text: f.via ? `найдено на ${f.via} — та же сеть` : f.strategy + (f.ms ? `, ${zMs(f.ms)}` : '') })));
  }

  function zTiles(s, nets, running) {
    const by = (k) => [...new Map(nets.filter((n) => zKind(n) === k).map((n) => [zKey(n), n])).values()];
    const total = new Set(nets.map(zKey)).size;
    const list = (a) => a.length > 2 ? `${a.slice(0, 2).join(', ')} и ещё ${a.length - 2}` : a.join(', ');
    const ok = by('ok'), to = by('to');
    if (running) {
      const frz = [...by('bad'), ...by('apply'), ...by('works')];
      return [['ok', 'Обрыва нет', plural(ok.length, 'сеть', 'сети', 'сетей'), `из проверенных ${total}`],
        [frz.length ? 'bad' : 'skip', 'Обрыв есть', frz.length ? plural(frz.length, 'сеть', 'сети', 'сетей') : 'нет', list(frz.map((n) => n.label))],
        s.phase === 'names' ? ['run', 'Имя для фейка', 'подбираю', s.current || ''] : ['skip', 'Имя для фейка', 'ждёт', 'после проверки всех сетей'],
        ['skip', 'Уже в конфиге', 'ждёт', '']];
    }
    const works = by('works'), apply = by('apply'), bad = by('bad'), noTcp = by('notcp');
    const routes = [...new Set(works.map((n) => n.in_conf.route))];
    const tried = Math.max(0, ...bad.map((n) => zTried(n).length));
    const waits = bad.some((n) => !n.tried?.length);
    const aside = [to.length ? `${to.length} не проверить` : '', noTcp.length ? `${noTcp.length} без соединения` : ''].filter(Boolean);
    return [['ok', 'Обрыва нет', plural(ok.length, 'сеть', 'сети', 'сетей'), aside.length ? 'и ' + aside.join(', ') : `из ${total} проверенных`],
      works.length ? ['ok', 'Уже работает', plural(works.length, 'сеть', 'сети', 'сетей'), (routes.length > 1 ? 'профили ' : 'профиль ') + routes.map(profLabel).join(', ')] : ['skip', 'Уже работает', 'нет', ''],
      apply.length ? ['warn', 'Нужно применить', plural(apply.length, 'сеть', 'сети', 'сетей'), apply.length === 1 ? `${apply[0].label}, имя ${apply[0].found.name}` : list(apply.map((n) => n.label))] : ['skip', 'Нужно применить', 'нет', ''],
      bad.length ? ['bad', 'Не снялось', plural(bad.length, 'сеть', 'сети', 'сетей'), list(bad.map((n) => n.label)) + (tried ? `: ${plural(tried, 'имя', 'имени', 'имён')}` : '') + (waits ? ', до остальных не дошло' : '')] : ['skip', 'Не снялось', 'нет', '']];
  }

  function zGroups(s, nets, running) {
    const of = (...k) => nets.filter((n) => k.includes(zKind(n)));
    const key = (n) => n.host + ':' + (n.pad?.port ?? 443);
    const head = (title, sub) => h('div', { class: 'zy-h' }, h('h2', { text: title }), sub ? h('span', { text: sub }) : null);
    const out = [];
    const apply = of('apply');
    if (apply.length) out.push(keyed(h('section', { class: 'zy-box' }, head(`Нужно применить, ${apply.length}`, 'имя нашлось, в вашем конфиге этой стратегии для сети нет'),
      apply.map((n) => h('div', { class: 'zf-r', 'data-key': key(n) }, zNet(n), zAs(n), zName(n), h('div', { class: 'zf-act' }, netActs(n)),
        inConfNote(n) ? h('div', { class: 'zf-note' }, inConfNote(n)) : null))), 'apply'));
    const bad = of('bad');
    const waits = bad.filter((n) => !n.tried?.length).length;
    if (bad.length) out.push(keyed(h('section', { class: 'zy-box' },
      head(`${running || waits ? 'Обрыв есть, имени нет' : 'Обрыв не снялся'}, ${bad.length}`,
        running ? 'имена подберутся после проверки всех сетей' : waits ? `до ${plural(waits, 'сети', 'сетей', 'сетей')} подбор не дошёл` : 'ни одно имя не помогло'),
      bad.map((n) => h('div', { class: 'zf-r zf-rn', 'data-key': key(n) }, zNet(n), zAs(n), zBase(n),
        h('div', { class: 'zf-names' }, zTried(n).map((t) => h('code', { text: t }))))),
      running ? null : h('div', { class: 'zf-bfoot' }, h('p', { text: ZWHERE }),
        bad.some((n) => n.stall) ? h('p', { text: 'Без обхода соединение с этим адресом открывается, но сервер не отвечает вовсе — провайдер глушит ещё раньше 16 КБ. Проба идёт мимо nfqws2, а «Диагноз» проверяет через ваш конфиг: если там сайт открывается, ваш профиль с этим уже справляется.' }) : null)), 'bad'));
    const noTcp = of('notcp');
    if (noTcp.length) out.push(keyed(h('section', { class: 'zy-box' }, head(`Нет соединения, ${noTcp.length}`, 'стратегия nfqws2 тут не поможет, нужен туннель'),
      noTcp.map((n) => h('div', { class: 'zf-r zf-rn', 'data-key': key(n) }, zNet(n), zAs(n), zBase(n), h('div', { class: 'zf-names' })))), 'notcp'));
    const works = of('works');
    if (works.length) {
      const names = [...new Set(works.map((n) => n.found.name))];
      const routes = [...new Set(works.map((n) => n.in_conf.route))];
      out.push(keyed(h('section', { class: 'zy-box' }, head(`Уже работает, ${works.length}`, `обрыв снимает ${names.join(', ')}, стратегия есть в ${routes.length > 1 ? 'профилях' : 'профиле'} ${routes.map(profLabel).join(', ')}`),
        h('div', { class: 'zf-cells' }, works.map((n) => h('div', { class: 'zf-cl ok', 'data-key': key(n) }, h('b', { text: n.label }), h('span', { class: 'm', text: n.asn ? 'AS' + n.asn : n.host }),
          h('span', {}, h('i', { class: 'zlamp ok' }), n.found.name + (n.found.ms ? ', ' + zMs(n.found.ms) : '')))))), 'works'));
    }
    const ok = of('ok', 'to');
    if (ok.length) out.push(keyed(h('section', { class: 'zy-box' }, head(`Обрыва не видно, ${ok.length}`, running ? 'идёт проверка' : ''),
      h('div', { class: 'zf-cells' }, ok.map((n) => h('div', { class: 'zf-cl', 'data-key': key(n) }, h('b', { text: n.label }), h('span', { class: 'm', text: n.asn ? 'AS' + n.asn : n.host }),
        n.baseline?.ok ? h('span', {}, h('i', { class: 'zlamp ok' }), 'открылась, ' + zMs(n.baseline.ms || 0))
          : h('span', {}, h('i', { class: 'zlamp skip' }), 'не проверить, ' + (n.baseline?.reason || 'нет ответа')))))), 'ok'));
    return out;
  }

  function zDraw(s, running) {
    if (s.state === 'idle') {
      morphKids(out, [keyed(zCheckVerdict('skip', 'Итог', 'Проба ещё не запускалась', 'Запустите её кнопкой выше: она проверит крупные сети хостинга и покажет, где провайдер обрывает соединение.', null), 'idle')]);
      return;
    }
    if (s.state === 'error') { morphKids(out, [keyed(zCheckVerdict('bad', 'Итог', 'Проба не удалась', s.error || '', null), 'error')]); return; }
    const nets = s.nets || [];
    let vd;
    if (running) {
      vd = zCheckVerdict('now', (s.phase === 'names' ? 'Подбор имён, ' : 'Проверка сетей, ') + (s.total ? `${s.done} из ${s.total}` : 'запуск…'),
        s.phase === 'names' ? 'Подбираю имена для сетей с обрывом' : 'Проверяю сети без обхода',
        s.current ? `Сейчас: ${s.current}.` + (s.phase === 'names' ? '' : ' Потом подберу имена для сетей с обрывом.') : '',
        [btn('Остановить', () => api('test_stop'), 'danger', 'stop')],
        s.total ? h('div', { class: 'dg-prog' }, h('i', { style: `width:${Math.round(s.done / s.total * 100)}%` })) : null);
    } else {
      const byAs = (list) => [...new Map(list.map((n) => [zKey(n), n])).values()];
      const frozen = byAs(nets.filter((n) => n.freeze));
      const total = byAs(nets).length;
      const found = frozen.filter((n) => nets.some((x) => zKey(x) === zKey(n) && x.found));
      const working = found.filter((n) => nets.some((x) => zKey(x) === zKey(n) && inConfWorks(x))).length;
      const eye = s.state === 'time' ? 'Итог, остановлена по времени' : s.state === 'stopped' ? 'Итог, проба остановлена' : 'Итог' + (s.finished ? ', ' + fmtDate(s.finished) : '');
      const note = s.state === 'time' ? h('p', { class: 'dg-note', text: 'На подбор имён отведено 10 минут; ниже — что успели проверить.' }) : null;
      if (!frozen.length) vd = zCheckVerdict('ok', eye, 'Обрыва на 16 КБ не видно', 'Ни одна из проверенных сетей не замораживает соединение — значит, у вашего провайдера сейчас этого ограничения нет (или оно касается других сетей).', null, note);
      else {
        const desc = !found.length ? 'Ни одно имя обрыв не сняло.'
          : `Для ${found.length} из них имя нашлось` + (working === found.length ? ', и эта стратегия уже работает в вашем конфиге — применять ничего не нужно.'
            : ' — его можно применить для всей сети.' + (working ? ` В ${plural(working, 'сети', 'сетях', 'сетях')} эта стратегия уже работает в вашем конфиге.` : ''));
        const tone = !found.length ? 'bad' : found.length === frozen.length && working === found.length ? 'ok' : 'warn';
        vd = zCheckVerdict(tone, eye, `Обрыв есть в ${plural(frozen.length, 'сети', 'сетях', 'сетях')} из ${total}`, desc, null, note);
      }
    }
    morphKids(out, [keyed(vd, 'vd'), nets.length ? keyed(zCheckTiles(zTiles(s, nets, running)), 'tiles') : null, ...(nets.length ? zGroups(s, nets, running) : [])].filter(Boolean));
  }

  // Профиль на всю сеть: список адресов по ASN (обновляется сам) + найденная стратегия, первым, с перезапуском и проверкой
  async function applyNet(n) {
    if (!await ask(`Применить для всей сети AS${n.asn} (${n.label})?\n\nБудет создан список адресов этой сети (по данным RIPEstat, обновляется раз в сутки) и профиль первым в «своих профилях»: TLS на 443 к адресам сети — стратегия ${n.found.strategy} с именем ${n.found.name}.\n\nnfqws2 перезапустится с проверкой: если сайты мониторинга перестанут открываться или вы не подтвердите за 3 минуты, всё вернётся как было.`, 'Применить')) return;
    toast('Получаю адреса сети…');
    const r = await guarded(() => api('asn_create', { asn: n.asn, auto: true }));
    if (!r) return;
    await loadConf();
    const cur = S.conf.vars.NFQWS_ARGS_CUSTOM.trim() ? splitParts(tokensOf(S.conf.vars.NFQWS_ARGS_CUSTOM)) : [];
    const part = ['--filter-tcp=443', '--filter-l7=tls', `--ipset=${r.path}`, '--payload=tls_client_hello', ...n.found.steps];
    if (!await saveVars({ NFQWS_ARGS_CUSTOM: joinParts([part, ...cur]) }, `профиль для сети AS${n.asn}: обрыв на 16 КБ`)) return;
    await safeRestart();
    go('#/settings/p1');
  }

  // Та же стратегия уже есть в профиле, который отбирает по IP-спискам, — сеть добавляется в него одной строкой --ipset
  async function joinNet(n) {
    const k = n.in_conf.join;
    if (!await ask(`Добавить сеть AS${n.asn} (${n.label}) в профиль ${profLabel(k)}?\n\nБудет создан список адресов этой сети (по данным RIPEstat, обновляется раз в сутки), а в профиль добавится строка --ipset с этим списком. Стратегия профиля та же, что нашла проба, — нового профиля не будет.\n\nnfqws2 перезапустится с проверкой: если сайты мониторинга перестанут открываться или вы не подтвердите за 3 минуты, всё вернётся как было.`, 'Добавить')) return;
    toast('Получаю адреса сети…');
    const r = await guarded(() => api('freeze_join', { asn: n.asn, profile: k }));
    if (!r) return;
    await loadConf();
    await safeRestart();
    go('#/settings/p' + k);
  }

  poll();
}
