'use strict';
// Interface: icons, names, the shared state S, the element builder h.
// A plain script, loaded by index.html in a fixed order (see the list there); its names are shared by all.

// Интерфейс nfqws2. Три компоновки на выбор (Оформление): боковое меню, вкладки по задачам с колонкой обзора,
// «вокруг сайта». Страницы и их адреса общие. Без сборки и внешних зависимостей, данные — через api.php.

// Drawings: Lucide 1.94.0 (the name after //); github is the mark from Octicons, black or white only. Licences: LICENSE-icons.txt
const ICONS = {
  dash: '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',   // layout-dashboard
  rows: '<path d="M3 5h.01"/><path d="M3 12h.01"/><path d="M3 19h.01"/><path d="M8 5h13"/><path d="M8 12h13"/><path d="M8 19h13"/>',   // list
  gear: '<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>',   // settings
  tests: '<path d="M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2"/><path d="M6.453 15h11.094"/><path d="M8.5 2h7"/>',   // flask-conical
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',   // refresh-cw
  logout: '<path d="m16 17 5-5-5-5"/><path d="M21 12H9"/><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>',   // log-out
  ok: '<circle cx="12" cy="12" r="10"/><path d="m16 9-5.5 5.5L8 12"/>',   // circle-check
  bad: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',   // circle-x
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',   // triangle-alert
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',   // info
  tip: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',   // lightbulb
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',   // plus
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',   // x
  check: '<path d="M20 6 9 17l-5-5"/>',   // check
  trash: '<path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',   // trash-2
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',   // history
  back: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',   // arrow-left
  chev: '<path d="m9 18 6-6-6-6"/>',   // chevron-right
  up: '<path d="m18 15-6-6-6 6"/>',   // chevron-up
  down: '<path d="m6 9 6 6 6-6"/>',   // chevron-down
  play: '<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>',   // play
  stop: '<rect width="18" height="18" x="3" y="3" rx="2"/>',   // square
  search: '<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>',   // search
  edit: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',   // pencil
  wand: '<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72"/><path d="m14 7 3 3"/><path d="M5 6v4"/><path d="M19 14v4"/><path d="M10 2v2"/><path d="M7 8H3"/><path d="M21 16h-4"/><path d="M11 3H9"/>',   // wand-sparkles
  menu: '<path d="M4 5h16"/><path d="M4 12h16"/><path d="M4 19h16"/>',   // menu
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',   // shield
  more: '<circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/>',   // ellipsis-vertical
  pulse: '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',   // activity
  layers: '<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/><path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"/><path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"/>',   // layers
  download: '<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>',   // download
  upload: '<path d="M12 3v12"/><path d="m17 8-5-5-5 5"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>',   // upload
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',   // copy
  clone: '<line x1="15" x2="15" y1="12" y2="18"/><line x1="12" x2="18" y1="15" y2="15"/><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',   // copy-plus
  paste: '<path d="M12 14h8"/><path d="M16 4h2a2 2 0 0 1 2 2v2.37"/><path d="m17 17 3-3-3-3"/><path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-.37"/><rect x="8" y="2" width="8" height="4" rx="1"/>',   // clipboard-paste
  expand: '<path d="M15 3h6v6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/><path d="M9 21H3v-6"/>',   // maximize-2
  shrink: '<path d="m14 10 7-7"/><path d="M20 10h-6V4"/><path d="m3 21 7-7"/><path d="M4 14h6v6"/>',   // minimize-2
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',   // lock
  asn: '<rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3"/><path d="M12 12V8"/>',   // network
  grip: '<circle cx="9" cy="12" r="1"/><circle cx="9" cy="5" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="19" r="1"/>',   // grip-vertical
  cycle: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',   // repeat
  chat: '<path d="M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z"/>',   // message-square
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" x2="15.42" y1="13.51" y2="17.49"/><line x1="15.41" x2="8.59" y1="6.51" y2="10.49"/>',   // share-2
  pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',   // pin
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11"/>',   // undo-2
  power: '<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/>',   // power
  restart: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',   // rotate-ccw
  dup: '<path d="M15 2h-4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8"/><path d="M16.706 2.706A2.4 2.4 0 0 0 15 2v5a1 1 0 0 0 1 1h5a2.4 2.4 0 0 0-.706-1.706z"/><path d="M5 7a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 1.732-1"/>',   // files
  arrow: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',   // arrow-right
  newver: '<circle cx="12" cy="12" r="10"/><path d="m16 12-4-4-4 4"/><path d="M12 16V8"/>',   // circle-arrow-up
  bolt: '<path d="M15.914 4a1.5 1.5 0 0 0-2.474-1.561l-9 9A1.5 1.5 0 0 0 5.5 14h4.002a.5.5 0 0 1 .471.666L8.086 20a1.5 1.5 0 0 0 2.475 1.56l9-9A1.5 1.5 0 0 0 18.5 10h-3.997a.5.5 0 0 1-.472-.667z"/>',   // zap
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',   // globe
  link: '<path d="m11 6 1.5-1.5a5 5 0 0 1 8.415 3.51A5 5 0 0 1 19.5 11.5L18 13"/><path d="m13 18-1.5 1.5a5 5 0 0 1-8.415-3.51A5 5 0 0 1 4.5 12.5L6 11"/><path d="m9 15 6-6"/>',   // link
  ext: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',   // external-link
  menuclose: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m16 15-3-3 3-3"/>',   // panel-left-close
  menuopen: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m14 9 3 3-3 3"/>',   // panel-left-open
  github: '<path fill="var(--gh-mark)" stroke="none" d="M10.226 17.284c-2.965-.36-5.054-2.493-5.054-5.256 0-1.123.404-2.336 1.078-3.144-.292-.741-.247-2.314.09-2.965.898-.112 2.111.36 2.83 1.01.853-.269 1.752-.404 2.853-.404 1.1 0 1.999.135 2.807.382.696-.629 1.932-1.1 2.83-.988.315.606.36 2.179.067 2.942.72.854 1.101 2 1.101 3.167 0 2.763-2.089 4.852-5.098 5.234.763.494 1.28 1.572 1.28 2.807v2.336c0 .674.561 1.056 1.235.786 4.066-1.55 7.255-5.615 7.255-10.646C23.5 6.188 18.334 1 11.978 1 5.62 1 .5 6.188.5 12.545c0 4.986 3.167 9.12 7.435 10.669.606.225 1.19-.18 1.19-.786V20.63a2.9 2.9 0 0 1-1.078.224c-1.483 0-2.359-.808-2.987-2.313-.247-.607-.517-.966-1.034-1.033-.27-.023-.359-.135-.359-.27 0-.27.45-.471.898-.471.652 0 1.213.404 1.797 1.235.45.651.921.943 1.483.943.561 0 .92-.202 1.437-.719.382-.381.674-.718.944-.943"/>',
};

