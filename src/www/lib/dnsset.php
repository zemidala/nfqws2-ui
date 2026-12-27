<?php
defined('API_FILE') || exit;

define('DNSSET_FILE', UI_CONF_DIR . '/dnsset.json');
const DNSSET_LOCK = '/tmp/nfqws-ui-dnsset.lock';
const DNSSET_JOB_LOCK = '/tmp/nfqws-ui-dnsset-job.lock';
const DNSSET_WAIT = 180;
const DNSSET_PORT = 5053;
const DNSSET_STALE = 660;
const DNSSET_TRIES = 3;
const DNSSET_RETRY = 600;

function dnsSetNdmc(string $cmd): array
{
  $o = [];
  exec('LD_LIBRARY_PATH=/lib:/usr/lib ' . (ndmcPath() ?? '/bin/ndmc') . ' -c ' . escapeshellarg($cmd) . ' 2>&1', $o, $rc);
  $text = trim(preg_replace('/\e\[[0-9;]*[A-Za-z]|\[K/', '', implode("\n", $o)));
  return ['ok' => $rc === 0 && !preg_match('/error\[\d+\]/i', $text), 'text' => $text, 'lines' => explode("\n", $text)];
}

function dnsSetLocked(callable $fn)
{
  $l = @fopen(DNSSET_LOCK, 'c');
  if ($l) {
    flock($l, LOCK_EX);
  }
  try {
    return $fn();
  } finally {
    if ($l) {
      flock($l, LOCK_UN);
      fclose($l);
    }
  }
}

function dnsSetDnsmasqServers(): array
{
  $s = [];
  exec('uci -q get dhcp.@dnsmasq[0].server 2>/dev/null', $s);
  return array_values(array_filter(preg_split('/\s+/', trim(implode(' ', $s))), 'strlen'));
}

function dnsSetKind(): array
{
  if (ndmcPath() !== null) {
    return ['kind' => 'keenetic'];
  }
  if (!is_file('/etc/openwrt_release')) {
    return ['kind' => null, 'why' => 'other'];
  }
  if (glob('/etc/rc.d/S*podkop')) {
    return ['kind' => null, 'why' => 'podkop'];
  }
  if (glob('/etc/rc.d/S*[Aa]d[Gg]uard[Hh]ome') || glob('/etc/rc.d/S*adguardhome')) {
    return ['kind' => null, 'why' => 'adguard'];
  }
  foreach (dnsSetDnsmasqServers() as $v) {
    if ($v[0] !== '/' && !preg_match('/^127\.0\.0\.1#505\d$/', $v)) {
      return ['kind' => null, 'why' => 'dnsmasq'];
    }
  }
  return ['kind' => 'openwrt'];
}

function dnsSetKeeneticLines(?bool &$read = null): array
{
  $in = false;
  $lines = [];
  $config = dnsSetNdmc('show running-config');
  $read = $config['ok'] && !empty($config['lines']);
  foreach ($config['lines'] as $l) {
    $l = rtrim($l);
    if ($l === 'dns-proxy') {
      $in = true;
      continue;
    }
    if ($in && ($l === '!' || ($l !== '' && $l[0] !== ' '))) {
      break;
    }
    if ($in && preg_match('/^\s+((tls|https) upstream \S.*)$/', $l, $m)) {
      $lines[] = trim($m[1]);
    }
  }
  return $lines;
}

function dnsSetLineInfo(string $line): ?array
{
  if (preg_match('/^tls upstream (\d+\.\d+\.\d+\.\d+)(?: (\d+))?(?: sni (\S+))?(?: domain (\S+))?/', $line, $m)) {
    return ['proto' => 'DoT', 'ip' => $m[1], 'port' => $m[2] ?? '', 'host' => $m[3] ?? '', 'domain' => $m[4] ?? '',
      'del' => 'no dns-proxy tls upstream ' . $m[1] . (!empty($m[2]) ? ' ' . $m[2] : '')];
  }
  if (preg_match('#^https upstream (https://([^/:\s]+)\S*)(?: \S+)?(?: domain (\S+))?#', $line, $m)) {
    return ['proto' => 'DoH', 'url' => $m[1], 'host' => strtolower($m[2]), 'ip' => isIp4($m[2]) ? $m[2] : '', 'domain' => $m[3] ?? '',
      'del' => 'no dns-proxy https upstream ' . $m[1]];
  }
  return null;
}

