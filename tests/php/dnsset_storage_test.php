<?php
// Simulate failure on either side of applying a DNS change, without contacting a router.
const API_FILE = __FILE__;
define('UI_CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-dns-' . bin2hex(random_bytes(6)));
require __DIR__ . '/../../src/www/lib/dnsset.php';

function ndmcPath(): string { return 'sh ' . escapeshellarg(UI_CONF_DIR . '/ndmc'); }
function dnsLocalServers(): array { return ['router' => '192.0.2.53']; }
function fail(string $m, int $code = 400): never { throw new RuntimeException($m); }
function dnsUdp(...$args): array { return ['ok' => true, 'rcode' => 0]; }
function checkCache(string $name): array { return $GLOBALS['cache'][$name] ?? []; }
function saveCheckCache(string $name, array $data): bool
{
  if (!empty($GLOBALS['ramFull'])) {
    return false;
  }
  $GLOBALS['cache'][$name] = $data;
  if ($name === 'dnsset') {
    $GLOBALS['steps'][] = dnsSetView()['step'];
  }
  return true;
}
function putSafe(string $file, string $data): bool
{
  $job = json_decode($data, true);
  $GLOBALS['attempts'][] = $job['state'];
  if ($GLOBALS['reject'] === '*' || $job['state'] === $GLOBALS['reject']) {
    return false;
  }
  return file_put_contents($file, $data) === strlen($data);
}

mkdir(UI_CONF_DIR, 0700);
try {
  file_put_contents(UI_CONF_DIR . '/ndmc', <<<'SH'
cd "$(dirname "$0")" || exit 1
case "$2" in
  'show running-config') [ ! -f silent ] || exit 0
    echo dns-proxy
    if [ -f applied ]; then echo ' tls upstream 192.0.2.1 853 sni dns.example'; fi ;;
  'system configuration save') echo "save $([ -f applied ] && echo new || echo old)" >> saves ;;
  'show dns-proxy') echo 'dns_server = 127.0.0.1:5053 . # 192.0.2.1:853@dns.example' ;;
  'dns-proxy tls upstream '*) echo apply >> actions; touch applied ;;
  'no dns-proxy tls upstream '*) echo try >> tries; [ -f applied ] || { echo 'Dns::Secure::ManagerDot error[22675656]: no such server'; exit 122; }
    [ ! -f blocked ] || exit 1; echo undo >> actions; rm -f applied ;;
  *) exit 1 ;;
