<?php
defined('API_FILE') || exit;

const YT_PAGE = 'www.youtube.com';
const YT_HOSTS = ['www.youtube.com', 'redirector.googlevideo.com', 'i.ytimg.com'];
const YT_NAME_RE = '/(^|\.)(googlevideo\.com|youtube\.com|ytimg\.com|ggpht\.com)$/';
const YT_NODES_MAX = 8;
const YT_LIST_MAX = 128;
const YT_LIST_TARGETS = 24;
const YT_SPEED_SECS = 15;
const YT_SPEED_MIN_KB = 100;
const YT_GOOD = 3;
const YT_PROFILE = 'YouTube-узлы';
const YT_CONTROL = ['77.88.8.8', '77.88.8.1', '8.8.8.8', '1.1.1.1'];
const YT_TCP_BATCH = 12;
define('YT_LIST', LISTS_DIR . '/youtube-nodes.list');

function ytCandidates(): array
{
  $c = [];
  $add = function (string $name, array $steps, bool $slow = false) use (&$c) {
    $c[implode(' ', $steps)] ??= ['name' => $name, 'steps' => $steps, 'slow' => $slow];
  };
  $add('multidisorder pos=midsld', ['--payload=tls_client_hello', '--lua-desync=multidisorder:pos=midsld']);
  foreach (STD_TLS as [$name, $steps]) {
    $add($name, array_merge(['--payload=tls_client_hello'], $steps));
  }
  $add('wssize + multidisorder pos=midsld', ['--lua-desync=wssize:wsize=1:scale=1', '--payload=tls_client_hello', '--lua-desync=multidisorder:pos=midsld'], true);
  $add('wssize + multisplit pos=1,midsld', ['--lua-desync=wssize:wsize=1:scale=1', '--payload=tls_client_hello', '--lua-desync=multisplit:pos=1,midsld'], true);
  return array_values($c);
}

function ytCurl(string $host, string $ip, string $args, int $secs): array
{
  [$lo, $hi] = array_map('intval', explode(':', TEST_PORTS));
  exec('curl -4 -sk ' . $args . ' --local-port ' . mt_rand($lo, $hi - 50) . '-' . $hi . ' --connect-timeout 4 -m ' . $secs
    . ' --resolve ' . escapeshellarg("$host:443:$ip")
    . ' -A ' . escapeshellarg('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130 Safari/537.36')
    . " -w '%{time_appconnect} %{http_code} %{size_download} %{time_total}' " . escapeshellarg("https://$host/") . ' 2>/dev/null', $o, $rc);
  [$hs, $code, $size, $total] = array_pad(explode(' ', trim(implode('', $o))), 4, '0');
  return ['rc' => $rc, 'hs' => (float)$hs, 'code' => (int)$code, 'size' => (int)$size, 'total' => (float)$total];
}

function ytHandshake(string $host, string $ip): array
{
  $r = ytCurl($host, $ip, '-I -o /dev/null', 6);
  if ($r['hs'] > 0) {
    return ['ok' => true, 'ms' => (int)round($r['hs'] * 1000), 'reason' => null];
  }
  return ['ok' => false, 'ms' => null, 'reason' => match ($r['rc']) {
    28 => 'нет ответа на приветствие TLS',
    7 => 'не удалось подключиться',
    35 => 'обрыв TLS',
    56 => 'соединение сброшено',
    default => "ошибка curl {$r['rc']}",
  }];
}

function ytTcpProbe(array $ips): array
{
  [$lo, $hi] = array_map('intval', explode(':', TEST_PORTS));
  $open = [];
  for ($pass = 0; $pass < 2; $pass++) {
    $left = array_values(array_filter(array_unique($ips), fn($ip) => !isset($open[$ip])));
    foreach (array_chunk($left, YT_TCP_BATCH) as $chunk) {
      $cmd = '';
      foreach ($chunk as $ip) {
        $cmd .= '(curl -4 -s -o /dev/null --local-port ' . mt_rand($lo, $hi - 50) . '-' . $hi . ' --connect-timeout 4 -m 5 -w '
          . escapeshellarg($ip . ' %{time_connect}\n') . ' ' . escapeshellarg("http://$ip:443/") . ' 2>/dev/null) & ';
      }
      $o = [];
      exec($cmd . 'wait', $o);
      foreach ($o as $line) {
        [$ip, $t] = array_pad(explode(' ', trim($line), 2), 2, '0');
        if (in_array($ip, $chunk, true) && (float)$t > 0) {
          $open[$ip] = true;
        }
      }
    }
  }
  $out = [];
  foreach ($ips as $ip) {
    $out[$ip] = isset($open[$ip]);
  }
  return $out;
}

