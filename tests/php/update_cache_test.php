<?php
// A release check must neither write nor replace the package install/rollback record.
define('API_FILE', __FILE__);
define('UI_CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-update-' . bin2hex(random_bytes(6)));
define('CACHE_DIR', UI_CONF_DIR . '/cache');
const ROOT = '';
const UI_VERSION = '1.0.0';
require __DIR__ . '/../../src/www/lib/snapshots.php';
require __DIR__ . '/../../src/www/lib/update.php';

function packageVersion(string $pkg): string { return '1.1.0'; }
function pendingGet() { return null; }
function pkgApk(): bool { return true; }
function fail(string $msg, int $code): never { throw new RuntimeException($msg, $code); }

mkdir(UI_CONF_DIR, 0700);
try {
  $state = ['job' => ['done' => 123], 'result' => ['from' => '1.0.0', 'to' => '1.1.0', 'snap' => 'old']];
  $old = json_encode($state + ['latest' => '1.1.0', 'checked' => time(), 'error' => 'old']);
  file_put_contents(NFQ_UPDATE_FILE, $old);
  file_put_contents(UI_CONF_DIR . '/update.json', $old);
  if (updateInfo()['checked'] || nfqUpdData() !== $state || nfqUpdateInfo()['rollback'] !== '1.0.0') {
    throw new RuntimeException('An upgrade must keep the previous job and rollback, but recheck both releases');
  }
  $check = ['latest' => '1.2.0', 'checked' => time(), 'sums' => ['package' => str_repeat('a', 64)]];
  saveCheckCache('update', $check);
  saveCheckCache('nfq-update', $check + ['job' => [], 'result' => []]);
  if (!updateCheck(false)['available'] || !nfqUpdateCheck(false)['available'] || nfqUpdData() !== $state + $check
      || nfqAssetSum('1.2.0', 'package') !== $check['sums']['package'] || file_get_contents(NFQ_UPDATE_FILE) !== $old) {
    throw new RuntimeException('Use fresh release data without changing installation state');
  }
  nfqUpdSave(nfqUpdData());
  if (json_decode(file_get_contents(NFQ_UPDATE_FILE), true) !== $state) {
    throw new RuntimeException('Do not copy the check cache into persistent state');
  }
  unlink(CACHE_DIR . '/update.json');
  unlink(CACHE_DIR . '/nfq-update.json');
  if (updateInfo()['latest'] !== null || !nfqUpdateInfo()['stale'] || nfqUpdData() !== $state) {
    throw new RuntimeException('Cache loss must not restore stale releases or lose the rollback');
  }

  touch(NFQ_UPDATE_FILE, 1000000000);
  touch(UI_CONF_DIR, 1000000000);
  $before = file_get_contents(NFQ_UPDATE_FILE);
  if (!nfqUpdSave($state) || nfqUpdSave(['job' => ['error' => "bad\xff"]])) {
    throw new RuntimeException('Distinguish a repeated save from an encoding failure');
  }
  clearstatcache();
  if (filemtime(UI_CONF_DIR) !== 1000000000 || filemtime(NFQ_UPDATE_FILE) !== 1000000000 || file_get_contents(NFQ_UPDATE_FILE) !== $before) {
    throw new RuntimeException('Repeated or invalid saves must not touch the previous rollback');
  }
  $job = ['job' => ['to' => '1.2.0']];
  foreach (['{"result":', '', '{"job":[],"result":"x"}'] as $damaged) {
    file_put_contents(NFQ_UPDATE_FILE, $damaged);
    if (isset(nfqUpdData()['result']) || nfqUpdateInfo()['rollback'] !== null) {
      throw new RuntimeException('Do not offer a rollback from a damaged record');
    }
    if (!nfqUpdSave($job, $aside) || !$aside || nfqUpdData()['job'] !== $job['job'] || file_get_contents(NFQ_UPDATE_FILE . '.bad') !== $damaged) {
      throw new RuntimeException('A damaged record must be set aside, not block updates');
    }
    if (!nfqUpdSave($state, $aside) || $aside || file_get_contents(NFQ_UPDATE_FILE . '.bad') !== $damaged) {
      throw new RuntimeException('A good record must not be set aside');
    }
  }
  unlink(NFQ_UPDATE_FILE . '.bad');
  unlink(NFQ_UPDATE_FILE);
  mkdir(NFQ_UPDATE_FILE);
  foreach (['1.2.0', '1.0.0'] as $ver) {
    $sum = [nfqAssetName($ver) => str_repeat('a', 64)];
    saveCheckCache('nfq-update', ['latest' => $ver, 'sums' => $sum]);
    try {
      nfqUpdateStart($ver, $ver === '1.0.0');
      throw new RuntimeException('Started an unsaved job');
    } catch (RuntimeException $e) {
      if ($e->getCode() !== 500 || !str_contains($e->getMessage(), 'nfq-update.json') || !is_dir(NFQ_UPDATE_FILE)) {
        throw $e;
      }
    }
  }
} finally {
  @rmdir(NFQ_UPDATE_FILE);
  @unlink(NFQ_UPDATE_FILE . '.bad');
  foreach (glob(CACHE_DIR . '/*') as $f) {
    unlink($f);
  }
  @rmdir(CACHE_DIR);
  @unlink(NFQ_UPDATE_FILE);
  unlink(UI_CONF_DIR . '/update.json');
  rmdir(UI_CONF_DIR);
}
echo "ok: temporary release checks and persistent rollback\n";
