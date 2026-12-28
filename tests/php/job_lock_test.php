<?php
if (!is_dir('/proc/self')) {
  echo "skipped: no /proc\n";
  exit(0);
}
$child = $argv[1] ?? null;
if ($child !== null && (!in_array($child, ['diag', 'direct', 'job'], true) || !getenv('RACE_DIR'))) {
  echo "unknown role\n";
  exit(2);
}
define('API_FILE', __FILE__);
define('UI_CONF_DIR', $child !== null ? getenv('RACE_DIR') : sys_get_temp_dir() . '/nfqws-ui-lock-' . bin2hex(random_bytes(6)));
define('UI_SETTINGS', UI_CONF_DIR . '/settings.json');
define('CACHE_DIR', UI_CONF_DIR . '/cache');
define('JOB_PATH', UI_CONF_DIR . '/bin:/usr/bin:/bin');
const UI_VERSION = 'test';
const NFQWS_BIN = '/nonexistent/nfqws2';
const VOLUME_BYTES = 65536;
const VOLUME_SMALL = 24576;
$lib = (getenv('RACE_SRC') ?: __DIR__ . '/../../src/www') . '/lib/';
require $lib . 'snapshots.php';
require $lib . 'monitor.php';
require $lib . 'auto.php';
require $lib . 'resolve.php';
@mkdir(UI_CONF_DIR . '/bin', 0700, true);
$own = UI_CONF_DIR . '/tests-' . getmypid() . '.php';
file_put_contents($own, str_replace("'/tmp/nfqws-ui-test'", "UI_CONF_DIR . '/job'", file_get_contents($lib . 'tests.php')));
require $own;
require $lib . 'parallel.php';
require $lib . 'exclude.php';
$own = UI_CONF_DIR . '/diag-' . getmypid() . '.php';
file_put_contents($own, str_replace('function diagDns(', 'function diagDnsReal(', file_get_contents($lib . 'diag.php')));
require $own;

function fail(string $m, int $code = 400): never { throw new RuntimeException($m); }
function confValues(): array { return ['ISP_INTERFACE' => 'eth1', 'NFQWS_BASE_ARGS' => '']; }
function tokens(string $t): array { return []; }
function expectedProfiles(array $v): array { return []; }
function fatalText(): ?string { return null; }
function ipInEntry(string $ip, string $entry): bool { return false; }
function podkopRoute(string $h): ?array { return null; }
function diagDns(string $host): array
{
  note('job');
  testRules('bypass', 'eth1');
  $host === 'fatal.test' && undefined_function();
  usleep($host === 'hang.test' ? 30000000 : 300000);
  return ['status' => 'nxdomain', 'ips' => [], 'system' => []];
}

function note(string $line): void { file_put_contents(UI_CONF_DIR . '/events', $line . "\n", FILE_APPEND | LOCK_EX); }
function events(): array { return file(UI_CONF_DIR . '/events', FILE_IGNORE_NEW_LINES) ?: []; }
function rules(): bool { clearstatcache(); return is_file(UI_CONF_DIR . '/chain'); }

function spawn(string ...$role): array
{
  $p = proc_open([PHP_BINARY, __FILE__, ...$role], [['file', '/dev/null', 'r'], ['pipe', 'w'], STDERR], $pipes, null,
    ['RACE_DIR' => UI_CONF_DIR, 'PATH' => JOB_PATH] + getenv());
  return [$p, $pipes[1]];
}

function finish(array $c): string
{
  $out = stream_get_contents($c[1]);
  proc_close($c[0]);
  return trim($out);
}

function waitsForLock(array $c): void
{
  $pid = proc_get_status($c[0])['pid'];
  waitFor(fn() => array_filter(glob("/proc/$pid/fd/*") ?: [], fn($f) => str_ends_with((string)@readlink($f), '/diag.lock')), 'the lock is open');
}

function waitFor(callable $ready, string $what): void
{
  for ($i = 0; $i < 100; $i++) {
    clearstatcache();
    if ($ready()) {
      return;
    }
    usleep(50000);
  }
  throw new RuntimeException("Timed out: $what");
}

