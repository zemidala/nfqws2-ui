<?php
// Saving a check must leave settings.json and the next snapshot alone.
define('API_FILE', __FILE__);
define('UI_CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-lists-' . bin2hex(random_bytes(6)));
define('UI_SETTINGS', UI_CONF_DIR . '/settings.json');
define('CACHE_DIR', UI_CONF_DIR . '/cache');
require __DIR__ . '/../../src/www/lib/snapshots.php';
require __DIR__ . '/../../src/www/lib/report.php';

mkdir(UI_CONF_DIR, 0700);
try {
  $sub = ['list' => 'user.list', 'url' => 'https://example.org/list', 'last' => 100, 'status' => 'ok'];
  $asn = ['asn' => 64500, 'list' => 'ipset_as64500.list', 'auto' => true, 'holder' => 'Example', 'count' => 6, 'last' => 100, 'error' => 'old'];
  $legacy = json_encode(['subs' => [$sub], 'asn' => [$asn]]);
  file_put_contents(UI_SETTINGS, $legacy);
  // The directory timestamp also catches a temporary file created and removed next to settings.
  mkdir(CACHE_DIR, 0700);
  touch(UI_CONF_DIR, 1000000000);
  touch(UI_SETTINGS, 1000000000);
  $ok = ['last' => 200, 'error' => null, 'holder' => 'Example', 'count' => 6];
  asnSaveResults([$asn['list'] => $ok]);
  $items = listChecks('asn', uiSettings()['asn']);
  if ($items[0]['last'] !== 200 || $items[0]['error'] !== null) {
    throw new RuntimeException('An old error must disappear after a successful check');
  }
  asnSaveResults([$asn['list'] => ['last' => 250] + $ok]);
  foreach ([300, 400] as $last) {
    asnSaveResults([$asn['list'] => ['last' => $last, 'error' => 'timeout']]);
  }
  $failure = ['last' => 200, 'status' => 'error', 'error' => 'timeout'] + $sub;
  listChecks('subs', [$sub], [$sub['list'] => $failure]);
  $replaced = ['url' => 'https://example.org/other'] + $sub;
  $result = listChecks('asn', [$asn])[0];
  clearstatcache();
  if (filemtime(UI_CONF_DIR) !== 1000000000 || filemtime(UI_SETTINGS) !== 1000000000 || file_get_contents(UI_SETTINGS) !== $legacy) {
    throw new RuntimeException('Repeated checks must leave settings and their directory untouched');
  }
  if ($result['error'] !== 'timeout' || $result['last'] !== 400
      || listChecks('subs', [$sub])[0]['last'] !== 200
      || listChecks('subs', [$replaced], [$sub['list'] => $failure])[0]['last'] !== null) {
    throw new RuntimeException('Keep the latest check for the same list or subscription only');
  }
  asnSaveResults([$asn['list'] => ['count' => 8] + $ok]);
  if (uiSettings()['asn'][0]['count'] !== 8) {
    throw new RuntimeException('Persist a changed prefix count even when the holder stays the same');
  }
  asnSaveResults([$asn['list'] => ['count' => 8, 'holder' => 'Other'] + $ok]);
  $s = uiSettings();
  if ($s['asn'][0]['count'] !== 8 || $s['asn'][0]['holder'] !== 'Other' || $s['subs'] !== [$sub]) {
    throw new RuntimeException('Keep the updated baseline for the next prefix count check');
  }
  unlink(CACHE_DIR . '/asn.json');
  unlink(CACHE_DIR . '/subs.json');
  if (listChecks('asn', $s['asn'])[0]['last'] !== null || listChecks('asn', $s['asn'])[0]['error'] !== null
      || listChecks('subs', $s['subs'])[0]['status'] !== null) {
    throw new RuntimeException('Reboot must not bring back obsolete results from older settings');
  }
} finally {
  foreach (glob(CACHE_DIR . '/*') as $f) {
    unlink($f);
  }
  @rmdir(CACHE_DIR);
  unlink(UI_SETTINGS);
  rmdir(UI_CONF_DIR);
}
echo "ok: temporary subscription and ASN checks, persistent prefix count\n";
