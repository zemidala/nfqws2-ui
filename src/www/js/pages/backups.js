'use strict';
// Interface: page: snapshots and change history.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ---------- Резервные копии ----------


// Toast after a restore: how many files came back from the snapshot and how many extra ones were deleted
function restoredText(r, same) {
  const n = r.changed.length, m = (r.removed || []).length;
  if (!n && !m) return same;
  return [n ? `Восстановлено файлов: ${n}` : '', m ? `удалено: ${m} (${r.removed.map(base).join(', ')})` : ''].filter(Boolean).join(', ') + '. Перезапустите nfqws2.';
}

// Confirms and deletes snapshots from the router. Consequences are listed only for the snapshots they apply to.
function deleteSnapshots(list, R) {
  if (!list.length) return;
  const warn = list.flatMap((e) => {
    const when = fmtDate(e.ts);
    if (e.rollback && !(e.remote && R.on)) return [`${when} — снимок перед обновлением nfqws2. «Вернуть» nfqws2 вернёт только программу, конфиг и списки останутся как есть.`];
    if (e.pinned) return [`${when} — закреплён` + (e.remote ? '. Копия на NAS останется.' : '.')];
    if (!e.remote && R.on) return [`${when} — ещё не отправлен на NAS: после удаления его не будет нигде.`];
    return [];
  });
  const onNas = list.filter((e) => e.remote).length;
  const tail = !onNas ? (list.length === 1 ? 'Копии на NAS у него нет — удалённое не вернуть.' : 'Копий на NAS у них нет — удалённое не вернуть.')
    : onNas === list.length ? (list.length === 1 ? 'На NAS копия останется — восстановить из неё можно и потом.' : 'На NAS копии останутся — восстановить из них можно и потом.')
    : `На NAS останутся копии ${onNas} из ${list.length} — из них можно восстановить и потом. Остальные удаляются насовсем.`;
  const go = btn('Удалить', async () => {
    const r = await guarded(() => api('snapshot_delete', { ids: list.map((e) => e.id) }));
    if (!r) return;
    bg.close();
    toast(`Удалено с роутера: ${r.deleted}, освободилось ${fmtBytes(r.freed)}` + (r.on_nas ? `. На NAS остались копии: ${r.on_nas}` : ''));
    route(true);
  }, 'danger', 'trash');
  const bg = modal(list.length === 1 ? `Удалить снимок от ${fmtDate(list[0].ts)}?` : `Удалить снимки: ${list.length}?`, h('div', { class: 'modal-b stack' },
    warn.length ? h('ul', { class: 'snapwarn' }, warn.map((t) => h('li', { text: t }))) : null,
    h('p', { class: 'sm muted', text: tail })), go);
}


async function compareSnapshot(e) {
  const files = e.differs;
  const body = h('div', { class: 'modal-b' });
  const bg = modal(`Снимок от ${fmtDate(e.ts)}: отличия`, body, []);
  const pick = h('select', { class: 'select', 'aria-label': 'Файл', onchange: () => show(pick.value) }, files.map((f) => h('option', { value: f, text: base(f) })));
  const box = h('div', { class: 'stack' });
  body.replaceChildren(h('div', { class: 'stack' }, h('div', { class: 'row' }, h('span', { class: 'sm muted', text: 'Файл:' }), pick), box));
  async function show(f) {
    if (/^(opt\/)?etc\/nfqws-ui\//.test(f)) {
      box.replaceChildren(h('p', { class: 'sm muted', text: 'Изменились настройки интерфейса. Они могут содержать пароли и ключи.' }));
      return;
    }
    box.replaceChildren(skel(1, 4));
    const r = await api('snapshot_file', { id: e.id, file: f }).catch((x) => ({ error: x.message }));
    if (r.error) { box.replaceChildren(notice('warn', r.error, r.error === 'Файла нет в снимке' ? 'Он появился позже, чем сделан снимок.' : '')); return; }
    box.replaceChildren(h('p', { class: 'sm muted', text: r.current === null ? 'Сейчас этого файла нет.' : 'Красным — как было в снимке, зелёным — как сейчас.' }), renderDiff(diffLines(r.content, r.current ?? '')));
  }
  show(files[0]);
  return bg;
}

// ---------- История изменений ----------