if ($child === 'diag') {
  try {
    echo diagBypass(function () use ($argv) {
      note('diag');
      $kept = rules();
      for ($i = 0; $i < (int)$argv[2]; $i++) {
        usleep(50000);
        clearstatcache();
        $kept = $kept && rules();
      }
      note('diag end');
      return $kept ? 'kept' : 'lost';
    });
  } catch (RuntimeException $e) {
    echo 'refused: ' . $e->getMessage();
  }
  exit(0);
}
if ($child === 'direct') {
  try {
    echo json_encode(probeDirect('a.test', ['203.0.113.5']));
  } catch (RuntimeException $e) {
    echo 'refused: ' . $e->getMessage();
  }
  exit(0);
}
if ($child === 'job') {
  $r = testJob();
  if ($r !== false && ($r !== null || !function_exists('testClaim'))) {
    note('finish');
    note(json_encode([$r[0]['host'] ?? null, $r[1]['state'] ?? null]));
    usleep(1200000);
  }
  exit(0);
}

$bin = UI_CONF_DIR . '/bin';
file_put_contents("$bin/iptables", "#!/bin/sh\ncase \"\$*\" in\n*'-N nfqws_test_post'*) echo x >" . UI_CONF_DIR . "/chain;;\n*'-X nfqws_test_post'*) rm -f " . UI_CONF_DIR
  . "/chain;;\n*'-D '*) exit 1;;\nesac\n");
file_put_contents("$bin/php-cgi", "#!/bin/sh\nsleep 9\n");
file_put_contents("$bin/curl", "#!/bin/sh\necho '200|0.1|0.1|0.1|90000||'\n");
foreach (['iptables', 'php-cgi', 'curl'] as $f) {
  chmod("$bin/$f", 0755);
}
putenv('PATH=' . JOB_PATH);
mkdir(TEST_DIR, 0777, true);
$job = ['type' => 'pick', 'host' => 'a.test', 'sets' => ['config'], 'repeats' => 3];
$reset = function () {
  foreach (['/events', '/chain', '/job/status.json', '/job/job.json'] as $f) {
    @unlink(UI_CONF_DIR . $f);
  }
  touch(UI_CONF_DIR . '/events');
};
$failed = [];
$case = function (string $name, callable $run) use (&$failed, $reset) {
  $reset();
  $r = $run();
  if ($r !== true) {
    $failed[] = $name;
    echo "FAIL $name: " . json_encode($r, JSON_UNESCAPED_UNICODE) . "\n";
  }
};
$launch = function (array $job): string {
  try {
    return testLaunch($job) ? 'started' : 'busy';
  } catch (RuntimeException $e) {
    return 'refused: ' . $e->getMessage();
  }
};

