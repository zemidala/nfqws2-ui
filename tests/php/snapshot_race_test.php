<?php
// Use a fixed second so concurrent writers must resolve the same archive name.
define('API_FILE', __FILE__);
define('ROOT', $argv[1] ?? sys_get_temp_dir() . '/nfqws-ui-snapshot-test-' . bin2hex(random_bytes(6)));
define('CONF_DIR', ROOT . '/etc/nfqws2');
define('CONF_FILE', CONF_DIR . '/nfqws2.conf');
define('LISTS_DIR', CONF_DIR . '/lists');
define('UI_CONF_DIR', ROOT . '/etc/nfqws-ui');
define('UI_SETTINGS', UI_CONF_DIR . '/settings.json');
define('SNAP_DIR', CONF_DIR . '/.snapshots');
function fail(string $msg, int $code = 400): void { throw new RuntimeException($msg, $code); }
function ldate(string $fmt): string { return '20261201-120000'; }
require __DIR__ . '/../../src/www/lib/snapshots.php';

if (isset($argv[1])) {
  exit(snapshotCreate('тест', $argv[2] === 'auto') ? 0 : 1);
}

function parallelSnapshots(string $mode): array
{
  $cmd = [PHP_BINARY, __FILE__, ROOT, $mode];
  $a = proc_open($cmd, [], $pipes);
  $b = proc_open($cmd, [], $pipes);
  $codes = [proc_close($a), proc_close($b)];
  sort($codes);
  return $codes;
}

mkdir(LISTS_DIR, 0700, true);
try {
  file_put_contents(CONF_FILE, "TCP_PORTS=443\n");
  file_put_contents(LISTS_DIR . '/user.list', random_bytes(1048576));
  fwrite(STDERR, "step: parallel manual\n");
  $rc = parallelSnapshots('manual');
  $ids = array_column(snapIndex(), 'id');
  sort($ids);
  if ($rc !== [0, 0] || $ids !== ['20261201-120000', '20261201-120000-2']) {
    throw new RuntimeException('Concurrent manual snapshots must have distinct names');
  }
  foreach ($ids as $id) {
    exec('tar -tzf ' . escapeshellarg(snapFileOf($id)) . ' >/dev/null', $out, $code);
    if ($code !== 0) {
      throw new RuntimeException('Only complete archives should be published');
    }
  }
  file_put_contents(CONF_FILE, "TCP_PORTS=8443\n");
  fwrite(STDERR, "step: parallel auto\n");
  if (parallelSnapshots('auto') !== [0, 1] || count(snapIndex()) !== 3 || parallelSnapshots('auto') !== [1, 1]) {
    throw new RuntimeException('Automatic snapshots should record each changed state only once');
  }
  // An old tab may repeat a request after newer snapshots have been added.
  $index = SNAP_DIR . '/index.json';
  fwrite(STDERR, "step: pin\n");
  snapPin($ids[0], true);
  $before = file_get_contents($index);
  touch($index, 1000000000);
  touch(SNAP_DIR, 1000000000);
  snapPin($ids[0], true);
  try {
    snapPin('20250101-010203', true);
    throw new RuntimeException('A missing snapshot must not report success');
  } catch (RuntimeException $e) {
    if ($e->getCode() !== 404) throw $e;
  }
  clearstatcache();
  if (filemtime($index) !== 1000000000 || filemtime(SNAP_DIR) !== 1000000000 || file_get_contents($index) !== $before) {
    throw new RuntimeException('Do not replace an unchanged snapshot index');
  }
  snapPin($ids[0], false);
  if (!empty(snapIndex()[0]['pinned'])) {
    throw new RuntimeException('Remove a pin');
  }
  snapPin($ids[0], true);
  if (array_column(array_filter(snapIndex(), fn($e) => !empty($e['pinned'])), 'id') !== [$ids[0]]) {
    throw new RuntimeException('Pin the intended snapshot again');
  }
  fwrite(STDERR, "step: lock is a directory\n");
  unlink(SNAP_DIR . '/.lock');
  mkdir(SNAP_DIR . '/.lock');
  if (snapshotCreate('тест', false) !== null || count(snapIndex()) !== 3 || glob(SNAP_DIR . '/.snapshot-*')) {
    throw new RuntimeException('A lock failure should leave the existing snapshots alone');
  }
} finally {
  exec('rm -rf ' . escapeshellarg(ROOT));
}
echo "ok: publish concurrent snapshots under distinct names\n";
