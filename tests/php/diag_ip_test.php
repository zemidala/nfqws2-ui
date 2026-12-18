<?php
define('API_FILE', __FILE__);
require __DIR__ . '/../../src/www/lib/diag.php';

$check = function (string $what, array $r, bool $byIp, string $code, bool $pick) {
  $v = diagVerdict($r, $byIp);
  if ($v['code'] !== $code || $v['pick'] !== $pick) {
    throw new RuntimeException("$what: got {$v['code']}/" . var_export($v['pick'], true) . ", want $code/" . var_export($pick, true));
  }
};
$tcp = [['ip' => '203.0.113.5', 'ok' => true]];
$check('tls break by name', ['tcp' => $tcp, 'direct' => ['ok' => false, 'kind' => 'reset'], 'via' => ['ok' => false]], false, 'tls_block', true);
$check('tls break by address', ['tcp' => $tcp, 'direct' => ['ok' => false, 'kind' => 'reset'], 'via' => ['ok' => false]], true, 'tls_block', false);
$check('client claims nxdomain', ['dns' => ['status' => 'nxdomain'], 'tcp' => $tcp, 'direct' => ['ok' => true], 'via' => ['ok' => true]], true, 'ok', false);
$check('address closed', ['tcp' => [['ip' => '203.0.113.5', 'ok' => false]], 'http' => ['ok' => false], 'via' => ['ok' => false]], true, 'ip_block', false);
$check('only 443 closed', ['tcp' => [['ip' => '203.0.113.5', 'ok' => false]], 'http' => ['ok' => true], 'via' => ['ok' => false]], true, 'port_block', false);
$check('nfqws2 breaks it', ['tcp' => $tcp, 'direct' => ['ok' => true], 'via' => ['ok' => false, 'profile' => 3]], true, 'broken_by_nfqws', false);
$check('nfqws2 fixes it', ['tcp' => $tcp, 'direct' => ['ok' => false, 'kind' => 'timeout'], 'via' => ['ok' => true]], true, 'fixed', false);
echo "ok: diagnosis verdict for a bare IPv4 address\n";