function ytProfile(): ?array
{
  $raw = confValues();
  $same = fn(string $path) => $path === YT_LIST || (realpath($path) !== false && realpath($path) === realpath(YT_LIST));
  foreach (expectedProfiles($raw) as $p) {
    if (!in_array('--name=' . YT_PROFILE, $p['tokens'], true)) {
      continue;
    }
    $where = !empty($p['with']) && in_array('--name=' . YT_PROFILE, tokens($raw[$p['with']] ?? ''), true) ? $p['with'] : $p['source'];
    $ipset = array_values(array_map(fn($t) => substr($t, 8), preg_grep('/^--ipset=/', $p['tokens'])));
    $own = $where === 'NFQWS_ARGS_CUSTOM' && count($ipset) === 1 && $same($ipset[0]);
    return ['tokens' => $p['tokens'], 'own' => $own, 'manual' => $own ? null
      : ($where !== 'NFQWS_ARGS_CUSTOM' ? $where : 'список ' . ($ipset ? implode(', ', array_map('basename', $ipset)) : 'не задан'))];
  }
  return null;
}

function ytCurrentSteps(): ?array
{
  $p = ytProfile();
  foreach ($p && $p['own'] ? [$p['tokens']] : [] as $pt) {
    if (in_array('--skip', $pt, true) || array_filter($pt, fn($t) => preg_match('/^--(filter-(?!tcp=)|hostlist|ipset-exclude)/', $t))) {
      return null;
    }
    $steps = array_values(array_filter($pt, fn($t) => !preg_match('/^--(name|filter-tcp|ipset|ipset-ip)=/', $t)));
    return $steps ?: null;
  }
  return null;
}

function ytSpeed(string $ip): array
{
  $r = ytCurl(YT_PAGE, $ip, '-o /dev/null', YT_SPEED_SECS);
  $kb = (int)round($r['size'] / 1024);
  $ms = (int)round($r['total'] * 1000);
  if ($r['hs'] <= 0) {
    return ['ok' => false, 'kb' => 0, 'ms' => null, 'reason' => 'нет ответа на приветствие TLS', 'nohs' => true];
  }
  if ($r['rc'] === 0 && $r['code'] === 200 && $kb >= YT_SPEED_MIN_KB) {
    return ['ok' => true, 'kb' => $kb, 'ms' => $ms, 'reason' => null];
  }
  if ($r['rc'] === 0) {
    return ['ok' => true, 'kb' => $kb, 'ms' => null, 'reason' => 'страница слишком мала, скорость не измерить'];
  }
  if (in_array($r['rc'], [28, 56], true) && $kb > 0 && $kb < 64) {
    return ['ok' => false, 'kb' => $kb, 'ms' => $ms, 'reason' => REASON_FREEZE, 'freeze' => true];
  }
  if ($r['rc'] === 28) {
    return ['ok' => false, 'kb' => $kb, 'ms' => $ms, 'reason' => sprintf('за %d с пришло только %d КБ', YT_SPEED_SECS, $kb), 'slow' => true];
  }
  return ['ok' => false, 'kb' => $kb, 'ms' => $ms, 'reason' => "ошибка curl {$r['rc']}"];
}

function ytSpeedFits(array $speed, bool $slow): bool
{
  return $speed['ok'] || ($slow && !empty($speed['slow']));
}

