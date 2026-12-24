<?php
// Exercise restore failures without touching the actual router configuration.
define('API_FILE', __FILE__);
define('ROOT', sys_get_temp_dir() . '/nfqws-ui-restore-test-' . bin2hex(random_bytes(6)));
define('CONF_DIR', ROOT . '/etc/nfqws2');
define('CONF_FILE', CONF_DIR . '/nfqws2.conf');
define('LISTS_DIR', CONF_DIR . '/lists');
define('SNAP_DIR', CONF_DIR . '/.snapshots');
define('HIST_DIR', CONF_DIR . '/.history');
define('UI_CONF_DIR', ROOT . '/etc/nfqws-ui');
define('UI_SETTINGS', UI_CONF_DIR . '/settings.json');
const REQUEST_BATCH = 'test';
function ldate(string $fmt): string { return date($fmt); }
function currentProfiles(): array { return []; }
function normalizeText(string $text): string { return $text; }
function fail(string $msg, int $code = 400): void { throw new RuntimeException($msg, $code); }
require __DIR__ . '/../../src/www/lib/snapshots.php';

mkdir(LISTS_DIR . '/conflict.list', 0700, true);
try {
  file_put_contents(CONF_FILE, "TCP_PORTS=443\n");
  file_put_contents(LISTS_DIR . '/extra.list', "keep.example\n");
  $src = ROOT . '/source';
  mkdir($src . '/etc/nfqws2/lists', 0700, true);
  file_put_contents($src . '/etc/nfqws2/nfqws2.conf', "TCP_PORTS=80,443\n");
  file_put_contents($src . '/etc/nfqws2/lists/conflict.list', "restore.example\n");
  $archive = ROOT . '/backup.tar.gz';
  exec('tar -czf ' . escapeshellarg($archive) . ' -C ' . escapeshellarg($src) . ' etc/nfqws2/nfqws2.conf etc/nfqws2/lists', $out, $rc);
  if ($rc !== 0) {
    throw new RuntimeException('Could not build the test archive');
  }
  try {
    restoreArchive($archive, 'тест', false, [], true);
    throw new LogicException('Restore reported success despite the staging failure');
  } catch (RuntimeException $e) {
    if (!str_contains($e->getMessage(), 'conflict.list')) {
      throw $e;
    }
  }
  if (file_get_contents(CONF_FILE) !== "TCP_PORTS=443\n" || !is_file(LISTS_DIR . '/extra.list')) {
    throw new RuntimeException('A failed restore changed the live files');
  }
  $index = SNAP_DIR . '/index.json';
  $indexData = file_get_contents($index);
  $archives = glob(SNAP_DIR . '/*.tar.gz');
  unlink($index);
  mkdir($index);
  rmdir(LISTS_DIR . '/conflict.list');
  try {
    restoreArchive($archive, 'тест', false, [], true);
    throw new LogicException('Restore ran without a registered backup');
  } catch (RuntimeException $e) {
    if (!str_contains($e->getMessage(), 'Не удалось сделать снимок')) {
      throw $e;
    }
  }
  if (file_get_contents(CONF_FILE) !== "TCP_PORTS=443\n" || !is_file(LISTS_DIR . '/extra.list')
    || file_exists(LISTS_DIR . '/conflict.list') || glob(SNAP_DIR . '/*.tar.gz') !== $archives) {
    throw new RuntimeException('An index write failure left changes on disk');
  }
  rmdir($index);
  file_put_contents($index, $indexData);
  mkdir(LISTS_DIR . '/conflict.list');
  mkdir(UI_CONF_DIR, 0700, true);
  file_put_contents(UI_SETTINGS, '{"provider":"first"}');
  $large = LISTS_DIR . '/large.list';
  file_put_contents($large, str_repeat("example.org\n", 180000));
  $legacy = ['files' => [substr(CONF_FILE, 1) => md5_file(CONF_FILE)]];
  $cur = snapHashes();
  if (snapDiff($legacy, $cur) !== null || snapDiff($legacy, [substr(CONF_FILE, 1) => 'updated']) !== [substr(CONF_FILE, 1)]) {
    throw new RuntimeException('A legacy snapshot should report only known differences');
  }
  $snapshot = snapshotCreate('тест', false);
  $seen = ['provider' => 'first', 'seen' => ['open' => ['monitor']]];
  saveUiSettings($seen);
  touch(UI_SETTINGS, 1000000000);
  saveUiSettings($seen);
  clearstatcache();
  if (filemtime(UI_SETTINGS) !== 1000000000 || snapshotCreate('тест') !== null) {
    throw new RuntimeException('An identical save or a page badge should not cause extra writes');
  }
  $oldIndex = $snapshot;
  unset($oldIndex['settings_hash']);
  $cur = snapHashes($settingsHash);
  if (snapDiff($oldIndex, $cur, $settingsHash) !== [substr(UI_SETTINGS, 1)]) {
    throw new RuntimeException('Earlier indexes must still compare raw settings');
  }
  file_put_contents(UI_SETTINGS, '{"provider":"second"}');
  $settingsChanged = snapshotCreate('тест');
  file_put_contents($large, "extra.example\n", FILE_APPEND);
  $largeChanged = snapshotCreate('тест');
  if (!$snapshot || !$settingsChanged || !$largeChanged || snapshotCreate('тест') !== null) {
    throw new RuntimeException('Snapshots should track settings and large lists');
  }
  $ui = $src . '/etc/nfqws-ui';
  mkdir($ui, 0700, true);
  file_put_contents($ui . '/settings.json', '{"provider":"from-archive"}');
  file_put_contents($ui . '/dnsset.json', '{"state":"pending"}');
  file_put_contents(UI_CONF_DIR . '/dnsset.json', '{"state":"done"}');
  file_put_contents($ui . '/pending-restart.json', '{"id":"archived"}');
  file_put_contents(UI_CONF_DIR . '/pending-restart.json', '{"id":"current"}');
  $paths = snapPaths();
  if (in_array(substr(UI_CONF_DIR . '/dnsset.json', 1), $paths, true)
    || in_array(substr(UI_CONF_DIR . '/pending-restart.json', 1), $paths, true)) {
    throw new RuntimeException('Архив включает незавершённые операции');
  }
  exec('tar -czf ' . escapeshellarg($archive) . ' -C ' . escapeshellarg($src) . ' etc/nfqws2 etc/nfqws-ui', $out, $rc);
  if ($rc !== 0) {
    throw new RuntimeException('Не удалось собрать архив с данными старой версии');
  }
  rmdir(LISTS_DIR . '/conflict.list');
  restoreArchive($archive, 'тест', false, [], true);
  if (file_get_contents(CONF_FILE) !== "TCP_PORTS=80,443\n" || is_file(LISTS_DIR . '/extra.list')
    || file_get_contents(LISTS_DIR . '/conflict.list') !== "restore.example\n") {
    throw new RuntimeException('Could not restore the archive contents');
  }
  if (file_get_contents(UI_SETTINGS) !== '{"provider":"from-archive"}'
    || file_get_contents(UI_CONF_DIR . '/dnsset.json') !== '{"state":"done"}'
    || file_get_contents(UI_CONF_DIR . '/pending-restart.json') !== '{"id":"current"}') {
    throw new RuntimeException('Restore must leave the current DNS and restart jobs intact');
  }
  $expected = md5_file(CONF_FILE);
  $fromJob = "TCP_PORTS=1234\n";
  if (!writeWithBackup(CONF_FILE, $fromJob, 'тест', $expected)) {
    throw new RuntimeException('Could not apply the proposed change');
  }
  $manual = "TCP_PORTS=8443\n";
  if (!writeWithBackup(CONF_FILE, $manual, 'тест') || writeWithBackup(CONF_FILE, "TCP_PORTS=443\n", 'откат', md5($fromJob))
    || file_get_contents(CONF_FILE) !== $manual) {
    throw new RuntimeException('Rollback overwrote a later edit');
  }
  if (!writeWithBackup(CONF_FILE, $fromJob, 'тест', md5($manual))
    || !writeWithBackup(CONF_FILE, $manual, 'откат', md5($fromJob)) || file_get_contents(CONF_FILE) !== $manual) {
    throw new RuntimeException('Rollback failed without an intervening edit');
  }
  $history = HIST_DIR . '/state.json';
  $mtime = time() - 300;
  touch($history, $mtime);
  historyScan('auto');
  clearstatcache(true, $history);
  if (filemtime($history) !== $mtime) {
    throw new RuntimeException('An unchanged history scan wrote to disk');
  }
  file_put_contents(CONF_FILE, "TCP_PORTS=9443\n");
  if (historyScan('auto') !== 1 || histState()[CONF_FILE] !== md5_file(CONF_FILE)) {
    throw new RuntimeException('A changed file was not recorded in history');
  }

  // The profile chooses the autolist, not the file name.
  $auto = LISTS_DIR . '/dynamic.list';
  $plain = LISTS_DIR . '/auto.list';
  $profiles = fn() => [['autolist' => $auto]];
  file_put_contents($auto, "one.test\n");
  file_put_contents($plain, "plain.test\n");
  if (historyScan('auto', profiles: $profiles) !== 2) {
    throw new RuntimeException('New lists must enter history immediately');
  }
  $first = md5_file($auto);
  touch($history, $mtime);
  touch(HIST_DIR, $mtime);
  touch(HIST_DIR . '/obj', $mtime);
  foreach (['two', 'three'] as $name) {
    file_put_contents($auto, "$name.test\n", FILE_APPEND);
    clearstatcache();
    if (historyScan('auto', profiles: $profiles) !== 0 || filemtime($history) !== $mtime
      || filemtime(HIST_DIR) !== $mtime || filemtime(HIST_DIR . '/obj') !== $mtime) {
      throw new RuntimeException('A background append rewrote history');
    }
  }
  file_put_contents($plain, "more.test\n", FILE_APPEND);
  if (historyScan('auto', profiles: $profiles) !== 1 || histState()[$auto] !== $first || histState()[$plain] !== md5_file($plain)) {
    throw new RuntimeException('A regular edit must keep the previous autolist version');
  }
  $full = file_get_contents($auto);
  if (historyScan('auto') !== 1 || historyScan('auto') !== 0 || histObjGet(histState()[$auto]) !== $full
    || histObjGet($first) !== "one.test\n") {
    throw new RuntimeException('The daily scan must keep both versions and record the additions once');
  }
  file_put_contents($auto, "four.test\n", FILE_APPEND);
  $before = file_get_contents($auto);
  if (!writeWithBackup($auto, "manual.test\n") || histObjGet(md5($before)) !== $before) {
    throw new RuntimeException('Manual edits must preserve pending additions for undo');
  }
  foreach (["other-longer.test\n", '', null] as $content) {
    $content === null ? unlink($auto) : file_put_contents($auto, $content);
    clearstatcache();
    if (historyScan('auto', profiles: $profiles) !== 1) {
      throw new RuntimeException('Record replacements, truncation and removal immediately');
    }
  }
} finally {
  exec('rm -rf ' . escapeshellarg(ROOT));
}
echo "ok: restore staging and pruning\n";