function dnsSetInfo(bool $jobOnly = false): array
{
  $p = dnsSetData();
  if ($jobOnly) {
    return ['job' => $p ? dnsSetView($p) : null];
  }
  $k = dnsSetKind();
  $r = $k + ['current' => [], 'installed' => null];
  if ($k['kind'] === 'keenetic') {
    foreach (dnsSetKeeneticLines() as $line) {
      if ($i = dnsSetLineInfo($line)) {
        $r['current'][] = ['line' => $line] + array_diff_key($i, ['del' => 1]);
      }
    }
  } elseif ($k['kind'] === 'openwrt') {
    $r['installed'] = is_file('/etc/init.d/https-dns-proxy');
    $o = [];
    exec('uci -q show https-dns-proxy 2>/dev/null', $o);
    foreach ($o as $l) {
      if (preg_match("#resolver_url='(https://([^/:']+)[^']*)'#", $l, $m)) {
        $r['current'][] = ['line' => $m[1], 'proto' => 'DoH', 'url' => $m[1], 'host' => strtolower($m[2]), 'ip' => isIp4($m[2]) ? $m[2] : '', 'domain' => ''];
      }
    }
  }
  if ($p) {
    $r['job'] = dnsSetView($p);
  }
  return $r;
}

function dnsSetData(): ?array
{
  $d = json_decode((string)@file_get_contents(DNSSET_FILE), true);
  return is_array($d) ? $d : null;
}

