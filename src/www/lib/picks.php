<?php
// Server section: pick history, community strategies.
// Loaded by api.php (see LIB there), never opened directly.
defined('API_FILE') || exit;

// ----- история подборов: что и когда работало для каждого сайта -----

const PICKS_MAX = 100;       // запусков всего
const PICKS_PER_HOST = 10;   // и на один сайт
const PICKS_OTHER = 5;       // сколько чужих находок пробовать в подборе

function picksSaved(): array
{
  $f = UI_CONF_DIR . '/picks.json';
  if (is_file($f)) {
    $raw = (string)@file_get_contents($f);
    $d = json_decode($raw, true);
    if (!is_array($d) && strlen($raw) > 2 && !is_file("$f.bad")) {
      @copy($f, "$f.bad");   // файл испорчен (обрыв питания при записи) — не затираем молча, оставляем для разбора
    }
    return is_array($d) ? $d : [];
  }
  // записи прежней короткой истории — без подробностей
  return json_decode((string)@file_get_contents(UI_CONF_DIR . '/tests.json'), true) ?: [];
}

function picksSave(array $items): bool
{
  @mkdir(UI_CONF_DIR, 0755, true);
  $f = UI_CONF_DIR . '/picks.json';
  $json = json_encode(array_values($items), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  return $json !== false && (@file_get_contents($f) === $json || putSafe($f, $json));
}

// Use the same definition of a reusable result for storage and the next pick.
function picksWorking(array $e): array
{
  $out = [];
  if (empty($e['baseline']['ok'])) {
    foreach ($e['results'] ?? [] as $r) {
      if (!empty($r['steps']) && $r['ok'] >= ($e['repeats'] ?? 1)) {
        $out[implode(' ', $r['steps'])] ??= $r;
      }
    }
  }
  return $out;
}

// Keep the latest attempt and reserve a slot for a working result per site.
// Both history pages use the visible results to offer "Check again".
function picksLimit(array $items): array
{
  $priority = $working = $keep = $count = [];
  foreach ($items as $i => $e) {
    if (!isset($working[$e['host']]) && picksWorking($e)) {
      $working[$e['host']] = true;
      $priority[$i] = $e;
    } elseif ($i === 0) {
      $priority[$i] = $e;
    }
  }
  foreach ($priority + $items as $i => $e) {
    $host = $e['host'];
    $count[$host] = ($count[$host] ?? 0) + 1;
    if ($count[$host] <= PICKS_PER_HOST) {
      $keep[$i] = $e;
    }
    if (count($keep) === PICKS_MAX) {
      break;
    }
  }
  ksort($keep);
  return array_values($keep);
}

function picksHistory(): array
{
  $recent = checkCache('picks');
  $saved = picksSaved();
  if (!$recent) {
    return $saved;
  }
  $items = array_merge($recent, $saved);
  usort($items, fn($a, $b) => ($b['ts'] ?? 0) <=> ($a['ts'] ?? 0));
  return $items;
}

function picksLoad(): array
{
  return picksLimit(picksHistory());
}

function picksDelete(string $host): bool
{
  $keep = fn($e) => $host !== '' && $e['host'] !== $host;
  $saved = picksSaved();
  $recent = checkCache('picks');
  $left = array_filter($saved, $keep);
  if ($left !== $saved && !picksSave($left)) {
    return false;
  }
  $left = array_filter($recent, $keep);
  return $left === $recent || saveCheckCache('picks', array_values($left));
}

function picksApplied(string $host, array $applied, string $proto = ''): void
{
  $saved = picksSaved();
  $recent = checkCache('picks');
  $find = function (array $list) use ($host, $applied, $proto) {
    foreach ($list as $k => $e) {
      if ($e['host'] === $host && ($proto === '' || ($e['proto'] ?? 'https') === $proto)
        && in_array($applied['steps'], array_column($e['results'] ?? [], 'steps'), true)) {
        return $k;
      }
    }
    return false;
  };
  $i = $find($saved);
  if ($i === false && $proto === '') {
    $i = array_search($host, array_column($saved, 'host'), true);
  }
  $j = $find($recent);
  if ($i !== false) {
    $old = $saved[$i]['applied'] ?? [];
    $last = max(array_map(fn($e) => $e['host'] === $host ? ($e['applied']['ts'] ?? 0) : 0, $saved));
    if (($old['steps'] ?? null) === $applied['steps'] && ($old['target'] ?? null) === $applied['target']
      && ($old['ts'] ?? 0) === $last) {
      return;
    }
  }
  // Even a partial result can be applied manually. Promote just that run.
  if ($j !== false && ($i === false || $recent[$j]['ts'] >= ($saved[$i]['ts'] ?? 0)
    || !in_array($applied['steps'], array_column($saved[$i]['results'] ?? [], 'steps'), true))) {
    $recent[$j]['applied'] = $applied;
    $items = array_merge([$recent[$j]], $saved);
    usort($items, fn($a, $b) => ($b['ts'] ?? 0) <=> ($a['ts'] ?? 0));
    $items = picksLimit($items);
    if (in_array($recent[$j], $items, true)) {
      if (picksSave($items)) {
        unset($recent[$j]);
        saveCheckCache('picks', array_values($recent));
      }
      return;
    }
  }
  if ($i !== false) {
    $saved[$i]['applied'] = $applied;
    picksSave($saved);
  }
}

function picksAdd(array $status, int $repeats): void
{
  $full = array_values(array_filter($status['results'], fn($r) => $r['ok'] === $repeats));
  usort($full, fn($a, $b) => ($a['ms'] ?? PHP_INT_MAX) <=> ($b['ms'] ?? PHP_INT_MAX));
  $rec = ['ts' => time(), 'host' => $status['host'], 'proto' => $status['proto'], 'baseline' => $status['baseline'] ?? null,
    // после параллельного прогона в results только то, что хоть раз открыло сайт, — сколько проверено, считаем по done
    'ok' => count($full), 'total' => !empty($status['parallel']) ? max(count($status['results']), $status['done'] - 1) : count($status['results']), 'best' => $full ? $full[0]['name'] : null,
    'dur' => time() - $status['started'], 'state' => $status['state'], 'repeats' => $repeats, 'auto' => !empty($status['auto']),
    'tls12' => !empty($status['tls12']),   // checked the way old devices connect (TLS 1.2)
    // параметры храним только у того, что открыло сайт хоть раз: остальное заново не понадобится
    'results' => array_map(fn($r) => array_filter(['name' => $r['name'], 'from' => $r['from'], 'ok' => $r['ok'], 'tries' => $r['tries'], 'ms' => $r['ms'],
      'reason' => $r['ok'] === $r['tries'] ? null : ($r['reason'] ?? null), 'steps' => $r['ok'] > 0 ? $r['steps'] : null, 'refined' => $r['refined'] ?? null],
      fn($v) => $v !== null), $status['results'])];
  // A shorter run (e.g. auto-pick) can confirm just one of several known strategies.
  $new = picksWorking($rec);
  if ($new) {
    $saved = picksSaved();
    foreach ($saved as $e) {
      if ($e['host'] === $rec['host'] && ($e['proto'] ?? 'https') === $rec['proto']) {
        $new = array_diff_key($new, picksWorking($e));
        if (!$new) {
          break;
        }
      }
    }
    if ($new && picksSave(picksLimit(array_merge([$rec], $saved)))) {
      return;
    }
  }
  saveCheckCache('picks', picksLimit(array_merge([$rec], checkCache('picks'))));
}

// Стратегии из истории для подбора: работавшие для этого сайта (rank 0) и помогавшие другим (rank 1)
function picksCandidates(string $host, string $proto, bool $own, bool $other): array
{
  $mine = [];
  $rest = [];
  // The display limit must not hide saved strategies from the next pick.
  foreach (picksHistory() as $e) {
    if (($e['proto'] ?? 'https') !== $proto) {
      continue;
    }
    foreach (picksWorking($e) as $key => $r) {
      if ($e['host'] === $host) {
        $mine[$key] ??= ['name' => $r['name'], 'from' => 'история подборов', 'steps' => $r['steps'], 'hist' => $e['ts'], 'rank' => 0];
      } else {
        $rest[$key] ??= ['name' => $r['name'], 'from' => 'история: помогла ' . $e['host'], 'steps' => $r['steps'], 'rank' => 1];
      }
    }
  }
  $rest = array_slice(array_diff_key($rest, $mine), 0, PICKS_OTHER);
  return array_merge($own ? array_values($mine) : [], $other ? array_values($rest) : []);
}

function pickGroup(string $from): string
{
  return match (true) {
    str_starts_with($from, 'профиль') => 'config',
    $from === 'стандартный набор' => 'std',
    str_starts_with($from, 'история') => 'hist',
    str_starts_with($from, 'сообщество') => 'community',
    str_starts_with($from, 'каталог') => 'catalog',
    str_starts_with($from, 'проба обрыва') => 'freeze',
    default => 'own',
  };
}

function pickGroups(array $cands): array
{
  $g = [];
  foreach ($cands as $c) {
    $k = pickGroup((string)$c['from']);
    $g[$k] = ($g[$k] ?? 0) + 1;
  }
  return $g;
}

function pickEstimate(string $host, string $proto, int $repeats, bool $ports): array
{
  $seen = [];
  $count = function (array $cands) use (&$seen): int {
    $n = 0;
    foreach ($cands as $c) {
      $k = implode(' ', $c['steps']);
      if (!isset($seen[$k])) {
        $seen[$k] = 1;
        $n++;
      }
    }
    return $n;
  };
  $std = $proto === 'http' ? STD_HTTP : ($proto === 'quic' ? STD_QUIC : STD_TLS);
  $g = ['config' => $count(configCandidates($proto, $ports)), 'std' => $count(array_map(fn($x) => ['steps' => $x[1]], $std))];
  $g['hist'] = $host !== '' ? $count(picksCandidates($host, $proto, true, true)) : 0;
  $asn = myAsn(false);
  $c = json_decode((string)@file_get_contents(COMMUNITY_FILE), true);
  $p = $proto === 'http' ? 'http' : 'tls';
  $items = $asn && is_array($c) && ($c['asn'] ?? 0) === $asn ? array_values(array_filter($c['items'] ?? [], fn($x) => ($x['asn'] ?? 0) === $asn
    && ($x['proto'] ?? '') === $p && !(($x['fails'] ?? 0) >= 2 && $x['fails'] > ($x['reports'] ?? 0)) && !empty($x['steps']))) : [];
  $g['community'] = $count(array_slice($items, 0, COMMUNITY_MAX));
  $per = [];
  foreach (picksLoad() as $e) {
    $n = (int)($e['total'] ?? 0);
    if (($e['state'] ?? '') === 'done' && $n > 0 && $n <= 60 && ($e['dur'] ?? 0) > 0 && (int)($e['repeats'] ?? 3) === $repeats && ($e['proto'] ?? 'https') === $proto) {
      $per[] = $e['dur'] / $n;
    }
    if (count($per) >= 10) {
      break;
    }
  }
  sort($per);
  return ['groups' => $g, 'sec' => $per ? round($per[intdiv(count($per), 2)], 1) : null];
}

// ----- стратегии сообщества: что сработало у абонентов того же провайдера -----
// База — отдельный репозиторий: файл на провайдера data/AS<номер>.json и сводка index.json; пополняется
// формой issue (кнопка «Поделиться»), присланное проверяет GitHub Action. Роутер качает только файл своего
// провайдера (килобайты при любом размере базы); всё из него сначала проверяется подбором.

const COMMUNITY_REPO = 'https://github.com/zemidala/nfqws2-strategies';
const COMMUNITY_RAW = 'https://raw.githubusercontent.com/zemidala/nfqws2-strategies/main/';
const COMMUNITY_FILE = '/tmp/nfqws-ui-community.json';   // в памяти: скачивается заново после перезагрузки
const COMMUNITY_INDEX = '/tmp/nfqws-ui-community-index.json';
const COMMUNITY_MAX = 8;   // сколько стратегий сообщества пробовать в одном подборе
// шаг — только --lua-desync без путей и блобов из файлов; то же проверяет и приём в репозитории
const COMMUNITY_STEP = '/^--lua-desync=[a-z][a-z0-9_]{0,40}(:[A-Za-z0-9_.,=+%-]{1,200}){0,40}$/';

// Файл из репозитория базы: [код, тело, ошибка]. Соединение не состоялось (чаще всего — DNS роутера
// на секунду пропал при перезапуске AdGuard) — ещё одна попытка через 3 секунды.
function communityFetch(string $path): array
{
  return communityFetchAll([$path])[0];
}

function communityFetchAll(array $paths): array
{
  $out = [];
  for ($try = 0; $try < 2 && $paths; $try++) {
    if ($try) {
      sleep(3);
    }
    $mh = curl_multi_init();
    $live = [];
    foreach ($paths as $key => $path) {
      $ch = curl_init(COMMUNITY_RAW . $path);
      curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 20, CURLOPT_CONNECTTIMEOUT => 8, CURLOPT_NOSIGNAL => 1,
        CURLOPT_HTTPHEADER => ['User-Agent: nfqws2-ui/' . UI_VERSION]]);
      $st = curl_multi_add_handle($mh, $ch);
      if ($st !== CURLM_OK) {
        $out[$key] = [0, '', (string)curl_multi_strerror($st)];
        curl_close($ch);
        continue;
      }
      $live[$key] = $ch;
    }
    while ($live) {
      $st = curl_multi_exec($mh, $running);
      while ($info = curl_multi_info_read($mh)) {
        $key = array_search($info['handle'], $live, true);
        $ch = $live[$key];
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $out[$key] = $info['result'] === CURLE_OK ? [$code, (string)curl_multi_getcontent($ch), '']
          : [0, '', curl_error($ch) ?: (string)curl_strerror($info['result'])];
        if ($code !== 0) {
          unset($paths[$key]);
        }
        curl_multi_remove_handle($mh, $ch);
        curl_close($ch);
        unset($live[$key]);
      }
      if ($live && ($st !== CURLM_OK || !$running)) {
        foreach ($live as $key => $ch) {
          $out[$key] = [0, '', (string)curl_multi_strerror($st)];
          curl_multi_remove_handle($mh, $ch);
          curl_close($ch);
        }
        break;
      }
      if ($live) {
        curl_multi_select($mh, 0.2);
      }
    }
    curl_multi_close($mh);
  }
  return $out;
}

