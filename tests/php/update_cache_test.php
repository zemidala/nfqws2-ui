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
} finally {
  foreach (glob(CACHE_DIR . '/*') as $f) {
    unlink($f);
  }
  @rmdir(CACHE_DIR);
  unlink(NFQ_UPDATE_FILE);
  unlink(UI_CONF_DIR . '/update.json');
  rmdir(UI_CONF_DIR);
}
echo "ok: temporary release checks and persistent rollback\n";
