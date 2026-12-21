<?php
define('API_FILE', __FILE__);
define('CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-refresh-test-' . bin2hex(random_bytes(6)));
define('LISTS_DIR', CONF_DIR);
require __DIR__ . '/../../src/www/lib/learn.php';
require __DIR__ . '/../../src/www/lib/report.php';

function ldate(string $fmt): string { return '2026-02-01'; }
function uiSettings(): array { return $GLOBALS['settings']; }
function saveUiSettings(array $s): bool { $GLOBALS['settings'] = $s; return true; }
function listChecks(string $kind, array $items, array $results): void { $GLOBALS['checks'] = $results; }
function writeWithBackup(string $path, string $text, string $note): bool
{
  $GLOBALS['writes']++;
  return file_put_contents($path, $text) === strlen($text);
}

mkdir(CONF_DIR, 0700);
try {
  $tmp = CONF_DIR . '/current';
  file_put_contents($tmp, "one\n");
  learnKeep($tmp);
  if (file_get_contents(LEARN_KEEP) !== "one\n") {
    throw new RuntimeException('Missing first copy');
  }
  foreach ([["one\n", 1, "one\n"], ["two\n", -1, "one\n"], ["two\n", 1, "two\n"], ['', 1, '']] as [$data, $delta, $expected]) {
    touch(LEARN_KEEP, 1000000000);
    file_put_contents($tmp, $data);
    touch($tmp, 1000000000 + $delta);
    clearstatcache();
    learnKeep($tmp);
    clearstatcache();
    if (file_get_contents(LEARN_KEEP) !== $expected || ($expected === "one\n" && filemtime(LEARN_KEEP) !== 1000000000)) {
      throw new RuntimeException('Only a newer, different copy should be saved, including an empty one');
    }
  }

  $settings = ['asn' => []];
  $writes = 0;
  $a = ['asn' => 64500, 'holder' => 'Example (A/B)', 'prefixes' => ['192.0.2.0/24']];
  $path = LISTS_DIR . '/ipset_as64500.list';
  $old = "# AS64500 Example (A/B) — префиксы по данным RIPEstat, 2026-01-31\n192.0.2.0/24\n";
  file_put_contents($path, $old);
  $list = asnWrite($a, true);
  if ($writes || file_get_contents($path) !== $old || $list !== ['name' => basename($path), 'path' => $path, 'count' => 1]
      || !$settings['asn'][0]['auto'] || !$checks[basename($path)]['last']) {
    throw new RuntimeException('A date change alone must only refresh the status');
  }
  $a['prefixes'] = ['192.0.2.0/25'];
  asnWrite($a, false);
  if ($writes !== 1 || $settings['asn'][0]['auto'] || file_get_contents($path) !== str_replace(['2026-01-31', '/24'], ['2026-02-01', '/25'], $old)) {
    throw new RuntimeException('Changed prefix was not saved');
  }
  $a['holder'] = 'Other';
  asnWrite($a, true);
  file_put_contents($path, "x", FILE_APPEND);
  asnWrite($a, true);
  if ($writes !== 3 || !str_starts_with(file_get_contents($path), '# AS64500 Other ') || !str_ends_with(file_get_contents($path), "/25\n")) {
    throw new RuntimeException('Changed holder or trailing data ignored');
  }
} finally {
  foreach (glob(CONF_DIR . '/*') as $f) {
    unlink($f);
  }
  rmdir(CONF_DIR);
}
echo "ok: unchanged learn data and ASN lists\n";
