<?php
define('API_FILE', __FILE__);
const UI_CONF_DIR = __DIR__;
const CONF_DIR = __DIR__;
require __DIR__ . '/../../src/www/lib/conf.php';
require __DIR__ . '/../../src/www/lib/tests.php';
require __DIR__ . '/../../src/www/lib/refine.php';

function check(bool $ok, string $what): void
{
  if (!$ok) {
    throw new RuntimeException($what);
  }
}

const HEAD = '--lua-desync=fake:blob=fake_default_tls';
const TLS = ['--filter-tcp=443', '--payload=tls_client_hello'];

$risky = [
  'tcp_seq=1', 'tcp_seq=10000', 'tcp_seq=+10000', 'tcp_seq=0000010000', 'tcp_seq=999999',
  'tcp_seq=10000:tcp_ts_up', 'tcp_seq=10000:tcp_ts=0', 'tcp_seq=10000:tcp_ts=600000', 'tcp_seq=10000:tcp_ack=0', 'tcp_seq=10000:tcp_ack=-1000',
  'tcp_seq=10000:tls_mod=rnd,dupsid:repeats=8', 'tcp_seq=10000:strategy=3',
  'tcp_seq=10000:tcp_flags_set=fin', 'tcp_seq=10000:tcp_flags_set=psh', 'tcp_seq=10000:tcp_flags_unset=psh',
  'tcp_seq=10000:fool=',
];
$safe = [
  'badsum', 'tcp_seq=-10000', 'tcp_seq=0', 'tcp_seq=1000000', 'tcp_seq=abc', 'tcp_seq=', 'tcp_seq',
  'tcp_seq=10000:badsum', 'badsum:tcp_seq=10000', 'tcp_seq=10000:tcp_md5', 'tcp_seq=10000:tcp_md5=0011',
  'tcp_seq=10000:ip_ttl=4', 'tcp_seq=10000:ip_autottl=-2,3-20', 'tcp_seq=10000:ip6_ttl=4', 'tcp_seq=10000:ip6_autottl=-2,3-20',
  'tcp_seq=10000:tcp_ts=-600000', 'tcp_seq=10000:tcp_ack=-66000', 'tcp_seq=10000:tcp_ack=5',
  'tcp_seq=10000:tcp_flags_unset=ACK', 'tcp_seq=10000:tcp_flags_unset=psh,ack',
  'tcp_seq=10000:tcp_flags_set=SYN', 'tcp_seq=10000:tcp_flags_set=psh,rst', 'tcp_seq=10000:fool=my_fool',
];
foreach ($risky as $p) {
  check(seqFakeRisk(HEAD . ":$p"), "$p must be reported");
}
foreach ($safe as $p) {
  check(!seqFakeRisk(HEAD . ":$p"), "$p must stay silent");
}
foreach (['fakedsplit', 'fakeddisorder', 'hostfakesplit', 'multisplit', 'fake_custom'] as $fn) {
  check(!seqFakeRisk("--lua-desync=$fn:pos=1:tcp_seq=10000"), "$fn is out of scope");
}
check(!seqFakeRisk('--payload=tls_client_hello'), 'only --lua-desync steps count');

