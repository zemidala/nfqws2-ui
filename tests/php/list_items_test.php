<?php
define('API_FILE', __FILE__);
foreach (['core', 'listcheck', 'lists'] as $f) {
  require __DIR__ . "/../../src/www/lib/$f.php";
}
if (isset($argv[1])) {
  listCleanItems([$argv[1]], true);
  exit("accepted\n");
}

function same(string $what, mixed $got, mixed $want): void
{
  $got = is_array($got) && is_array($got[0] ?? null) ? [array_values($got[0]), $got[1]] : $got;
  if ($got !== $want) {
    throw new LogicException("$what: " . json_encode($got, JSON_UNESCAPED_UNICODE) . ' instead of ' . json_encode($want, JSON_UNESCAPED_UNICODE));
  }
}

$refused = fn(string $it): bool => str_contains((string)shell_exec(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg(__FILE__) . ' ' . escapeshellarg($it)), 'Некорректная запись');
foreach (['192.168.1.0/33', '2a00:1450::/129', '1.2.3', '1.2.3.4/', ':::', '300.1.1.1'] as $x) {
  same("refuse $x", $refused($x), true);
}
same('good networks', listCleanItems([' 1.2.3.0/24 ', '2A00:1450::/32', '1.2.3.4', '1.2.3.4', 5, ''], true), ['1.2.3.0/24', '2A00:1450::/32', '1.2.3.4']);
same('sites', listCleanItems(['https://Example.com/x', '^a.example', '123'], false), ['example.com', '^a.example', '123']);

$lines = ['# 1.2.3.0/33', '1.2.3.0/33', '2A00:1450::/32', '1.1.1.1 note', ''];
same('bad line', listDropItems($lines, ['1.2.3.0/33']), [['# 1.2.3.0/33', '2A00:1450::/32', '1.1.1.1 note', ''], 1]);
same('IPv6 in capitals', listDropItems($lines, ['2A00:1450::/32'])[1], 1);
same('IPv6 in small letters', listDropItems($lines, ['2a00:1450::/32'])[1], 1);
same('line with a note', listDropItems($lines, ['1.1.1.1'])[1], 1);
same('dot at the end', listDropItems(['example.com.', 'b.example'], ['example.com']), [['b.example'], 1]);
same('absent', listDropItems($lines, ['9.9.9.9']), [$lines, 0]);
$hosts = ['example.com', '*.example.com', '^example.com', 'Big.Example'];
same('mask', listDropItems($hosts, ['*.example.com']), [['example.com', '^example.com', 'Big.Example'], 1]);
same('mask is gone', listDropItems(['example.com', '1.2.3.0'], ['*.example.com', '1.2.3.0/33', 'https://example.com']), [['example.com', '1.2.3.0'], 0]);
same('only itself', listDropItems($hosts, ['^example.com']), [['example.com', '*.example.com', 'Big.Example'], 1]);
same('capitals', listDropItems($hosts, ['big.example'])[1], 1);
$many = array_map(fn($i) => "s$i.example", range(1, 300000));
$before = memory_get_usage();
memory_reset_peak_usage();
same('big list', listDropItems($many, ['s5.example'])[1], 1);
same('memory', memory_get_peak_usage() - $before < 12 * 1048576, true);
echo "ok: list entries are checked when added and removed as written\n";