function ytRecorded(): array
{
  $d = connData();
  $out = [];
  foreach ($d['flows'] ?? [] as $f) {
    $tcp = ($f['proto'] ?? '') === 'tcp';
    if (!$tcp && ($f['proto'] ?? '') !== 'udp' || (int)($f['dport'] ?? 0) !== 443 || !isIp4((string)($f['dst'] ?? '')) || ipReserved($f['dst']) || ytFakeIp($f['dst'])) {
      continue;
    }
    $name = null;
    foreach ((array)($f['names'] ?? []) as $n) {
      if (preg_match(YT_NAME_RE, (string)$n)) {
        $name = (string)$n;
        break;
      }
    }
    if ($name !== null) {
      $bad = !empty($f['noans']) || !empty($f['stalled']);
      if (!isset($out[$f['dst']]) || $tcp && !$out[$f['dst']]['tcp']) {
        $out[$f['dst']] = ['tcp' => $tcp, 'rank' => ($tcp ? 2 : 0) + ($bad ? 1 : 0), 'node' => ['host' => $name, 'ip' => $f['dst'], 'from' => 'record', 'stalled' => $tcp && $bad]];
      }
    }
  }
  usort($out, fn($a, $b) => $b['rank'] <=> $a['rank']);
  return ['nodes' => array_slice(array_column($out, 'node'), 0, YT_NODES_MAX), 'recorded' => !empty($d['started']) ? (int)$d['started'] : null, 'device' => $d['ip'] ?? null];
}

