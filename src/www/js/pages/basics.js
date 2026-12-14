'use strict';
// Interface: page: main settings and start parameters.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// ---------- Основное ----------




// Что делают lua-скрипты из пакета zapret2
const LUA_INFO = {
  'zapret-lib.lua': 'базовая библиотека, нужна всегда',
  'zapret-antidpi.lua': 'приёмы обхода: fake, multisplit, hostfakesplit…',
  'zapret-auto.lua': 'автоматика: circular, перебор стратегий',
  'zapret-obfs.lua': 'обфускация протоколов',
  'zapret-pcap.lua': 'запись пакетов в pcap — для отладки',
  'zapret-tests.lua': 'самопроверка lua-движка — для отладки',
};


// ---------- Параметры запуска ----------

