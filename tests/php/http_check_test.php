<?php
define('API_FILE', __FILE__);
require __DIR__ . '/../../src/www/lib/diag.php';
require __DIR__ . '/../../src/www/lib/httpcheck.php';

$check = function (string $what, array $r, string $code, $profile = null) {
  $v = diagVerdict($r);
  if ($v['code'] !== $code || $v['profile'] !== $profile) {
    throw new RuntimeException("$what: got {$v['code']}/" . var_export($v['profile'], true) . ", want $code/" . var_export($profile, true));
  }
};
$tcp = [['ip' => '203.0.113.5', 'ok' => true]];
$bad = ['ok' => false, 'refused' => false, 'profile' => 4, 'direct' => ['ok' => true, 'refused' => false]];
$refused = ['ok' => false, 'refused' => true, 'profile' => 4, 'direct' => ['ok' => false, 'refused' => true]];
$via = fn($http) => ['ok' => true, 'profile' => 7] + ($http === false ? [] : ['http' => $http]);
$open = ['ok' => true];
$closed = ['ok' => false, 'kind' => 'timeout'];
$check('HTTPS without the bypass, HTTP hangs', ['tcp' => $tcp, 'direct' => $open, 'via' => $via($bad)], 'http_fail', 4);
$check('HTTPS through the profile, HTTP hangs', ['tcp' => $tcp, 'direct' => $closed, 'via' => $via($bad)], 'http_fail', 4);
$check('stub page over HTTP past nfqws2, HTTP hangs', ['tcp' => $tcp, 'direct' => $closed, 'http' => ['isp_page' => true], 'via' => $via($bad)], 'http_fail', 4);
$check('refused on both ways', ['tcp' => $tcp, 'direct' => $open, 'via' => $via($refused)], 'ok', 7);
$check('refused only through the profile', ['tcp' => $tcp, 'direct' => $open, 'via' => $via(['direct' => ['ok' => true, 'refused' => false]] + $refused)], 'http_fail', 4);
$check('refused, a pick is running', ['tcp' => $tcp, 'direct' => $open, 'via' => $via(['direct' => null, 'busy' => true] + $refused)], 'ok', 7);
$check('refused, the request past nfqws2 failed', ['tcp' => $tcp, 'direct' => $open, 'via' => $via(['direct' => ['ok' => false, 'refused' => false, 'unknown' => true]] + $refused)], 'ok', 7);
$check('hangs, a pick is running', ['tcp' => $tcp, 'direct' => $open, 'via' => $via(['direct' => null, 'busy' => true] + $bad)], 'http_fail', 4);
$check('HTTP opens', ['tcp' => $tcp, 'direct' => $closed, 'via' => $via(['ok' => true, 'profile' => 4])], 'fixed', 7);
$check('HTTP not checked', ['tcp' => $tcp, 'direct' => $closed, 'via' => $via(null)], 'fixed', 7);
$check('an old page does not send it', ['tcp' => $tcp, 'direct' => $closed, 'via' => $via(false)], 'fixed', 7);
$check('HTTPS is broken too', ['tcp' => $tcp, 'direct' => $open, 'via' => ['ok' => false, 'profile' => 7, 'http' => $bad]], 'broken_by_nfqws', 7);
$check('tunnel first', ['dns' => ['status' => 'podkop'], 'tcp' => $tcp, 'via' => $via($bad)], 'podkop_ok', 7);
$check('DNS first', ['dns' => ['status' => 'fake'], 'tcp' => $tcp, 'via' => $via($bad)], 'dns_fake', 7);
$check('HTTP could not be checked', ['tcp' => $tcp, 'direct' => $open, 'via' => $via(['ok' => false, 'unknown' => true, 'profile' => 4])], 'ok', 7);

$res = function (string $what, array $want, ?int $code, int $errno, string $err = '', int $os = 0, string $body = '', string $redirect = '') {
  $r = httpResult('rutracker.org', $code, $errno, $err, $os, $body, $redirect);
  foreach ($want as $k => $v) {
    if ($r[$k] !== $v) {
      throw new RuntimeException("$what: $k is " . var_export($r[$k], true));
    }
  }
};
$res('redirect to HTTPS', ['ok' => true, 'isp_page' => false], 301, 0, '', 0, '', 'https://rutracker.org/');
$res('a long page is cut by us', ['ok' => true], 200, 23, '', 0, str_repeat('x', 9000));
$res('reset in the middle of the page', ['ok' => false, 'unknown' => false, 'reason' => 'ответ начался и оборвался'], 200, 56, '', 0, 'abc');
$res('truncated page', ['ok' => false, 'unknown' => false], 200, 18, '', 0, 'abc');
$res('blocked by law', ['ok' => false, 'isp_page' => true, 'unknown' => false], 451, 0);
$res('refused, x86 and arm', ['refused' => true], null, 7, 'Could not connect to server', 111);
$res('refused, MIPS', ['refused' => true], null, 7, 'Could not connect to server', 146);
$res('no route is not a refusal', ['refused' => false, 'unknown' => false], null, 7, 'Could not connect to server', 113);
$res('local port is taken', ['ok' => false, 'unknown' => true], null, 45, 'bind failed');

$blame = function (string $what, ?string $want, array $r, bool $seen = true) {
  $got = httpBlame($r + ['ok' => false, 'isp_page' => false, 'unknown' => false, 'running' => true, 'profile' => 4, 'direct' => ['ok' => true]], $seen);
  if ($got !== $want) {
    throw new RuntimeException("$what: got " . var_export($got, true));
  }
};
$blame('opens past nfqws2', 'profile', []);
$blame('closed past nfqws2 too', null, ['direct' => ['ok' => false]]);
$blame('nfqws2 is stopped', null, ['running' => false]);
$blame('the probe is not marked for the policy', null, [], false);
$blame('curl itself failed', null, ['unknown' => true]);
$blame('no profile', null, ['profile' => null]);
echo "ok: diagnosis verdict when HTTPS opens and HTTP does not\n";