// Стратегии своего провайдера: удачный ответ помним сутки, неудачу — 10 минут (как проверку обновлений).
// Файла провайдера нет (404) — значит, для него в базе пока ничего нет; это не ошибка.
function communityLoad(int $asn, bool $force = false, ?array $got = null): array
{
  $c = communityCached($asn);
  if (!$force && communityUpToDate($c)) {
    return $c;
  }
  [$code, $res, $err] = $got ?? communityFetch("data/AS$asn.json");
  $j = json_decode($res, true);
  $c['checked'] = time();
  if ($code === 404) {
    $c = ['asn' => $asn, 'checked' => time(), 'fetched' => time(), 'error' => null, 'items' => []];
  } elseif ($code === 200 && is_array($j['items'] ?? null)) {
    // данные из интернета: берём только то, что подходит по формату
    $items = [];
    foreach ($j['items'] as $x) {
      $steps = is_array($x['steps'] ?? null) ? array_values(array_filter($x['steps'], fn($t) => is_string($t) && preg_match(COMMUNITY_STEP, $t))) : [];
      if (!$steps || count($steps) !== count($x['steps']) || count($steps) > 8 || ($x['asn'] ?? null) !== $asn || !in_array($x['proto'] ?? '', ['tls', 'http'], true)) {
        continue;
      }
      $targets = [];
      foreach (array_slice(is_array($x['targets'] ?? null) ? $x['targets'] : [], 0, 30) as $t) {
        $h = is_string($t['host'] ?? null) && validHost($t['host']) && !isIp($t['host']) ? $t['host'] : null;
        $a = is_int($t['asn'] ?? null) ? $t['asn'] : null;
        if ($h || $a) {
          $targets[] = array_filter(['host' => $h, 'asn' => $a]);
        }
      }
      $str = fn($k, $n) => is_string($x[$k] ?? null) ? (preg_match('/^[^\x00-\x1f<>`$\\\\]{0,' . $n . '}/u', $x[$k], $m) ? $m[0] : '') : '';
      $items[] = ['id' => preg_replace('/[^0-9a-f]/', '', $str('id', 16)), 'asn' => $x['asn'], 'provider' => $str('provider', 80), 'proto' => $x['proto'],
        'steps' => $steps, 'targets' => $targets, 'reports' => max(0, (int)($x['reports'] ?? 1)), 'fails' => max(0, (int)($x['fails'] ?? 0)), 'last_fail' => $str('last_fail', 10),
        'issues' => array_values(array_filter(array_slice(is_array($x['issues'] ?? null) ? $x['issues'] : [], 0, 20), 'is_int')),
        'first' => $str('first', 10), 'last' => $str('last', 10), 'nfqws2' => $str('nfqws2', 30)];
    }
    $c = ['asn' => $asn, 'checked' => time(), 'fetched' => time(), 'error' => null, 'items' => $items];
  } else {
    $c['error'] = $err ?: "GitHub ответил $code";
  }
  @file_put_contents(COMMUNITY_FILE, json_encode($c, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
  return $c;
}

// Сводка по всей базе — только для строки «во всей базе N стратегий для M провайдеров»; не удалась — без неё
function communityIndex(bool $force = false, ?array $got = null): ?array
{
  $c = communityIndexCached();
  if (!$force && communityIndexUpToDate($c)) {
    return $c;
  }
  [$code, $res] = $got ?? communityFetch('index.json');
  $j = json_decode($res, true);
  if ($code !== 200 || !is_array($j['providers'] ?? null)) {
    return is_array($c) ? $c : null;
  }
  $c = ['checked' => time(), 'total' => max(0, (int)($j['total'] ?? 0)), 'providers' => count($j['providers'])];
  @file_put_contents(COMMUNITY_INDEX, json_encode($c));
  return $c;
}

function communityCached(int $asn): array
{
  $c = json_decode((string)@file_get_contents(COMMUNITY_FILE), true);
  return is_array($c) && ($c['asn'] ?? 0) === $asn ? $c + ['fetched' => 0, 'error' => null, 'items' => []] : ['asn' => $asn, 'fetched' => 0, 'error' => null, 'items' => [], 'checked' => 0];
}

function communityUpToDate(array $c): bool
{
  return time() - ($c['checked'] ?? 0) < ($c['error'] ? 600 : 86400);
}

function communityIndexCached(): ?array
{
  $c = json_decode((string)@file_get_contents(COMMUNITY_INDEX), true);
  return is_array($c) ? $c : null;
}

function communityIndexUpToDate(?array $c): bool
{
  return $c !== null && time() - ($c['checked'] ?? 0) < 86400;
}

function communityPage(int $asn, bool $force): array
{
  $empty = ['items' => [], 'fetched' => 0, 'error' => null];
  $c = $asn ? communityCached($asn) : $empty;
  if (!$force && $asn && communityUpToDate($c)) {
    return [$c, communityIndex(false, $c['error'] ? [0, '', ''] : null)];
  }
  $want = $asn ? ['base' => "data/AS$asn.json"] : [];
  if ($force || !communityIndexUpToDate(communityIndexCached())) {
    $want['index'] = 'index.json';
  }
  $got = communityFetchAll($want);
  return [$asn ? communityLoad($asn, $force, $got['base']) : $empty, communityIndex($force, $got['index'] ?? null)];
}

const HOSTING_RE = '/\b(CLOUD|HOSTING|VPS|DATA ?CENT(?:ER|RE)|SERVERS?|COLO(?:CATION)?|DEDICATED|COMPUTE|VPN)\b/i';

function asnHosting(string $name): bool
{
  return $name !== '' && (bool)preg_match(HOSTING_RE, $name);
}

function asHolder(int $asn): ?string
{
  if ($asn <= 0) {
    return '';
  }
  $file = CACHE_DIR . '/as-holder.json';
  $c = json_decode((string)@file_get_contents($file), true);
  $c = is_array($c) ? $c : [];
  if (!isset($c[$asn]) || time() - $c[$asn][1] > 30 * 86400) {
    $d = ripe('as-overview', "AS$asn", 8);
    if ($d === null) {
      return null;
    }
    $c[$asn] = [(string)($d['holder'] ?? ''), time()];
    @mkdir(CACHE_DIR, 0700, true);
    @file_put_contents($file, json_encode($c, JSON_UNESCAPED_UNICODE));
  }
  return $c[$asn][0];
}

function asnIsHosting(int $asn): bool
{
  return asnHosting((string)asHolder($asn));
}

function wanPublicIp(): ?string
{
  $ifs = array_filter(preg_split('/\s+/', trim(confValues()['ISP_INTERFACE'] ?? '')));
  if (preg_match('/\bdev (\S+)/', (string)shell_exec('ip -4 route show default 2>/dev/null'), $m)) {
    $ifs[] = $m[1];
  }
  foreach (array_unique($ifs) as $if) {
    if (!preg_match('/^[A-Za-z0-9_.@-]{1,32}$/', $if)) {
      continue;
    }
    preg_match_all('/\binet (\d+\.\d+\.\d+\.\d+)/', (string)shell_exec('ip -4 -o addr show dev ' . escapeshellarg($if) . ' 2>/dev/null'), $mm);
    foreach ($mm[1] as $ip) {
      if (isIp4($ip) && !ipReserved($ip)) {
        return $ip;
      }
    }
  }
  return null;
}

function providerName(string $holder): string
{
  return preg_match('/^[^\x00-\x1f"`$\\\\]{0,80}/u', $holder, $m) ? $m[0] : '';
}

// Провайдер по внешнему адресу (RIPEstat); сам адрес никуда не сохраняется и не показывается
function providerDetect(bool $explicit = false): ?array
{
  $asn = 0;
  $via = 'wan';
  $ip = wanPublicIp();
  if ($ip !== null) {
    $asn = (int)(ripe('network-info', $ip)['asns'][0] ?? 0);
  }
  if (!$asn) {
    $via = 'ripe';
    $ip = ripe('whats-my-ip')['ip'] ?? null;
    $asn = $ip ? (int)(ripe('network-info', $ip)['asns'][0] ?? 0) : 0;
  }
  if (!$asn) {
    return null;
  }
  $holder = (string)asHolder($asn);
  $s = uiSettings();
  if ($s['provider_asn'] !== $asn) {
    shareForgetQueue();
  }
  $s['provider_asn'] = $asn;
  if ($holder !== '' && ($explicit || $s['provider'] === '')) {
    $s['provider'] = providerName($holder);
  }
  $explicit ? keepUiSettings($s) : saveUiSettings($s);
  return ['provider' => $holder, 'asn' => $asn, 'via' => $via, 'hosting' => asnHosting($holder)];
}

// AS провайдера: из настроек; $detect — если не задан, определить (запрос к RIPEstat)
function myAsn(bool $detect): int
{
  static $tried = false;   // a failed detection is not repeated within one request or job (two RIPEstat calls each)
  $asn = (int)uiSettings()['provider_asn'];
  if (!$asn && $detect && !$tried) {
    $tried = true;
    $asn = (int)(providerDetect()['asn'] ?? 0);
  }
  return $asn;
}

// Сеть сайта: по первому адресу; адрес podkop (FakeIP) или заглушка — не определить
function hostAsn(string $host): ?int
{
  $ip = diagDns($host)['ips'][0] ?? null;
  if (!$ip || (isIp4($ip) && ipReserved($ip))) {
    return null;
  }
  $a = (int)(ripe('network-info', $ip)['asns'][0] ?? 0);
  return $a ?: null;
}

// Стратегии сообщества для подбора: сначала работавшие для этого сайта, затем для его сети, затем — по числу подтверждений
function communityCandidates(string $host, string $proto, ?array &$info): array
{
  $asn = myAsn(true);
  $d = $asn ? communityLoad($asn) : ['items' => [], 'error' => null];
  $p = $proto === 'http' ? 'http' : 'tls';
  $mine = array_filter($d['items'], fn($x) => $x['asn'] === $asn && $x['proto'] === $p);
  $tAsn = $mine ? hostAsn($host) : null;
  $out = [];
  foreach ($mine as $x) {
    // «не сработала» у большинства (и хотя бы у двоих) — не пробуем; на странице сообщества она видна
    if ($x['fails'] >= 2 && $x['fails'] > $x['reports']) {
      continue;
    }
    $hosts = array_column($x['targets'], 'host');
    $nets = array_column($x['targets'], 'asn');
    $score = in_array($host, $hosts, true) ? 2 : ($tAsn && in_array($tAsn, $nets, true) ? 1 : 0);
    $fresh = communityFresh($x) ? 1 : 0;
    $out[] = ['name' => strategyName($x['steps']), 'steps' => $x['steps'], 'community' => $x['id'], 'rank' => $score && $fresh ? 1 : 2,
      'key' => [$fresh, $score, $x['reports'] - $x['fails'], $x['last']],
      'from' => 'сообщество: ' . ($score === 2 ? "открывала $host" : ($score === 1 ? "работала в сети AS$tAsn" : "AS$asn")) . ', подтвердили ' . $x['reports']
        . ($x['fails'] ? ', не сработала у ' . $x['fails'] : '') . ($fresh ? '' : ', давно не подтверждалась')];
  }
  // сначала подтверждённые недавно; среди них — тот же сайт, затем та же сеть, затем по «работает» минус «не сработала».
  // В подборе свежие с совпадением сайта или сети идут вместе с историей (rank 1), остальные — со стандартным набором
  usort($out, fn($a, $b) => $b['key'] <=> $a['key']);
  $info = ['asn' => $asn, 'count' => count($mine), 'error' => $asn ? $d['error'] : 'провайдер не определён'];
  return array_map(fn($c) => array_diff_key($c, ['key' => 1]), array_slice($out, 0, COMMUNITY_MAX));
}

// Подтверждалась ли стратегия за последние COMMUNITY_FRESH_DAYS дней: DPI меняется, старое опускаем
const COMMUNITY_FRESH_DAYS = 60;
function communityFresh(array $x): bool
{
  $t = strtotime((string)$x['last']);
  return $t !== false && time() - $t < COMMUNITY_FRESH_DAYS * 86400;
}
