<?php
if (!is_dir('/proc/self')) {
  echo "skipped: no /proc\n";
  exit(0);
}
$child = $argv[1] ?? null;
define('API_FILE', __FILE__);
define('UI_CONF_DIR', getenv('RACE_DIR') ?: sys_get_temp_dir() . '/nfqws-ui-race-' . bin2hex(random_bytes(6)));
define('UI_SETTINGS', UI_CONF_DIR . '/settings.json');
define('CACHE_DIR', UI_CONF_DIR . '/cache');
define('TEST_DIR', CACHE_DIR . '/job');
define('JOB_PATH', UI_CONF_DIR . '/bin:/usr/bin:/bin');
const ROOT = false;
const UI_VERSION = 'test';
const REASON_OTHER_SERVER = 'another server';
const CONF_DIR = UI_CONF_DIR;
const CONF_FILE = CONF_DIR . '/nfqws2.conf';
const LISTS_DIR = CONF_DIR;
const HIST_DIR = UI_CONF_DIR . '/history';
const SNAP_DIR = UI_CONF_DIR . '/snapshots';
const REQUEST_BATCH = 'test';
$lib = (getenv('RACE_SRC') ?: __DIR__ . '/../../src/www') . '/lib/';
require $lib . 'snapshots.php';
require $lib . 'monitor.php';
require $lib . 'auto.php';
require $lib . 'resolve.php';
$own = UI_CONF_DIR . '/update-' . getmypid() . '.php';
@mkdir(UI_CONF_DIR, 0700, true);
file_put_contents($own, str_replace("'/tmp/", "UI_CONF_DIR . '/", file_get_contents($lib . 'update.php')));
require $own;

function fail(string $m, int $code = 400): never { throw new RuntimeException($m); }
function pkgApk(): bool { getenv('RACE_SLOW') && usleep(400000); return true; }
function packageVersion(string $p, bool $fresh = false): ?string { return '1.0.0'; }
function pendingGet() { ($GLOBALS['checked'] ?? fn() => null)(); return null; }
function interceptInfo(): array { ($GLOBALS['during'] ?? fn() => null)(); return []; }
function findPid() { return $GLOBALS['alive'] ?? null; }
function testRunning(): bool { ($GLOBALS['locked'] ?? fn() => null)(); return true; }
function normalizeText(string $t): string { return $t; }
function confRawVars(string $t): array { return []; }
function confSetVar(string $t, string $k, string $v): string { return $t; }
function tokens(string $t): array { return []; }
function splitNew(array $t): array { return []; }
function lintConf(array $v, string $t): array { return ['dry_run' => ['ok' => true]]; }
function serviceRun(string $a): void { ($GLOBALS['during'] ?? fn() => null)(); }
function probe(string $h): array { ($GLOBALS['probed'] ?? fn() => null)(); return ['ok' => empty($GLOBALS['probed']), 'ms' => 1, 'reason' => '']; }
class ListCache {}
function currentProfiles(): array { return [['index' => 1, 'hostlists' => [LISTS_DIR . '/user.list']]]; }
function matchRoute(mixed ...$a): array { return ['steps' => [['profile' => 1, 'miss' => 'hostlist']]]; }
function fatalText(): ?string { return null; }
function curlCmdError(): ?string { return null; }
function podkopRoute(string $h): ?array { return null; }
function dnsSpoof(string $h) { return null; }
function strategyName(array $s): string { return 'A'; }
function picksApplied(string $h, array $a): void {}

function dismiss(string $host): void
{
  if (function_exists('autoDismiss')) {
    autoDismiss($host);
    return;
  }
  $d = autoData();
  unset($d['offers'][$host]);
  autoSave($d);
}

function spawn(string $role, array $env = []): array
{
  $p = proc_open([PHP_BINARY, __FILE__, $role], [['file', '/dev/null', 'r'], ['pipe', 'w'], STDERR], $pipes, null, $env + ['RACE_DIR' => UI_CONF_DIR, 'https_proxy' => 'http://127.0.0.1:1'] + getenv());
  return [$p, $pipes[1]];
}

function finish(array $c, ?int &$code = null): string
{
  $out = stream_get_contents($c[1]);
  $code = proc_close($c[0]);
  return $out;
}

if ($child === 'start') {
  try {
    nfqUpdateStart('1.0.1', false);
    echo 'started';
  } catch (RuntimeException $e) {
    echo $e->getMessage();
  }
  exit;
}
if ($child === 'job') {
  nfqUpdateJob();
  exit;
}
if ($child === 'dismiss') {
  dismiss('offer.test');
  exit;
}

mkdir(TEST_DIR, 0700, true);
chmod(CACHE_DIR, 0700);
mkdir(UI_CONF_DIR . '/bin');
file_put_contents(UI_CONF_DIR . '/bin/php-cgi', "#!/bin/sh\necho x >> " . UI_CONF_DIR . "/launched\n");
chmod(UI_CONF_DIR . '/bin/php-cgi', 0755);
$bad = 0;
$check = function (bool $ok, string $name) use (&$bad): void {
  echo ($ok ? 'ok   ' : 'FAIL ') . $name . "\n";
  $bad += $ok ? 0 : 1;
};
$launched = function (): int {
  usleep(500000);
  return count(@file(UI_CONF_DIR . '/launched') ?: []);
};
$sums = ['latest' => '1.0.1', 'sums' => ['nfqws2-keenetic_1.0.1_all_openwrt.apk' => 'x']];