try {
  $case('a job does not start while the diagnosis holds the rules', function () use ($launch, $job) {
    $d = spawn('diag', '90');
    waitFor(fn() => events(), 'diagnosis');
    $r = $launch($job);
    $kept = finish($d);
    return str_contains($r, 'диагноз') && $kept === 'kept' && !is_file(TEST_DIR . '/job.json') ?: [$r, $kept];
  });

  $case('a job waits for a diagnosis that is about to end', function () use ($launch, $job) {
    $d = spawn('diag', '20');
    waitFor(fn() => events(), 'diagnosis');
    $r = $launch($job);
    return $r === 'started' && !rules() ?: [$r, finish($d)];
  });

  $case('a diagnosis that waited for the lock sees the job started meanwhile', function () {
    $l = fopen(TEST_DIR . '/diag.lock', 'ce');
    flock($l, LOCK_EX);
    $d = spawn('diag', '2');
    waitsForLock($d);
    testSaveStatus(['state' => 'running', 'type' => 'pick', 'host' => 'a.test', 'pid' => getmypid()]);
    fclose($l);
    $r = finish($d);
    return str_contains($r, 'идёт подбор') && !events() ?: $r;
  });

  $case('a site check says nothing instead of failing when a job got in first', function () {
    $l = fopen(TEST_DIR . '/diag.lock', 'ce');
    flock($l, LOCK_EX);
    $d = spawn('direct');
    waitsForLock($d);
    testSaveStatus(['state' => 'running', 'type' => 'pick', 'host' => 'a.test', 'pid' => getmypid()]);
    fclose($l);
    $r = finish($d);
    return $r === 'null' ?: $r;
  });

  $case('a site check works when nothing else runs', function () {
    $r = json_decode(finish(spawn('direct')), true);
    return !empty($r['ok']) && !rules() ?: $r;
  });

  $case('a finished job does not remove the rules of the next diagnosis', function () use ($job) {
    file_put_contents(TEST_DIR . '/job.json', json_encode($job));
    testSaveStatus(['state' => 'starting', 'type' => 'pick', 'host' => 'a.test', 'started' => time()]);
    $j = spawn('job');
    waitFor(fn() => in_array('finish', events(), true), 'end of the job');
    $d = spawn('diag', '40');
    $r = finish($d);
    finish($j);
    return $r === 'kept' ?: $r;
  });

  $case('two processes run one job once', function () use ($job) {
    file_put_contents(TEST_DIR . '/job.json', json_encode($job));
    testSaveStatus(['state' => 'starting', 'type' => 'pick', 'host' => 'a.test', 'started' => time()]);
    $a = spawn('job');
    $b = spawn('job');
    finish($a);
    finish($b);
    return events() === ['job', 'finish', '["a.test","error"]'] ?: events();
  });

  $case('a killed job frees the lock', function () use ($job) {
    file_put_contents(TEST_DIR . '/job.json', json_encode(['host' => 'hang.test'] + $job));
    testSaveStatus(['state' => 'starting', 'type' => 'pick', 'host' => 'hang.test', 'started' => time()]);
    $j = spawn('job');
    waitFor(fn() => events() && rules(), 'job');
    $busy = finish(spawn('diag', '1'));
    proc_terminate($j[0], 9);
    finish($j);
    $r = finish(spawn('diag', '1'));
    return str_contains($busy, 'идёт подбор') && $r === 'kept' && !rules() ?: [$busy, $r];
  });

  $case('a job that died of a fatal error cleans up', function () use ($job) {
    file_put_contents(TEST_DIR . '/job.json', json_encode(['host' => 'fatal.test'] + $job));
    testSaveStatus(['state' => 'starting', 'type' => 'pick', 'host' => 'fatal.test', 'started' => time()]);
    finish(spawn('job'));
    clearstatcache();
    $left = rules();
    $r = finish(spawn('diag', '1'));
    return events()[0] === 'job' && testStatus()['state'] === 'error' && $r === 'kept' && !$left ?: [events(), testStatus(), $r, $left];
  });

  $case('the result of an automatic pick survives a launch right after it', function () use ($launch, $job) {
    $auto = ['auto' => true] + $job;
    $st = ['state' => 'error', 'host' => 'a.test', 'error' => 'why'];
    $r = $launch(['host' => 'b.test'] + $job);
    autoFinish($auto, $st);
    return $r === 'started' && (autoData()['log'][0]['host'] ?? null) === 'a.test' ?: [$r, autoData()['log']];
  });

  $case('a job that comes up too late does not run and says so once', function () use ($job) {
    file_put_contents(TEST_DIR . '/job.json', json_encode($job));
    testSaveStatus(['state' => 'starting', 'type' => 'pick', 'host' => 'a.test', 'started' => time() - 60]);
    $d = spawn('diag', '20');
    waitFor(fn() => events(), 'diagnosis');
    $j = spawn('job');
    $k = spawn('job');
    $r = finish($d);
    finish($j);
    finish($k);
    return $r === 'kept' && events() === ['diag', 'diag end', 'finish', '["a.test","error"]'] && testStatus()['error'] === 'задание не запустилось'
      ?: [$r, events(), testStatus()];
  });

  $case('the background process does not keep the lock', function () use ($launch, $job) {
    $r = $launch($job);
    testSaveStatus(['state' => 'done']);
    $t = microtime(true);
    $d = finish(spawn('diag', '1'));
    return $r === 'started' && $d === 'kept' && microtime(true) - $t < 6 ?: [$r, $d];
  });
} finally {
  exec('rm -rf ' . escapeshellarg(UI_CONF_DIR));
}
if ($failed) {
  exit(1);
}
echo "ok\n";