function dnsSetSave(array $d): bool
{
  @mkdir(dirname(DNSSET_FILE), 0755, true);
  $json = json_encode($d, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  return $json !== false && putSafe(DNSSET_FILE, $json);
}

function dnsSetFailed(array $d, string $error): void
{
  dnsSetSave(['state' => 'failed', 'name' => $d['name'], 'kind' => $d['kind'], 'error' => $error, 'finished' => time()]);
}

function dnsSetView(?array $d = null): ?array
{
  $d ??= dnsSetData();
  if (!$d) {
    return null;
  }
  $try = dnsSetTries($d);
  if ($try['n'] && in_array($d['state'] ?? '', ['working', 'pending'], true)) {
    // The outcome is not on disk yet: the undo failed, or it worked and the disk is full.
    return ['state' => $try['undone'] ? 'rolled' : 'failed', 'name' => $d['name'] ?? '', 'kind' => $d['kind'] ?? '', 'finished' => $try['at'],
      'error' => $try['undone'] ? 'DNS роутера возвращён как был.' : 'Не удалось вернуть прежние настройки DNS. '
        . ($try['n'] < DNSSET_TRIES ? 'Роутер попробует ещё раз через 10 минут.' : 'Проверьте DNS в настройках роутера.')];
  }
  if (($d['state'] ?? '') === 'pending' && time() > (int)$d['deadline'] + 10) {
    return ['state' => 'failed', 'name' => $d['name'] ?? '', 'kind' => $d['kind'] ?? '', 'finished' => (int)$d['deadline'],
      'error' => 'Прежние настройки DNS ещё не возвращены: на роутере нет свободного места. Освободите место или верните DNS в настройках роутера.'];
  }
  if (($d['state'] ?? '') === 'working') {
    $progress = checkCache('dnsset');
    if (isset($progress['started'], $progress['step']) && $progress['started'] === ($d['started'] ?? null)) {
      $d['step'] = $progress['step'];
    }
  }
  return array_intersect_key($d, array_flip(['state', 'step', 'name', 'kind', 'deadline', 'error', 'finished']));
}

function dnsSetTarget(string $name): ?array
{
  foreach (dnsxList() as [$n, $ip, $dot, $doh]) {
    if ($n === $name && isIp4($ip) && ($dot !== '' || $doh !== '')) {
      return ['name' => $n, 'ip' => $ip, 'dot' => $dot, 'doh' => $doh];
    }
  }
  return null;
}

function dnsSetCli(string $mode, int $delay = 0): void
{
  exec('(' . ($delay ? "sleep $delay; " : '') . 'env -i PATH=' . JOB_PATH . ' NFQWS_UI_CLI=' . $mode . ' php-cgi -q -f ' . escapeshellarg(API_FILE) . ' >/dev/null 2>&1 &)');
}

function dnsSetStart(string $name, array $remove): void
{
  $t = dnsSetTarget($name);
  if (!$t) {
    fail('Этого сервера нет в списке проверенных');
  }
  $k = dnsSetKind();
  if (!$k['kind']) {
    fail('DNS этого роутера отсюда не поставить');
  }
  if ($k['kind'] === 'openwrt' && $t['doh'] === '') {
    fail('У этого сервера нет DoH, а на OpenWrt ставится только DoH');
  }
  $lines = $k['kind'] === 'keenetic' ? dnsSetKeeneticLines() : [];
  $remove = array_values(array_intersect(array_map('strval', $remove), $lines));
  $err = dnsSetLocked(function () use ($name, $k, $t, $remove) {
    $cur = dnsSetData();
    if (dnsSetStale($cur)) {
      dnsSetRecover($cur);
      $cur = dnsSetData();
    }
    if (!$cur && file_exists(DNSSET_FILE)) {
      return 'Не удалось прочитать данные отката DNS';
    }
    if ($cur && in_array($cur['state'] ?? '', ['working', 'pending'], true)) {
      return 'DNS роутера уже меняется — дождитесь окончания или подтвердите прошлое изменение';
    }
    return dnsSetSave(['state' => 'working', 'step' => 'запуск', 'name' => $name, 'kind' => $k['kind'], 'target' => $t, 'remove' => $remove, 'started' => time()])
      ? null : 'Не удалось сохранить задание смены DNS';
  });
  if ($err) {
    fail($err);
  }
  dnsSetCli('dnsset');
}

function dnsSetAsk(string $server, int $port = 53, int $tries = 1): bool
{
  for ($i = 0; $i < $tries; $i++) {
    // Keenetic keeps its DNS cache when upstreams change, so use a fresh name.
    $r = dnsUdp($server, bin2hex(random_bytes(5)) . '.google.com', 3.0, $port);
    if ($r['ok'] && in_array($r['rcode'], [0, 3], true)) {
      return true;
    }
    if ($i + 1 < $tries) {
      sleep(2);
    }
  }
  return false;
}

function dnsSetKeeneticPorts(array $t): array
{
  $ports = [];
  foreach (dnsSetNdmc('show dns-proxy')['lines'] as $l) {
    if (!preg_match('/^\s*dns_server\s*=\s*127\.0\.0\.1:(\d+)\s+\S+\s*#\s*(\S+)/', $l, $m)) {
      continue;
    }
    // Newer firmware adds the name: 9.9.9.9:853@dns.quad9.net
    if (preg_match('/^' . preg_quote($t['ip'], '/') . '(:\d+)?(@\S*)?$/', $m[2]) || ($t['doh'] !== '' && str_starts_with($m[2], $t['doh']))) {
      $ports[] = (int)$m[1];
    }
  }
  return array_values(array_unique($ports));
}

function dnsSetResolves(array $d): bool
{
  $t = $d['target'];
  $router = dnsLocalServers()['router'];
  if ($d['kind'] === 'keenetic') {
    $ports = [];
    for ($i = 0; $i < 5 && !$ports; $i++) {
      $ports = dnsSetKeeneticPorts($t);
      $ports || sleep(2);
    }
    foreach ($ports as $p) {
      if (dnsSetAsk('127.0.0.1', $p, 6)) {
        return dnsSetAsk($router);
      }
    }
    return false;
  }
  return dnsSetAsk('127.0.0.1', DNSSET_PORT, 6) && dnsSetAsk($router);
}

// Held while the job runs, so that a slow one is not taken for a stopped one and undone under its feet.
function dnsSetJobLock()
{
  $l = @fopen(DNSSET_JOB_LOCK, 'ce');
  return $l && flock($l, LOCK_EX | LOCK_NB) ? $l : null;
}

function dnsSetJob(): void
{
  set_time_limit(600);
  // A recovery that has already begun finishes first.
  $lock = dnsSetLocked(fn() => dnsSetJobLock());
  if (!$lock) {
    return;
  }
  $d = dnsSetData();
  if (!$d || ($d['state'] ?? '') !== 'working' || isset($d['before']) || isset($d['undo'])) {
    return;
  }
  // Only rollback data must survive a reboot. Progress never rewrites the UCI export.
  $step = fn(string $s) => saveCheckCache('dnsset', ['started' => $d['started'], 'step' => $s]);
  $t = $d['target'];
  $undo = [];
  $ok = true;
  $err = '';
  $installed = true;
  if ($d['kind'] === 'keenetic') {
    $before = dnsSetKeeneticLines($read);
    if (!$read || !dnsSetSave($d + ['before' => $before])) {
      dnsSetFailed($d, 'Не удалось подготовить откат DNS. Настройки не изменены.');
      return;
    }
    $step('меняю серверы Keenetic');
    $cmds = [];
    $have = array_filter(array_map('dnsSetLineInfo', $before));
    if ($t['dot'] !== '' && !array_filter($have, fn($i) => $i['proto'] === 'DoT' && $i['ip'] === $t['ip'] && $i['domain'] === '')) {
      $cmds[] = 'dns-proxy tls upstream ' . $t['ip'] . ' 853 sni ' . $t['dot'];
    }
    if ($t['doh'] !== '' && !array_filter($have, fn($i) => $i['proto'] === 'DoH' && $i['url'] === $t['doh'] && $i['domain'] === '')) {
      $cmds[] = 'dns-proxy https upstream ' . $t['doh'] . ' dnsm';
    }
    foreach ($d['remove'] as $line) {
      if ($i = dnsSetLineInfo($line)) {
        $cmds[] = $i['del'];
      }
    }
    foreach ($cmds as $c) {
      $r = dnsSetNdmc($c);
      if (!$r['ok']) {
        [$ok, $err] = [false, 'Keenetic не принял команду «' . $c . '»: ' . $r['text']];
        break;
      }
    }
    $undo = dnsSetKeeneticUndo($before);
    if ($undo === null) {
      return; // Keep 'before' for recovery when the router answers again.
    }
  } else {
    $installed = is_file('/etc/init.d/https-dns-proxy');
    $o = [];
    if ($installed) {
      exec('uci -q export https-dns-proxy 2>/dev/null', $o, $rc);
      if ($rc !== 0 || !$o) {
        dnsSetFailed($d, 'Не удалось прочитать настройки https-dns-proxy для отката');
        return;
      }
    }
    $backup = implode("\n", $o);
    $o = [];
    exec('uci -q export dhcp 2>/dev/null', $o, $rc);
    if ($rc !== 0 || !$o) {
      dnsSetFailed($d, 'Не удалось прочитать настройки DHCP для отката');
      return;
    }
    $dhcp = implode("\n", $o);
    $enabled = (bool)glob('/etc/rc.d/S*https-dns-proxy');
    $undo[] = ['uci', 'dhcp', $dhcp];
    if (!$installed || !$enabled) {
      $undo[] = ['sh', '/etc/init.d/https-dns-proxy stop; /etc/init.d/https-dns-proxy disable'];
    }
    if ($installed) {
      $undo[] = ['uci', 'https-dns-proxy', $backup];
      if ($enabled) {
        $undo[] = ['sh', '/etc/init.d/https-dns-proxy restart'];
      }
    }
    $undo[] = ['sh', '/etc/init.d/dnsmasq restart'];
    if (!dnsSetSave($d + ['undo' => $undo, 'pkg_new' => !$installed])) {
      dnsSetFailed($d, 'Не удалось сохранить данные отката DNS. Настройки не изменены.');
      return;
    }
    if (!$installed) {
      $step('ставлю пакет https-dns-proxy');
      $pm = is_file('/usr/bin/apk') || is_file('/sbin/apk') ? 'apk update >/dev/null 2>&1; apk add https-dns-proxy' : 'opkg update >/dev/null 2>&1; opkg install https-dns-proxy';
      $out = [];
      exec($pm . ' 2>&1', $out, $rc);
      if (!is_file('/etc/init.d/https-dns-proxy')) {
        [$ok, $err] = [false, 'Пакет https-dns-proxy не установился: ' . trim(implode(' ', array_slice($out, -3)))];
      }
    }
    if ($ok) {
      $step('настраиваю https-dns-proxy');
      $keep = array_filter(dnsSetDnsmasqServers(), fn($v) => $v[0] === '/' && !preg_match('/^\/[^\/]+\/$/', $v));
      $sh = 'while uci -q delete https-dns-proxy.@https-dns-proxy[0]; do :; done; '
        . 'uci add https-dns-proxy https-dns-proxy >/dev/null; '
        . 'uci set https-dns-proxy.@https-dns-proxy[-1].resolver_url=' . escapeshellarg($t['doh']) . '; '
        . 'uci set https-dns-proxy.@https-dns-proxy[-1].bootstrap_dns=' . escapeshellarg($t['ip']) . '; '
        . 'uci set https-dns-proxy.@https-dns-proxy[-1].listen_addr=127.0.0.1; '
        . 'uci set https-dns-proxy.@https-dns-proxy[-1].listen_port=' . DNSSET_PORT . '; '
        . "uci -q get https-dns-proxy.config >/dev/null || uci set https-dns-proxy.config=main; uci set https-dns-proxy.config.dnsmasq_config_update='-'; "
        . 'uci commit https-dns-proxy; /etc/init.d/https-dns-proxy enable; /etc/init.d/https-dns-proxy restart; '
        . 'uci -q delete dhcp.@dnsmasq[0].server; ';
      foreach ([...$keep, '127.0.0.1#' . DNSSET_PORT] as $v) {
        $sh .= 'uci add_list dhcp.@dnsmasq[0].server=' . escapeshellarg($v) . '; ';
      }
      $sh .= "uci set dhcp.@dnsmasq[0].noresolv='1'; uci commit dhcp; /etc/init.d/dnsmasq restart";
      exec($sh . ' >/dev/null 2>&1');
      sleep(3);
    }
  }
  if ($ok) {
    $step('проверяю, что новый сервер отвечает');
    if (!dnsSetResolves($d)) {
      [$ok, $err] = [false, 'После изменения сервер не ответил — всё возвращено как было.'];
    }
  }
  if ($ok) {
    if (dnsSetSave(['state' => 'pending', 'name' => $d['name'], 'kind' => $d['kind'], 'undo' => $undo, 'deadline' => time() + DNSSET_WAIT,
      'started' => $d['started'], 'pkg_new' => !$installed])) {
      dnsSetCli('dnsset_expire', DNSSET_WAIT + 2);
      return;
    }
    $err = 'Не удалось сохранить ожидание подтверждения DNS. Запущен откат.';
  }
  dnsSetReturn(['undo' => $undo, 'pkg_new' => !$installed] + $d, 'failed', $err, true);
}

function dnsSetKeeneticUndo(array $before): ?array
{
  $undo = [];
  $after = dnsSetKeeneticLines($read);
  if (!$read) {
    return null;
  }
  foreach (array_diff($after, $before) as $line) {
    if ($i = dnsSetLineInfo($line)) {
      $undo[] = ['ndmc', $i['del']];
    }
  }
  foreach (array_diff($before, $after) as $line) {
    $undo[] = ['ndmc', 'dns-proxy ' . $line];
  }
  return $undo;
}

function dnsSetStale(?array $d): bool
{
  return $d && ($d['state'] ?? '') === 'working' && time() - (int)($d['started'] ?? 0) > DNSSET_STALE && dnsSetJobLock();
}

function dnsSetRecover(array $d): void
{
  dnsSetReturn($d, 'failed', isset($d['undo']) || isset($d['before'])
    ? 'Изменение прервалось на середине (перезагрузка или нехватка памяти) — DNS роутера возвращён как был.'
    : 'Изменение прервалось в самом начале (перезагрузка или нехватка памяти) — DNS роутера не менялся.');
}

// The count is kept in RAM, or in the job itself when there is no room in RAM.
function dnsSetTries(array $d): array
{
  $t = ['started' => $d['started'] ?? 0, 'n' => 0, 'at' => 0, 'undone' => false];
  foreach ([$d['tries'] ?? [], checkCache('dnsset-undo')] as $s) {
    if (($s['started'] ?? null) === $t['started'] && ($s['n'] > $t['n'] || $s['undone'])) {
      $t = $s;
    }
  }
  return $t;
}

// Undoes the change and records the outcome. Every state() poll comes here, and an undo restarts the router's DNS:
// tries are counted, DNSSET_RETRY apart, DNSSET_TRIES at most. $now — a person asked, or it is the job itself.
// Returns an error text for the person, null when all is done.
function dnsSetReturn(array $d, string $state, string $error, bool $now = false): ?string
{
  $t = dnsSetTries($d);
  if (!$t['undone'] && ($now || ($t['n'] < DNSSET_TRIES && abs(time() - $t['at']) >= DNSSET_RETRY))) {
    $t = ['n' => $t['n'] + 1, 'at' => time()] + $t;
    // With nowhere to keep the count, the undo would repeat on every poll.
    if (saveCheckCache('dnsset-undo', $t) || dnsSetSave(['tries' => $t] + $d) || $now) {
      // Without saved settings nothing has been changed yet.
      $undo = $d['undo'] ?? (isset($d['before']) ? dnsSetKeeneticUndo($d['before']) : []);
      if ($undo !== null && dnsSetUndo($undo) && (empty($d['saving']) || dnsSetNdmc('system configuration save')['ok'])) {
        $t['undone'] = true;
        saveCheckCache('dnsset-undo', $t);
      }
    }
  }
  $end = ['name' => $d['name'] ?? '', 'kind' => $d['kind'] ?? '', 'finished' => time()];
  if ($t['undone']) {
    return dnsSetSave(['state' => $state, 'error' => $error . dnsSetPkgNote($d)] + $end) ? null
      : 'DNS роутера возвращён как был, но записать это не удалось: проверьте свободное место на роутере';
  }
  if ($t['n'] >= DNSSET_TRIES) {
    // The old settings stay in the file for a person to read.
    dnsSetSave(['state' => 'failed', 'error' => 'Не удалось вернуть прежние настройки DNS. Проверьте DNS в настройках роутера.' . dnsSetPkgNote($d)]
      + $end + array_intersect_key($d, ['undo' => 1, 'before' => 1]));
  }
  return 'Не удалось вернуть прежние настройки DNS';
}

// Keenetic answers with an error when there is nothing to remove, so a repeated undo is judged by the settings.
function dnsSetNdmcUndo(string $cmd): bool
{
  if (dnsSetNdmc($cmd)['ok']) {
    return true;
  }
  $lines = dnsSetKeeneticLines($read);
  if (!$read) {
    return false;
  }
  return str_starts_with($cmd, 'no ')
    ? !in_array($cmd, array_map(fn($l) => dnsSetLineInfo($l)['del'] ?? '', $lines), true)
    : in_array(substr($cmd, strlen('dns-proxy ')), $lines, true);
}

function dnsSetUndo(array $undo): bool
{
  $ok = true;
  foreach ($undo as $u) {
    if ($u[0] === 'ndmc') {
      $ok = dnsSetNdmcUndo($u[1]) && $ok;
    } elseif ($u[0] === 'uci' && in_array($u[1], ['dhcp', 'https-dns-proxy'], true)) {
      $f = '/tmp/nfqws-ui-dnsset.uci';
      if (!putSafe($f, $u[2] . "\n")) {
        return false;
      }
      exec('uci -q import ' . $u[1] . ' < ' . escapeshellarg($f) . ' 2>/dev/null && uci commit ' . $u[1], $out, $rc);
      $ok = $rc === 0 && $ok;
      @unlink($f);
    } elseif ($u[0] === 'sh') {
      // The package may never have been installed.
      if (str_starts_with($u[1], '/etc/init.d/https-dns-proxy stop;') && !is_file('/etc/init.d/https-dns-proxy')) {
        continue;
      }
      exec($u[1] . ' >/dev/null 2>&1', $out, $rc);
      $ok = $rc === 0 && $ok;
    }
  }
  return $ok;
}

function dnsSetExpire(): void
{
  $d = dnsSetData();
  if (!dnsSetStale($d) && (!$d || ($d['state'] ?? '') !== 'pending' || time() < (int)$d['deadline'])) {
    return;
  }
  dnsSetLocked(function () {
    $d = dnsSetData();
    if (dnsSetStale($d)) {
      dnsSetRecover($d);
    } elseif ($d && ($d['state'] ?? '') === 'pending' && time() >= (int)$d['deadline']) {
      dnsSetReturn($d, 'rolled', 'Изменение не подтвердили за 3 минуты — DNS роутера возвращён как был.');
    }
  });
}

function dnsSetConfirm(): void
{
  $err = dnsSetLocked(function () {
    $d = dnsSetData();
    if (!$d || ($d['state'] ?? '') !== 'pending' || time() >= (int)$d['deadline']) {
      return 'Нечего подтверждать: изменение уже откачено или подтверждено';
    }
    $lost = 'Не удалось сохранить подтверждение DNS. Автоматический откат остаётся включён.';
    if ($d['kind'] === 'keenetic') {
      // From here on an undo has to save the router's configuration too, or the change returns after a reboot.
      if (!dnsSetSave(['saving' => true] + $d)) {
        return $lost;
      }
      $r = dnsSetNdmc('system configuration save');
      if (!$r['ok']) {
        return 'Keenetic не сохранил настройки: ' . $r['text'];
      }
    }
    return dnsSetSave(['state' => 'done', 'name' => $d['name'], 'kind' => $d['kind'], 'finished' => time()])
      ? null : $lost;
  });
  if ($err) {
    fail($err);
  }
}

function dnsSetRollback(): void
{
  $err = dnsSetLocked(function () {
    $d = dnsSetData();
    if (!$d || ($d['state'] ?? '') !== 'pending') {
      return 'Нечего откатывать';
    }
    return dnsSetReturn($d, 'rolled', 'DNS роутера возвращён как был.', true);
  });
  if ($err) {
    fail($err);
  }
}

function dnsSetPkgNote(array $d): string
{
  return !empty($d['pkg_new']) && ($d['kind'] ?? 'openwrt') === 'openwrt' ? ' Пакет https-dns-proxy остался установленным, но выключен.' : '';
}