saveCheckCache('nfq-update', $sums);
$two = [spawn('start', ['RACE_SLOW' => '1']), spawn('start', ['RACE_SLOW' => '1'])];
$said = array_map('finish', $two);
$check($launched() === 1 && count(array_keys($said, 'started')) === 1, 'two update requests at once start one installation');
finish(spawn('start'));
$check($launched() === 1, 'a request before the job has its PID does not start another installation');
$before = file_get_contents(NFQ_UPDATE_FILE);
finish(spawn('job', ['NFQWS_UI_JOB' => 'an earlier launch']), $code);
$check($code === 0 && file_get_contents(NFQ_UPDATE_FILE) === $before, 'a late job of an earlier launch does not take over the new one');
$d = nfqUpdData();
$d['job']['rollback'] = true;
nfqUpdSave($d);
file_put_contents(NFQ_UPDATE_LOG, '');
$id = ['NFQWS_UI_JOB' => $d['job']['id'] ?? ''];
$held = function_exists('nfqUpdLock') ? nfqUpdLock(LOCK_EX) : null;
$jobs = [spawn('job', $id), spawn('job', $id)];
usleep(500000);
$check(file_get_contents(NFQ_UPDATE_LOG) === '', 'a started job waits until the request that started it lets go');
$held = null;
$codes = [];
foreach ($jobs as $c) {
  finish($c, $codes[]);
}
$log = file_get_contents(NFQ_UPDATE_LOG);
$check($codes === [0, 0] && substr_count($log, '1.0.0 → 1.0.1') === 1 && substr_count($log, '[exit 1]') === 1 && !empty(nfqUpdData()['job']['done']), 'two processes of one launch: only one does the work');

$sleep = proc_open([PHP_BINARY, '-r', 'sleep(60);', 'api.php'], [['file', '/dev/null', 'r'], ['file', '/dev/null', 'w'], ['file', '/dev/null', 'w']], $p, null, ['NFQWS_UI_CLI' => 'test']);
$pid = proc_get_status($sleep)['pid'];
usleep(200000);
$late = ['id' => 'late', 'from' => '1.0.0', 'to' => '1.0.1', 'rollback' => true, 'name' => 'x', 'sum' => null, 'started' => time() - 90];
nfqUpdSave(['job' => function_exists('nfqJobMark') ? $late + ['up' => (int)file_get_contents('/proc/uptime') - 90] + nfqJobMark() : $late]);
file_put_contents(NFQ_UPDATE_LOG, '');
finish(spawn('job', ['NFQWS_UI_JOB' => 'late']), $code);
$check($code === 0 && !str_contains(file_get_contents(NFQ_UPDATE_LOG), '1.0.0 → 1.0.1') && empty(nfqUpdData()['job']['pid']), 'a job that starts too late does not install anything');
$check(str_contains((string)file_get_contents("/proc/$pid/environ"), 'NFQWS_UI_CLI=test'), 'the foreign process is alive');
$job = ['from' => '1.0.0', 'to' => '1.0.1', 'started' => time() - 300, 'pid' => $pid];
nfqUpdSave(['job' => $job]);
$check(!nfqRunning(), 'a job saved by an older version: a foreign process with its PID is not an update');
nfqUpdSave(['job' => ['boot' => 'another boot', 'born' => '1'] + $job]);
$check(!nfqRunning(), 'a job from before the reboot is not running');
nfqUpdSave(['job' => ['started' => time()] + array_diff_key($job, ['pid' => 1]) + ['boot' => 'another boot', 'up' => 0]]);
$check(!nfqRunning(), 'a job that had not started before the reboot does not block the next one');
if (function_exists('nfqJobMark')) {
  nfqUpdSave(['job' => ['pid' => getmypid()] + $job + nfqJobMark()]);
  $check(nfqRunning(), 'a live job is running');
  $said = '';
  try {
    updateStart('9.9.9');
  } catch (RuntimeException $e) {
    $said = $e->getMessage();
  }
  $check(str_contains($said, 'Сейчас обновляется nfqws2'), 'the interface update waits for the nfqws2 update');
  $before = file_get_contents(NFQ_UPDATE_FILE);
  $n = $launched();
  rename(NFQ_UPDATE_FILE, NFQ_UPDATE_FILE . '.keep');
  mkdir(NFQ_UPDATE_FILE);
  $checked = $back = function (): void {
    if (is_dir(NFQ_UPDATE_FILE)) {
      rmdir(NFQ_UPDATE_FILE);
      rename(NFQ_UPDATE_FILE . '.keep', NFQ_UPDATE_FILE);
    }
  };
  try {
    @nfqUpdateStart('1.0.1', false);
  } catch (RuntimeException) {
  }
  $back();
  $checked = null;
  $check($launched() === $n && file_get_contents(NFQ_UPDATE_FILE) === $before, 'one failed read during an update does not let another installation in');
  nfqUpdSave(['job' => $job + nfqJobMark()]);
  $check(!nfqRunning(), 'the same boot, but the PID belongs to a process started at another time');
}
proc_terminate($sleep);
proc_close($sleep);

