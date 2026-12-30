<?php
define('API_FILE', __FILE__);
define('ROOT', sys_get_temp_dir() . '/nfqws-ui-revert-test-' . bin2hex(random_bytes(6)));
define('CONF_DIR', ROOT . '/etc/nfqws2');
define('CONF_FILE', CONF_DIR . '/nfqws2.conf');
define('LISTS_DIR', CONF_DIR . '/lists');
define('SNAP_DIR', CONF_DIR . '/.snapshots');
define('HIST_DIR', CONF_DIR . '/.history');
define('UI_CONF_DIR', ROOT . '/etc/nfqws-ui');
define('UI_SETTINGS', UI_CONF_DIR . '/settings.json');
const REQUEST_BATCH = 'test';
class Answer extends Exception {}
function ldate(string $fmt, ?int $ts = null): string { return date($fmt, $ts ?? time()); }
function currentProfiles(): array { return []; }
function normalizeText(string $text): string { return $text; }
function fail(string $msg, int $code = 400): void { throw new Answer($msg, $code); }
function respond(array $data, int $code = 200): void { throw new Answer('', $code); }
require __DIR__ . '/../../src/www/lib/snapshots.php';
require __DIR__ . '/../../src/www/lib/fixes.php';
function saveConf(string $text, array $raw, bool $force, string $note): void { respond([], writeWithBackup(CONF_FILE, $text, $note) ? 200 : 500); }
function confRawVars(string $text): array { return []; }

$api = file_get_contents(__DIR__ . '/../../src/www/api.php');
$from = strpos($api, "case 'history_revert':");
$to = strpos($api, "case 'service':", $from);
$command = 'switch (1) { case 1: ' . substr($api, $from + strlen("case 'history_revert':"), $to - $from - strlen("case 'history_revert':")) . '}';
$revert = function (string $id) use ($command): int {
  $str = fn(string $key): string => $id;
  try {
    eval($command);
  } catch (Answer $a) {
    return $a->getCode();
  }
  return 0;
};
$check = function (string $name, int $code, int $expected, string $path, ?string $content): void {
  clearstatcache();
  $now = is_file($path) ? file_get_contents($path) : null;
  if ($code !== $expected || $now !== $content) {
    throw new RuntimeException("$name: code $code, content " . json_encode($now));
  }
};

mkdir(LISTS_DIR, 0700, true);
try {
  file_put_contents(CONF_FILE, "TCP_PORTS=443\n");
  historyScan('auto');
  $list = LISTS_DIR . '/user.list';
  $ids = [];
  foreach (["one.example\n", "two.example\n"] as $text) {
    if (!writeWithBackup($list, $text, 'test')) {
      throw new RuntimeException('Could not prepare the list');
    }
    $ids[] = histLog(true)->current()['id'];
  }
  [$created, $changed] = $ids;
  $object = HIST_DIR . '/obj/' . md5("one.example\n") . '.gz';
  $kept = file_get_contents($object);

  unlink($object);
  $check('missing version', $revert($changed), 500, $list, "two.example\n");
  file_put_contents($object, 'broken');
  $check('damaged version', $revert($changed), 500, $list, "two.example\n");
  file_put_contents($object, $kept);
  $check('readable version', $revert($changed), 200, $list, "one.example\n");
  $check('already reverted', $revert($changed), 200, $list, "one.example\n");
  $check('created file', $revert($created), 200, $list, null);
  $check('created file, already removed', $revert($created), 200, $list, null);
  $check('unknown entry', $revert('none'), 404, $list, null);

  $first = file_get_contents(CONF_FILE);
  writeWithBackup(CONF_FILE, "TCP_PORTS=80,443\n", 'test');
  $conf = histLog(true)->current()['id'];
  $check('config', $revert($conf), 200, CONF_FILE, $first);
  writeWithBackup(CONF_FILE, "TCP_PORTS=80,443\n", 'test');
  unlink(HIST_DIR . '/obj/' . md5($first) . '.gz');
  $check('missing config version', $revert($conf), 500, CONF_FILE, "TCP_PORTS=80,443\n");

  file_put_contents($list, "two.example\n");
  historyScan('auto');
  $writer = popen(escapeshellarg(PHP_BINARY) . ' -r '
    . escapeshellarg('$l = fopen($argv[1], "r"); echo flock($l, LOCK_EX) ? "locked\n" : "failed\n"; usleep(700000); file_put_contents($argv[2], "late.example\n", FILE_APPEND);')
    . ' ' . escapeshellarg(CONF_DIR) . ' ' . escapeshellarg($list), 'r');
  if (fgets($writer) !== "locked\n") {
    throw new RuntimeException('Could not take the lock in another process');
  }
  $code = $revert($created);
  pclose($writer);
  $check('removal during another edit', $code, 200, $list, null);
  if (histObjGet(md5("two.example\nlate.example\n")) === null) {
    throw new RuntimeException('A revert must wait for the edit in progress and keep it in history');
  }
  file_put_contents($list, "two.example\n");
  historyScan('auto');
  $big = LISTS_DIR . '/big.list';
  $text = '';
  for ($i = 0; strlen($text) < 1900000; $i++) {
    $text .= md5((string)$i) . ".example\n";
  }
  file_put_contents($big, $text);
  historyScan('auto');
  file_put_contents($big, "small.example\n");
  historyScan('auto');
  $bigId = histLog(true)->current()['id'];
  $size = strlen($text);
  unset($text);
  gc_collect_cycles();
  memory_reset_peak_usage();
  $before = memory_get_usage();
  $code = $revert($bigId);
  $used = memory_get_peak_usage() - $before;
  if ($code !== 200 || filesize($big) !== $size || $used > 3 * $size) {
    throw new RuntimeException("A big list: code $code, extra memory $used for $size bytes");
  }

  if (function_exists('posix_geteuid') && posix_geteuid() === 0) {
    echo "skipped as root: a directory without write access\n";
  } elseif (DIRECTORY_SEPARATOR === '/') {
    chmod(LISTS_DIR, 0500);
    $check('no write', $revert($changed), 500, $list, "two.example\n");
    $check('no removal', $revert($created), 500, $list, "two.example\n");
    chmod(LISTS_DIR, 0700);
  }
} finally {
  @chmod(LISTS_DIR, 0700);
  exec('rm -rf ' . escapeshellarg(ROOT));
}
echo "ok: a revert never removes a list whose earlier version cannot be read\n";