$step = HEAD . ':tcp_seq=10000';
$place = function (array $e, array $raw): array {
  return array_map(fn($x) => $x[0] === null ? null : "$x[0]:$x[1]", seqFakeSteps($e['tokens'], stepPlaces($e, array_map(fn($x) => implode(' ', $x), $raw))));
};
$at = fn(array $toks): array => array_column(seqFakeSteps($toks, stepPlaces(['source' => 'A'], ['A' => implode(' ', $toks)])), 1);
check($at([...TLS, $step]) === [2], 'TLS profile');
check($at([$step]) === [0], 'a profile without filters takes TCP too');
check($at(['--filter-udp=443', $step]) === [], 'UDP profile without its own payload');
check($at(['--filter-tcp=443', '--filter-udp=443', $step]) === [2], 'TCP and UDP profile');
check($at(['--filter-l7=quic', $step]) === [], 'QUIC only by protocol');
check($at(['--filter-l7=tls,quic', $step]) === [1], 'TLS and QUIC by protocol');
check($at(['--payload=quic_initial', $step]) === [], 'QUIC payload');
check($at(['--payload=quic_initial', $step, '--payload=tls_client_hello', $step]) === [3], 'the same step repeated under another payload');
check($at([...TLS, "$step:payload=quic_initial"]) === [], 'payload of the step wins');
check($at(['--payload=quic_initial', "$step:payload=tls_client_hello"]) === [1], 'payload of the step wins over QUIC');
check($at(['--filter-l3=ipv4', "$step:ip6_ttl=4"]) === [1], 'an IPv6 TTL does nothing for IPv4');
check($at(['--filter-l3=ipv4', "$step:ip_ttl=4"]) === [], 'an IPv4 TTL works for IPv4');
check($at(['--filter-l3=ipv6', "$step:ip_ttl=4"]) === [1], 'an IPv4 TTL does nothing for IPv6');
check($at(['--filter-l3=ipv6', "$step:ip6_ttl=4"]) === [], 'an IPv6 TTL works for IPv6');
check($at([...TLS, $step, $step]) === [2, 3], 'two equal steps are two places');
check($at([...TLS, "$step:badsum", $step]) === [3], 'one spoiled fake does not cover the other');
check($at([...TLS, '--lua-desync=learn', "$step:strategy=1", "$step:badsum:strategy=2", "$step:strategy=3"]) === [3, 5], 'numbered steps');
$custom = fn(int $part, array $toks) => ['source' => 'C', 'part' => $part, 'tokens' => $toks];
check($place($custom(2, ['--name=b', ...TLS, $step]), ['C' => [...TLS, $step, '--new=b', ...TLS, $step]]) === ['C:6'], 'second profile of the variable');
check($place($custom(1, [...TLS, $step]), ['C' => [...TLS, '$FAKE', '--new', ...TLS, $step]]) === [null], 'never the same step of the next profile');
check($place($custom(2, [...TLS, $step]), ['C' => ['$X', '--new', '--filter-udp=443', $step]]) === [null], 'a variable with --new inside moves the borders');
$with = ['source' => 'A', 'with' => 'B', 'tokens' => [...TLS, $step, $step]];
check($place($with, ['A' => [...TLS, $step], 'B' => [$step]]) === ['A:2', 'B:0'], 'a step from the second variable of the profile');
check($place($with, ['A' => TLS, 'B' => ['$X']]) === [null, null], 'steps hidden in a variable have no place');
$mixed = ['source' => 'A', 'with' => 'B', 'tokens' => [...TLS, $step, '--payload=quic_initial', $step]];
check($place($mixed, ['A' => [...TLS, '$X'], 'B' => ['--payload=quic_initial', $step]]) === [null], 'never a safe step instead of the hidden one');
check($place($mixed, ['A' => [...TLS, $step], 'B' => ['--payload=quic_initial', $step]]) === ['A:2'], 'the risky one of two written steps');

$all = [...TLS, $step, "$step:strategy=2"];
foreach (seqFakeSteps($all, stepPlaces(['source' => 'A'], ['A' => implode(' ', $all)])) as [, $i, $t]) {
  $all[$i] = "$t:badsum";
}
check($at($all) === [], 'silent after the fix');

$stock = [...TLS, ...array_fill(0, 4, HEAD . ':repeats=8:tcp_ts=-600000:tcp_ts_up:tcp_seq=10000')];
check($at($stock) === [], 'stock steps');
foreach ([false, true] as $http) {
  foreach (['basic', 'full'] as $level) {
    $list = catalogCandidates($level, $http);
    check(count($list) > 50, 'catalogue is not empty');
    foreach ($list as $c) {
      check($at($c['steps']) === [], 'own candidate: ' . implode(' ', $c['steps']));
    }
  }
}
foreach (REFINE_FOOL as [$name, $keys]) {
  $p = implode(':', array_map(fn($k, $v) => $v === true ? $k : "$k=$v", array_keys($keys), $keys));
  check(!seqFakeRisk(HEAD . ":$p"), "refining: $name");
}
foreach ([...STD_TLS, ...STD_HTTP] as [$name, $steps]) {
  check($at($steps) === [], "own candidate: $name");
}
echo "fake seq: ok\n";