$s = uiSettings();
$s['auto']['enabled'] = true;
$s['monitor']['sites'] = ['down.test'];
saveUiSettings($s);
file_put_contents(monitorFile(false), json_encode(['sites' => ['down.test' => [[1, 1], [2, 0], [3, 0]]]]));
$offer = ['ts' => 1, 'name' => 'A', 'steps' => ['a'], 'from' => 'x'];
$base = ['queue' => [], 'sites' => [], 'offers' => ['offer.test' => $offer], 'log' => []];
autoSave($base);
$alive = 1;
$other = null;
$meet = function () use (&$other): void {
  if (!$other) {
    $other = spawn('dismiss');
    usleep(700000);
  }
};
foreach (['during' => 'while cron checks the sites', 'locked' => 'while cron saves'] as $hook => $when) {
  autoSave($base);
  $other = null;
  $$hook = $meet;
  autoTick();
  $$hook = null;
  $check($other !== null, "a page request comes $when");
  $other && finish($other);
  $d = autoData();
  $check(!isset($d['offers']['offer.test']) && $d['queue'] === ['down.test'], "an offer dismissed $when does not come back, the queue is kept");
}

autoSave(['offers' => ['apply.test' => $offer]] + $base);
file_put_contents(CONF_FILE, 'x');
$during = function (): void {
  $d = autoData();
  $d['queue'] = ['later.test'];
  $d['sites']['later.test']['last'] = 5;
  autoSave($d);
};
$r = autoApply('apply.test', ['a'], 'test', $offer);
$d = autoData();
$check($r['ok'] && !isset($d['offers']['apply.test']), 'the applied offer is removed');
$check($d['queue'] === ['later.test'] && ($d['sites']['later.test']['last'] ?? 0) === 5, 'what cron saved while the strategy was being applied is kept');
$newer = ['steps' => ['b']] + $offer;
autoSave(['offers' => ['apply.test' => $offer]] + $base);
$during = function () use ($newer): void {
  $d = autoData();
  $d['offers']['apply.test'] = $newer;
  autoSave($d);
};
autoApply('apply.test', ['a'], 'test', $offer);
$check((autoData()['offers']['apply.test'] ?? null) === $newer, 'a newer offer found meanwhile stays');
$during = null;

@mkdir(SNAP_DIR);
file_put_contents(SNAP_DIR . '/index.json', json_encode([['id' => 'recent', 'ts' => time(), 'reason' => 'test']]));
$listed = $offer +['list' => ['profile' => 1, 'name' => 'user.list']];
foreach (['the same strategy found for another list' => ['list' => ['profile' => 2, 'name' => 'other.list']] + $listed, 'a dismissed offer' => null] as $name => $now) {
  file_put_contents(LISTS_DIR . '/user.list', "first.test\n");
  autoSave(['offers' => ['apply.test' => $listed]] + $base);
  $probed = function () use ($now): void {
    $d = autoData();
    $d['offers'] = $now ? ['apply.test' => $now] : [];
    autoSave($d);
  };
  $r = autoApplyList('apply.test', ['a'], $listed['list'], 'test', $listed);
  $probed = null;
  $check(!$r['ok'] && !empty($r['stop']) && (autoData()['offers']['apply.test'] ?? null) === $now, "$name is left alone and nothing else is applied");
}

$once = function (string $file, callable $read): array {
  rename($file, "$file.keep");
  mkdir($file);
  $d = @$read();
  rmdir($file);
  rename("$file.keep", $file);
  return $d;
};
$full = ['queue' => ['q.test'], 'sites' => ['q.test' => ['last' => 7]]] + $base;
autoSave($full);
$before = file_get_contents(AUTO_FILE);
$d = $once(AUTO_FILE, 'autoData');
autoLog($d, 'q.test', 'none', 'x');
autoSave($d, $stored);
$check(file_get_contents(AUTO_FILE) === $before && !$stored, 'auto.json survives a failed read');
nfqUpdSave(['result' => ['from' => '1.0.0', 'to' => '1.0.1', 'snap' => 'keep']]);
$before = file_get_contents(NFQ_UPDATE_FILE);
$d = $once(NFQ_UPDATE_FILE, 'nfqUpdData');
$d['job'] = ['from' => '1.0.0'];
$check(!nfqUpdSave($d) && file_get_contents(NFQ_UPDATE_FILE) === $before, 'nfq-update.json survives a failed read');
saveCheckCache('nfq-update', array_diff_key($d, NFQ_UPDATE_STATE));
$check(nfqUpdSave(['job' => ['from' => '2']] + nfqUpdData()), 'the next save works again');

exec('rm -rf ' . escapeshellarg(UI_CONF_DIR));
echo $bad ? "$bad failed\n" : "ok\n";
exit($bad ? 1 : 0);