function ytListIps(): array
{
  $ips = [];
  foreach (@file(YT_LIST, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $line) {
    $ip = preg_replace('~/32$~', '', trim(preg_replace('/#.*$/', '', $line)));
    if (isIp4($ip)) {
      $ips[] = $ip;
    }
  }
  return array_values(array_unique($ips));
}

function ytForeign(): ?string
{
  $text = (string)@file_get_contents(CONF_FILE);
  if (str_contains($text, 'yt_cdn_observe')) {
    return 'yt_cdn_observe';
  }
  if (str_contains($text, 'youtube-cdn-ip.list')) {
    return 'youtube-cdn-ip.list';
  }
  return null;
}

function ytProfileTokens(array $steps): array
{
  return array_merge(['--name=' . YT_PROFILE, '--filter-tcp=443', '--ipset=' . YT_LIST, '--ipset-ip=0.0.0.0/32'], $steps);
}

function ytFakeIp(string $ip): bool
{
  return str_starts_with($ip, '198.18.') || str_starts_with($ip, '198.19.');
}

function ytTargets(): array
{
  $t = [];
  foreach (YT_HOSTS as $h) {
    $d = diagDns($h);
    if ($d['status'] === 'podkop' || array_filter($d['ips'] ?? [], 'ytFakeIp')) {
      return ['podkop' => true, 'list' => []];
    }
    foreach ($d['ips'] ?? [] as $ip) {
      if (isIp4($ip) && !ipReserved($ip)) {
        $t[$ip] ??= ['host' => $h, 'ip' => $ip, 'from' => 'fixed'];
        break;
      }
    }
  }
  foreach (ytRecorded()['nodes'] as $n) {
    $t[$n['ip']] ??= $n;
  }
  foreach (array_slice(ytListIps(), 0, YT_LIST_TARGETS) as $ip) {
    $t[$ip] ??= ['host' => 'redirector.googlevideo.com', 'ip' => $ip, 'from' => 'list'];
  }
  return ['podkop' => false, 'list' => array_values($t)];
}

function ytJob(array $job, array &$status, ?array &$nfq, string $iface, array $baseArgs): void
{
  $status['pick'] = !empty($job['pick']);
  $status['foreign'] = ytForeign();
  $status['manual'] = ytProfile()['manual'] ?? null;
  $finish = function (string $verdict) use (&$status) {
    $status['total'] = $status['done'];
    $stopped = is_file(TEST_DIR . '/stop');
    $status['verdict'] = $stopped ? 'stopped' : $verdict;
    $status['state'] = $stopped ? 'stopped' : 'done';
    $status['finished'] = time();
    $status['current'] = null;
    testSaveResult('youtube', $status, ['state', 'started', 'finished', 'verdict', 'targets', 'speed', 'results', 'best', 'blocked', 'missed', 'stale', 'unreach', 'foreign', 'profile', 'harm', 'pick', 'unstable']);
  };

  $status['phase'] = 'targets';
  $status['current'] = 'ищу адреса YouTube';
  $status['total'] = 3;
  testSaveStatus($status);
  $tg = ytTargets();
  if ($tg['podkop']) {
    $status['done'] = $status['total'];
    $finish('tunnel');
    return;
  }
  $targets = $tg['list'];
  if (!$targets) {
    $status['done'] = $status['total'];
    $finish('unresolved');
    return;
  }
  $page = current(array_filter($targets, fn($t) => $t['host'] === YT_PAGE)) ?: null;

  $status['phase'] = 'baseline';
  $status['current'] = 'YouTube без обхода';
  $status['done'] = 1;
  testSaveStatus($status);
  testRules('bypass', $iface);
  $stop = fn() => is_file(TEST_DIR . '/stop');
  foreach ($targets as $i => &$t) {
    if ($stop()) {
      break;
    }
    $status['current'] = sprintf('без обхода: %s (%d из %d)', $t['host'], $i + 1, count($targets));
    testSaveStatus($status);
    $t['base'] = ytHandshake($t['host'], $t['ip']);
  }
  unset($t);
  if ($stop()) {
    $finish('stopped');
    return;
  }

  $status['phase'] = 'config';
  $status['current'] = 'YouTube через ваш конфиг';
  $status['done'] = 2;
  testSaveStatus($status);
  testRules('queue', $iface);
  $args = $baseArgs;
  foreach (array_column(expectedProfiles(confValues()), 'tokens') as $k => $pt) {
    if ($k > 0) {
      $args[] = '--new';
    }
    array_push($args, ...$pt);
  }
  $nfq = testNfqwsStart($args);
  if (!$nfq) {
    $status['state'] = 'error';
    $status['error'] = 'Не удалось запустить проверочный nfqws2 с копией вашего конфига: ' . trim((string)@file_get_contents(TEST_DIR . '/nfqws.out'));
    testSaveStatus($status);
    return;
  }
  foreach ($targets as $i => &$t) {
    if ($stop()) {
      break;
    }
    $status['current'] = sprintf('через ваш конфиг: %s (%d из %d)', $t['host'], $i + 1, count($targets));
    testSaveStatus($status);
    $t['conf'] = ytHandshake($t['host'], $t['ip']);
  }
  unset($t);
  $pageConf = $page && !$stop() ? current(array_filter($targets, fn($t) => $t['ip'] === $page['ip']))['conf'] ?? null : null;
  $status['speed'] = $pageConf && $pageConf['ok'] ? ['conf' => ytSpeed($page['ip'])] : null;
  testNfqwsStop($nfq);
  $nfq = null;
  if ($stop()) {
    $finish('stopped');
    return;
  }
  $status['done'] = 3;

  $silent = array_values(array_unique(array_map(fn($t) => $t['ip'], array_filter($targets, fn($t) => !$t['base']['ok'] && !$t['conf']['ok']))));
  if ($silent) {
    $status['phase'] = 'tcp';
    $status['total'] = 4;
    $status['current'] = 'проверяю, открывается ли TCP у неотвечающих адресов: ' . count($silent);
    testSaveStatus($status);
    $tcp = ytTcpProbe($silent);
    foreach ($targets as &$t) {
      if (isset($tcp[$t['ip']])) {
        $t['tcp'] = $tcp[$t['ip']];
      }
    }
    unset($t);
    $status['done'] = 4;
    if ($stop()) {
      $finish('stopped');
      return;
    }
  }
  $listed = ytListIps();
  $status['stale'] = array_values(array_map(fn($t) => $t['ip'], array_filter($targets, fn($t) => in_array($t['ip'], $listed, true) && $t['base']['ok'])));
  $status['unreach'] = array_values(array_map(fn($t) => $t['ip'], array_filter($targets, fn($t) => ($t['tcp'] ?? true) === false)));
  $blocked = array_values(array_filter($targets, fn($t) => !$t['conf']['ok'] && ($t['tcp'] ?? true) !== false));
  $status['targets'] = $targets;
  $status['blocked'] = array_column($blocked, 'ip');
  $status['harm'] = $blocked && !array_filter($blocked, fn($t) => !$t['base']['ok']);
  $freeze = !empty($status['speed']['conf']['freeze']);

  $anyConf = (bool)array_filter($targets, fn($t) => $t['conf']['ok']);
  if (!$freeze && !$anyConf) {
    if ($stop()) {
      $finish('stopped');
      return;
    }
    $status['phase'] = 'control';
    $status['total'] = $status['done'] + 1;
    $status['current'] = 'проверяю связь с интернетом';
    testSaveStatus($status);
    $online = in_array(true, ytTcpProbe(YT_CONTROL), true);
    $status['done']++;
    if (!$online) {
      $finish('offline');
      return;
    }
  }
  if (!$blocked) {
    $allBase = !array_filter($targets, fn($t) => !$t['base']['ok'] && ($t['tcp'] ?? true) !== false);
    $finish($freeze ? 'freeze' : (!$anyConf ? 'unreach' : ($allBase ? 'open' : 'works')));
    return;
  }
  if (!$status['pick'] || $status['foreign'] || $status['manual'] || is_file(TEST_DIR . '/stop')) {
    $finish('blocked');
    return;
  }

  $cands = $status['harm'] ? [['name' => 'pass, без обхода', 'steps' => ['--lua-desync=pass'], 'slow' => false]] : ytCandidates();
  $current = $status['harm'] ? null : ytCurrentSteps();
  if ($current) {
    $cands = array_merge([['name' => 'настройка профиля «' . YT_PROFILE . '»', 'steps' => $current, 'slow' => (bool)preg_grep('/^--lua-desync=wssize/', $current), 'current' => true]],
      array_values(array_filter($cands, fn($c) => $c['steps'] !== $current)));
  }
  $status['phase'] = 'pick';
  $status['results'] = [];
  $status['total'] = $status['done'] + count($cands) + 1;
  testSaveStatus($status);
  $total = count($blocked);
  $bestN = 0;
  $fast = 0;
  $fastBest = 0;
  foreach ($cands as $c) {
    if (is_file(TEST_DIR . '/stop') || ($c['slow'] && $fast > 0) || $fast >= YT_GOOD || (!$c['slow'] && $fastBest >= YT_GOOD)) {
      continue;
    }
    $status['current'] = $c['name'];
    testSaveStatus($status);
    $nfq = testNfqwsStart(array_merge($baseArgs, ['--filter-tcp=443'], $c['steps']));
    $r = ['ok' => false, 'reason' => 'nfqws2 не принял параметры: ' . trim((string)@file_get_contents(TEST_DIR . '/nfqws.out'))];
    if ($nfq) {
      $opened = [];
      $ms = null;
      $miss = null;
      $short = false;
      foreach ($blocked as $j => $b) {
        if (count($opened) + $total - $j < $bestN) {
          $short = true;
          break;
        }
        $h = ytHandshake($b['host'], $b['ip']);
        if ($h['ok']) {
          $opened[] = $b['ip'];
          $ms ??= $h['ms'];
        } else {
          $miss ??= "{$b['host']} ({$b['ip']}): {$h['reason']}";
        }
      }
      $r = $short ? ['ok' => false, 'opened' => $opened, 'reason' => $opened ? 'открывает меньше адресов, чем уже найденная' : $miss]
        : ['ok' => (bool)$opened, 'ms' => $ms, 'opened' => $opened, 'all' => count($opened) === $total, 'reason' => $opened ? null : $miss];
      $pageShut = $page && in_array($page['ip'], $status['blocked'], true) && !in_array($page['ip'], $opened, true);
      if ($r['ok'] && $page && !$pageShut) {
        $r['speed'] = ytSpeed($page['ip']);
        if (!ytSpeedFits($r['speed'], $c['slow'])) {
          $r['ok'] = false;
          $r['reason'] = 'приветствие проходит, но страница YouTube: ' . $r['speed']['reason'];
        }
      }
    }
    testNfqwsStop($nfq);
    $nfq = null;
    $status['results'][] = $c + $r;
    $status['done']++;
    if ($r['ok'] && count($r['opened']) > $bestN) {
      $bestN = count($r['opened']);
      $fastBest = 0;
    }
    if ($r['ok'] && !$c['slow'] && count($r['opened']) === $bestN) {
      $fastBest++;
    }
    if ($r['ok'] && !empty($r['all']) && !$c['slow']) {
      $fast++;
    }
    testSaveStatus($status);
  }
  $good = array_values(array_filter($status['results'], fn($r) => $r['ok']));
  if (!$good) {
    $finish('none');
    return;
  }
  $good = array_values(array_filter($good, fn($r) => count($r['opened']) === $bestN));
  $fastOnes = array_values(array_filter($good, fn($r) => !$r['slow'])) ?: $good;
  $ms = array_filter(array_map(fn($r) => $r['speed']['ms'] ?? null, $fastOnes));
  $limit = $ms ? min($ms) * 1.5 : PHP_INT_MAX;
  $order = array_merge(array_filter($fastOnes, fn($r) => !empty($r['current'])), array_filter($fastOnes, fn($r) => ($r['speed']['ms'] ?? PHP_INT_MAX) <= $limit), $fastOnes, $good);
  $seen = [];
  $order = array_values(array_filter($order, function ($r) use (&$seen) {
    $k = implode(' ', $r['steps']);
    return !isset($seen[$k]) && ($seen[$k] = true);
  }));
  $status['phase'] = 'confirm';
  $status['total'] = $status['done'] + min(2, count($order));
  $best = null;
  foreach (array_slice($order, 0, 2) as $cand) {
    if ($stop()) {
      $finish('stopped');
      return;
    }
    $status['current'] = 'повторная проверка: ' . $cand['name'];
    testSaveStatus($status);
    $nfq = testNfqwsStart(array_merge($baseArgs, ['--filter-tcp=443'], $cand['steps']));
    $confirm = (bool)$nfq;
    $why = null;
    foreach ($nfq ? array_filter($blocked, fn($b) => in_array($b['ip'], $cand['opened'], true)) : [] as $b) {
      if (!ytHandshake($b['host'], $b['ip'])['ok']) {
        $confirm = false;
        $why = "{$b['host']} ({$b['ip']}) не ответил";
        break;
      }
    }
    $keep = [];
    foreach ($confirm && !$status['harm'] ? array_diff($listed, $status['stale'], $status['blocked'], $status['unreach']) : [] as $ip) {
      if (!$stop() && ytHandshake('redirector.googlevideo.com', $ip)['ok']) {
        $keep[] = $ip;
      }
    }
    $again = $confirm && $page && (!in_array($page['ip'], $status['blocked'], true) || in_array($page['ip'], $cand['opened'], true)) ? ytSpeed($page['ip']) : null;
    testNfqwsStop($nfq);
    $nfq = null;
    $status['done']++;
    if ($confirm && $again && !ytSpeedFits($again, $cand['slow'])) {
      $confirm = false;
      $why = 'не загрузилась страница YouTube: ' . $again['reason'];
    }
    if ($confirm) {
      $best = $cand;
      break;
    }
    if ($why) {
      $status['unstable'] ??= ['name' => $cand['name'], 'opened' => count($cand['opened']), 'total' => $total, 'why' => $why];
    }
  }
  if (!$best) {
    $finish(empty($status['unstable']) ? 'none' : 'unstable');
    return;
  }
  unset($status['unstable']);
  $best['confirm_speed'] = $again;
  $status['best'] = $best;
  $status['missed'] = array_values(array_diff($status['blocked'], $best['opened']));
  $status['profile'] = ['tokens' => ytProfileTokens($best['steps']), 'list' => YT_LIST, 'ips' => array_slice(array_values(array_unique(array_merge($best['opened'], $keep))), 0, YT_LIST_MAX)];
  $finish('found');
}

function ytLast(): array
{
  $s = testStatus();
  $f = testLastResult('youtube');
  $extra = ['recorded' => ytRecorded(), 'listed' => ytListIps(), 'foreign' => ytForeign(), 'manual' => ytProfile()['manual'] ?? null];
  if (($s['type'] ?? '') === 'youtube') {
    if (($s['state'] ?? '') === 'starting' && !testRunning()) {
      return ['state' => 'error', 'error' => 'Проверка не запустилась. Повторите; если не выходит — пришлите «Отчёт для помощи».', 'type' => 'youtube'] + $extra;
    }
    if (in_array($s['state'] ?? '', ['running', 'starting'], true)
      || (($s['state'] ?? '') === 'error' && (int)($s['started'] ?? 0) >= (int)($f['started'] ?? 0))) {
      return $s + $extra;
    }
  }
  return array_merge(is_array($f) ? $f : ['state' => 'idle'], ['type' => 'youtube'], $extra);
}