const LIST_NAMES = {
  'user.list': 'Мой список сайтов', 'exclude.list': 'Исключения — не трогать', 'auto.list': 'Автосписок',
  'cloudflare.list': 'Сайты на Cloudflare', 'ipset.list': 'Мои IP-адреса', 'ipset_exclude.list': 'IP-исключения',
  'ipset_cf.list': 'IP Cloudflare', 'ipset_aws.list': 'IP Amazon AWS', 'ipset_do.list': 'IP DigitalOcean',
  'ipset_htz.list': 'IP Hetzner', 'ipset_ovh.list': 'IP OVH', 'ipset-games.list': 'IP игровых серверов',
  'ipset_gamefilter.list': 'IP игровых серверов (gamefilter)', 'youtube.list': 'YouTube', 'google.list': 'Google',
  'discord.list': 'Discord', 'telegram.list': 'Telegram', 'instagram.list': 'Instagram', 'twitch.list': 'Twitch',
  'whatsapp.list': 'WhatsApp', 'blizzard.list': 'Blizzard', 'ea.list': 'EA', 'aws_game.list': 'Игры на AWS', 'ipset_meta.list': 'IP Meta',
  'exclude_special.list': 'Особые исключения',
};

const VAR_INFO = {
  ISP_INTERFACE: ['Интерфейс провайдера', 'Через какой интерфейс идёт трафик в интернет. Несколько — через пробел.'],
  NFQWS_EXTRA_ARGS: ['Режим основного профиля', 'Для каких сайтов работают профили «HTTP/HTTPS» и «QUIC» по спискам сайтов.'],
  TCP_PORTS: ['TCP-порты в nfqws2', 'Какие TCP-порты вообще отправлять в nfqws2 (правила iptables). Через запятую, диапазон — 5000:5010.'],
  UDP_PORTS: ['UDP-порты в nfqws2', 'То же для UDP.'],
  IPV6_ENABLED: ['Обрабатывать IPv6', ''],
  LOG_LEVEL: ['Отладочный журнал', 'Подробный вывод nfqws2 — только для поиска проблем, сильно нагружает журнал.'],
  NFQWS_ARGS_CUSTOM: ['Свои профили', 'Запускаются первыми, профили разделяет --new.'],
  NFQWS_ARGS: ['HTTP/HTTPS', 'Стратегия профилей HTTP/HTTPS (по спискам сайтов и по IP).'],
  NFQWS_ARGS_QUIC: ['QUIC', 'Стратегия профилей QUIC (UDP 443).'],
  NFQWS_ARGS_UDP: ['UDP: игры, звонки', 'Стратегия для UDP.'],
  NFQWS_ARGS_IPSET: ['IP-списки', 'Общие для профилей «по IP-спискам».'],
  NFQWS_BASE_ARGS: ['Параметры запуска', 'Общие для всего процесса: lua-скрипты, блобы.'],
  MODE_LIST: ['Списки сайтов', 'Общие для профилей «по спискам сайтов».'],
  MODE_ALL: ['Исключения режима «все сайты»', ''],
};
const ARG_VARS = ['NFQWS_ARGS_CUSTOM', 'NFQWS_ARGS', 'NFQWS_ARGS_QUIC', 'NFQWS_ARGS_UDP', 'NFQWS_ARGS_IPSET', 'NFQWS_BASE_ARGS'];
const MODES = [['$MODE_LIST', 'Только сайты из списков'], ['$MODE_ALL', 'Все сайты, кроме исключений'], ['$MODE_AUTO', 'Списки + найденные автоматически']];
const LEVEL_RANK = { error: 3, warning: 2, info: 1 };
const LIST_OPTS = ['hostlist', 'hostlist-exclude', 'ipset', 'ipset-exclude', 'hostlist-domains', 'hostlist-exclude-domains', 'ipset-ip', 'ipset-exclude-ip', 'hostlist-auto'];
const LIST_ROLE = { hostlist: 'сайты', 'hostlist-exclude': 'кроме сайтов', ipset: 'IP', 'ipset-exclude': 'кроме IP', 'hostlist-domains': 'сайты', 'hostlist-exclude-domains': 'кроме сайтов', 'ipset-ip': 'IP', 'ipset-exclude-ip': 'кроме IP', 'hostlist-auto': 'автосписок' };

const S = { auth: null, state: null, catalog: null, conf: null, dirty: false, check: null };
const wideMq = window.matchMedia('(min-width: 1100px)');
const isWide = () => wideMq.matches;

// append/replaceChildren превращают null в текст "null" — пропускаем пустые значения
for (const m of ['append', 'replaceChildren']) {
  const orig = Element.prototype[m];
  Element.prototype[m] = function (...kids) {
    return orig.apply(this, kids.flat(Infinity).filter((k) => k != null && k !== false));
  };
}
