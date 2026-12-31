<?php
define('API_FILE', __FILE__);
define('UI_CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-picksdel-' . bin2hex(random_bytes(6)));

$disk = $memory = true;
$cache = [];
function putSafe(string $path, string $data): bool
{
  return $GLOBALS['disk'] && file_put_contents($path, $data) !== false;
}
function checkCache(string $name): array
{
  return $GLOBALS['cache'];
}
function saveCheckCache(string $name, array $data): bool
{
  if ($GLOBALS['memory']) {
    $GLOBALS['cache'] = $data;
  }
  return $GLOBALS['memory'];
}
require __DIR__ . '/../../src/www/lib/picks.php';

mkdir(UI_CONF_DIR, 0700);
$f = UI_CONF_DIR . '/picks.json';
$hosts = fn(array $list) => array_column($list, 'host');
$check = function (bool $ok, string $what): void {
  if (!$ok) {
    throw new RuntimeException($what);
  }
};
try {
  file_put_contents($f, json_encode([['host' => 'a.test'], ['host' => 'b.test']]));
  $cache = [['host' => 'a.test'], ['host' => 'c.test']];

  $disk = false;
  $check(picksDelete('a.test') === false, 'A refused write must be reported');
  $check($hosts(picksSaved()) === ['a.test', 'b.test'] && $hosts($cache) === ['a.test', 'c.test'], 'A refused write must leave both stores alone');
  $check(picksDelete('') === false, 'A refused clearing must be reported');
  $check(picksDelete('missing.test') === true, 'Nothing to delete is not a failure');

  $disk = true;
  $memory = false;
  $check(picksDelete('c.test') === false, 'A refused write to RAM must be reported');

  $memory = true;
  $check(picksDelete('a.test') === true, 'Report success');
  $check($hosts(picksSaved()) === ['b.test'] && $hosts($cache) === ['c.test'], 'Delete the site from both stores');
  $check(picksDelete('') === true && !picksSaved() && !$cache, 'Clear everything');
} finally {
  @unlink($f);
  rmdir(UI_CONF_DIR);
}
echo "ok: a failed deletion of the pick history is reported\n";
