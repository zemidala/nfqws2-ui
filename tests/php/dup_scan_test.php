<?php
define('API_FILE', __FILE__);
define('UI_CONF_DIR', sys_get_temp_dir());
function currentProfiles(): array { return []; }
function listsInventory(array $profiles): array
{
  $l = fn(string $name, ?string $role) => ['name' => $name, 'path' => $name, 'kind' => 'host', 'exists' => true, 'size' => 1, 'used' => $role ? [['role' => $role]] : []];
  return [$l('a.list', null), $l('b.list', null), $l('c.list', 'exclude'), $l('d.list', 'include'), $l('e.list', 'include')];
}
function readListLines(string $path): array
{
  $many = array_map(fn($i) => sprintf('s%04d.example', $i), range(1, 1200));
  return ['a.list' => $many, 'b.list' => $many, 'c.list' => ['both.example'], 'd.list' => ['x.s0001.example', 'both.example', 'zz.example'], 'e.list' => ['zz.example']][$path];
}
require __DIR__ . '/../../src/www/lib/fixes.php';

$d = json_decode(json_encode(dupScan()), true);
$want = ['all' => ['conflict' => 1, 'dup' => 1201, 'covered' => 1], 'lists' => [
  'a.list' => ['dup' => 1200], 'b.list' => ['dup' => 1200], 'c.list' => ['conflict' => 1], 'd.list' => ['conflict' => 1, 'dup' => 1, 'covered' => 1], 'e.list' => ['dup' => 1]]];
if (count($d['items']) !== 1000 || $d['total'] !== 1203 || array_column(array_slice($d['items'], 0, 2), 'domain') !== ['both.example', 'zz.example'] || $d['counts'] != $want) {
  throw new LogicException('Wrong counts: ' . json_encode($d['counts']));
}
echo "ok: overlaps beyond the first thousand are counted for every list\n";