esac
SH);
  $job = ['state' => 'working', 'kind' => 'keenetic', 'started' => time(), 'name' => 'test', 'step' => 'start',
    'target' => ['dot' => 'dns.example', 'doh' => '', 'ip' => '192.0.2.1'], 'remove' => []];
  $reject = 'working';
  file_put_contents(DNSSET_FILE, json_encode($job));
  dnsSetJob();
  if (file_exists(UI_CONF_DIR . '/actions') || dnsSetData()['state'] !== 'failed') {
    throw new RuntimeException('Do not apply DNS without a saved rollback');
  }
  $reject = 'pending';
  $attempts = $steps = [];
  file_put_contents(DNSSET_FILE, json_encode($job));
  dnsSetJob();
  if (file_get_contents(UI_CONF_DIR . '/actions') !== "apply\nundo\n" || dnsSetData()['state'] !== 'failed'
    || $attempts !== ['working', 'pending', 'failed'] || count(array_unique($steps)) !== 2) {
    throw new RuntimeException('Roll back if pending cannot be saved and keep progress in RAM');
  }
  touch(UI_CONF_DIR . '/blocked');
  $job['started']++;
  file_put_contents(DNSSET_FILE, json_encode($job));
  dnsSetJob();
  $saved = dnsSetData();
  if ($saved['state'] !== 'working' || $saved['before'] !== [] || !file_exists(UI_CONF_DIR . '/applied')) {
    throw new RuntimeException('Do not discard recovery data if undo fails');
  }
  $tries = fn() => count(@file(UI_CONF_DIR . '/tries') ?: []);
  $later = function () { $GLOBALS['cache']['dnsset-undo']['at'] -= DNSSET_RETRY; };
  $n = $tries();
  dnsSetRecover($saved);
  dnsSetRecover($saved);
  if ($tries() !== $n || dnsSetView()['state'] !== 'failed' || !str_contains(dnsSetView()['error'], 'ещё раз')) {
    throw new RuntimeException('A failed undo must not repeat on every poll, and the page must say so');
  }
  unlink(UI_CONF_DIR . '/blocked');
  $later();
  dnsSetRecover($saved);
  if (dnsSetData()['state'] !== 'failed' || file_exists(UI_CONF_DIR . '/applied') || $tries() !== $n + 1) {
    throw new RuntimeException('Retry recovery from the saved DNS configuration');
  }

  $reject = '';
  $pending = fn() => ['state' => 'pending', 'kind' => 'keenetic', 'name' => 'test', 'started' => ++$GLOBALS['job']['started'],
    'deadline' => time() - 1, 'undo' => [['ndmc', 'no dns-proxy tls upstream 192.0.2.1 853']]];
  file_put_contents(DNSSET_FILE, json_encode($pending()));
  dnsSetExpire();
  if (dnsSetData()['state'] !== 'rolled') {
    throw new RuntimeException('Nothing left to remove counts as undone');
  }
  touch(UI_CONF_DIR . '/applied');
  touch(UI_CONF_DIR . '/blocked');
  file_put_contents(DNSSET_FILE, json_encode($pending()));
  $n = $tries();
  for ($i = 1; $i <= 6; $i++) {
    dnsSetExpire();
    dnsSetExpire();
    if (dnsSetView()['state'] !== 'failed') {
      throw new RuntimeException('A failed undo must not look like a change waiting for an answer');
    }
    $later();
  }
  if ($tries() !== $n + DNSSET_TRIES || dnsSetData()['state'] !== 'failed' || empty(dnsSetData()['undo'])) {
    throw new RuntimeException('Give up after three tries and keep the undo data: ' . ($tries() - $n));
  }
  unlink(UI_CONF_DIR . '/blocked');
  $reject = 'rolled';
  file_put_contents(DNSSET_FILE, json_encode($pending()));
  $n = $tries();
  dnsSetExpire();
  $later();
  dnsSetExpire();
  if ($tries() !== $n + 1 || dnsSetData()['state'] !== 'pending' || dnsSetView()['state'] !== 'rolled') {
    throw new RuntimeException('A finished undo must not run again because its result is not saved');
  }
  $reject = '';
  dnsSetExpire();
  if ($tries() !== $n + 1 || dnsSetData()['state'] !== 'rolled') {
    throw new RuntimeException('Record the finished undo once there is room');
  }
  $reject = '';
  touch(UI_CONF_DIR . '/applied');
  $n = $tries();
  dnsSetRecover(['started' => ++$job['started']] + $job);
  if ($tries() !== $n || !file_exists(UI_CONF_DIR . '/applied') || dnsSetData()['state'] !== 'failed'
    || !str_contains(dnsSetData()['error'], 'не менялся')) {
    throw new RuntimeException('Without saved settings the servers must stay');
  }
  $ramFull = true;
  touch(UI_CONF_DIR . '/blocked');
  file_put_contents(DNSSET_FILE, json_encode($pending()));
  $n = $tries();
  dnsSetExpire();
  dnsSetExpire();
  if ($tries() !== $n + 1 || dnsSetView()['state'] !== 'failed') {
    throw new RuntimeException('A failed undo repeats on every poll when RAM is full');
  }
  unlink(UI_CONF_DIR . '/blocked');
  file_put_contents(DNSSET_FILE, json_encode(['deadline' => time() - 60] + $pending()));
  $reject = '*';
  $n = $tries();
  dnsSetExpire();
  dnsSetExpire();
  if ($tries() !== $n || dnsSetView()['state'] !== 'failed') {
    throw new RuntimeException('An undo that cannot be counted repeats on every poll');
  }
  if (!str_contains((string)dnsSetReturn(dnsSetData(), 'rolled', '', true), 'возвращён') || $tries() !== $n + 1) {
    throw new RuntimeException('A person can undo with no room left, and is told what happened');
  }
  $ramFull = false;
  $reject = 'done';
  touch(UI_CONF_DIR . '/applied');
  file_put_contents(DNSSET_FILE, json_encode(['deadline' => time() + 60] + $pending()));
  try {
    dnsSetConfirm();
    throw new LogicException('Confirmed without a record');
  } catch (RuntimeException $e) {
  }
  file_put_contents(DNSSET_FILE, json_encode(['deadline' => time() - 1] + dnsSetData()));
  dnsSetExpire();
  if (file_get_contents(UI_CONF_DIR . '/saves') !== "save new\nsave old\n" || dnsSetData()['state'] !== 'rolled') {
    throw new RuntimeException('After a reboot the unconfirmed servers would come back');
  }
  $reject = '';
  $slow = ['started' => time() - DNSSET_STALE - 60, 'before' => []] + $job;
  file_put_contents(DNSSET_FILE, json_encode($slow));
  touch(UI_CONF_DIR . '/applied');
  $n = $tries();
  $running = dnsSetJobLock();
  dnsSetExpire();
  if ($tries() !== $n || dnsSetData()['state'] !== 'working') {
    throw new RuntimeException('A running job was undone');
  }
  unset($running);
  dnsSetExpire();
  if ($tries() !== $n + 1 || dnsSetData()['state'] !== 'failed') {
    throw new RuntimeException('A stopped job was not undone');
  }
  touch(UI_CONF_DIR . '/applied');
  touch(UI_CONF_DIR . '/silent');
  $n = $tries();
  file_put_contents(DNSSET_FILE, json_encode(['started' => ++$job['started']] + $job));
  dnsSetJob();
  if ($tries() !== $n || dnsSetData()['state'] !== 'failed' || !str_contains(dnsSetData()['error'], 'не изменены')) {
    throw new RuntimeException('An empty answer of the router is not an empty configuration');
  }
  unlink(UI_CONF_DIR . '/silent');
  $wait = $pending();
  $cache['dnsset-undo'] = ['started' => $wait['started'], 'n' => 1, 'at' => time(), 'undone' => false, 'busy' => true];
  if (dnsSetView($wait)['state'] !== 'working') {
    throw new RuntimeException('An undo that is still going has not failed');
  }
  $cache['dnsset-undo']['busy'] = false;
  if (dnsSetView($wait)['state'] !== 'failed' || !dnsSetView($wait)['stuck']) {
    throw new RuntimeException('A failed undo is marked for the problems list');
  }
  file_put_contents(DNSSET_FILE, json_encode($pending()));
  dnsSetExpire();
  $job['started']++;
  if (dnsSetView($job)['step'] !== 'start' || dnsSetSave(['error' => "\xff"]) || dnsSetData()['state'] !== 'rolled') {
    throw new RuntimeException('Do not reuse stale progress or replace a job on encoding failure');
  }
} finally {
  foreach (glob(UI_CONF_DIR . '/*') as $path) {
    unlink($path);
  }
  rmdir(UI_CONF_DIR);
}
echo "ok: save DNS rollback before changes and recover on a failed pending write\n";
