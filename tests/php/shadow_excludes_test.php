<?php
// A catch-all profile that excludes exactly the lists of a lower profile does not take its connections.
define('API_FILE', __FILE__);
const UI_CONF_DIR = __DIR__;
const CONF_DIR = __DIR__;
require __DIR__ . '/../../src/www/lib/conf.php';

$L = '/etc/nfqws2/lists/';
$all = fn(array $extra) => array_merge(['--name=all-https', '--filter-tcp=443,8443', "--hostlist-exclude={$L}exclude.list",
  "--ipset-exclude={$L}ipset_nc.list", '--payload=tls_client_hello', '--lua-desync=hostfakesplit'], $extra);
$learnArgs = ['--filter-tcp=443,80', '--filter-l7=http,tls', '--payload=tls_client_hello', '--lua-desync=learn:fails=2',
  '--payload=tls_client_hello', '--lua-desync=fake:blob=tls_clienthello:strategy=1'];
$byHost = array_merge($learnArgs, ["--hostlist={$L}user.list", "--hostlist={$L}cloudflare.list"]);
$byIp = array_merge($learnArgs, ["--hostlist-exclude={$L}exclude.list", "--ipset={$L}ipset_cf.list", "--ipset={$L}ipset_aws.list",
  '--ipset-ip=0.0.0.0', "--ipset-exclude={$L}ipset_exclude.list"]);
$state = function (array $top) use ($byHost, $byIp): array {
  $p = [buildProfile(1, $top), buildProfile(2, $byIp), buildProfile(3, $byHost)];
  analyzeShadowing($p);
  return [$p[1]['state'], $p[2]['state'], $p[1]['starved'], $p[2]['starved']];
};
$fail = function (string $why, array $got) {
  fwrite(STDERR, "FAIL: $why: " . json_encode($got, JSON_UNESCAPED_UNICODE) . "\n");
  exit(1);
};

$got = $state($all([]));
if ($got[0] !== 'partial' || $got[1] !== 'partial' || !$got[2] || !$got[3]) {
  $fail('without matching excludes the catch-all takes HTTPS from both', $got);
}

$got = $state($all(["--hostlist-exclude={$L}user.list", "--hostlist-exclude={$L}cloudflare.list",
  "--ipset-exclude={$L}ipset_cf.list", "--ipset-exclude={$L}ipset_aws.list"]));
if ($got[0] !== 'active' || $got[1] !== 'active') {
  $fail('excluding every list of a profile leaves its connections to it', $got);
}

$got = $state($all(["--hostlist-exclude={$L}user.list", "--ipset-exclude={$L}ipset_cf.list"]));
if ($got[0] !== 'partial' || $got[1] !== 'partial') {
  $fail('one list of two excluded still takes the other', $got);
}

$got = $state(array_merge($all(["--hostlist-exclude={$L}user.list", "--hostlist-exclude={$L}cloudflare.list"]), []));
if ($got[1] !== 'active' || $got[0] !== 'partial') {
  $fail('host lists excluded, ip lists not: only the host profile is free', $got);
}

$both = buildProfile(2, array_merge($learnArgs, ["--hostlist={$L}user.list", "--ipset={$L}ipset_cf.list"]));
$p = [buildProfile(1, $all(["--hostlist-exclude={$L}user.list"])), $both];
analyzeShadowing($p);
if ($p[1]['state'] !== 'partial') {
  $fail('a profile with host and ip lists is free only when both kinds are excluded', [$p[1]['state']]);
}

$auto = buildProfile(2, array_merge($learnArgs, ["--hostlist={$L}user.list", "--hostlist-auto={$L}auto.list"]));
$p = [buildProfile(1, $all(["--hostlist-exclude={$L}user.list"])), $auto];
analyzeShadowing($p);
if ($p[1]['state'] !== 'partial') {
  $fail('an autolist not excluded above is still taken', [$p[1]['state']]);
}

$p = [buildProfile(1, $all(["--hostlist-exclude={$L}user.list", "--ipset-exclude={$L}ipset_cf.list"])), $both];
analyzeShadowing($p);
if ($p[1]['state'] !== 'active') {
  $fail('host and ip lists both excluded leave the mixed profile free', [$p[1]['state']]);
}

$empty = buildProfile(2, array_merge($learnArgs, ["--hostlist={$L}user.list"]));
$empty['has_host_filter'] = false;
$empty['empty_hostlists'] = true;
$p = [buildProfile(1, $all(["--hostlist-exclude={$L}user.list"])), $empty];
analyzeShadowing($p);
if ($p[1]['state'] !== 'partial') {
  $fail('empty host lists mean no host filter: excluding them frees nothing', [$p[1]['state']]);
}

$dom = buildProfile(2, array_merge($learnArgs, ['--hostlist-domains=a.example,b.example']));
$p = [buildProfile(1, $all(['--hostlist-exclude-domains=a.example,b.example'])), $dom];
analyzeShadowing($p);
$q = [buildProfile(1, $all(['--hostlist-exclude-domains=a.example'])), $dom];
analyzeShadowing($q);
if ($p[1]['state'] !== 'active' || $q[1]['state'] !== 'partial') {
  $fail('domains are free only when every domain is excluded', [$p[1]['state'], $q[1]['state']]);
}

$ipOnly = buildProfile(2, array_merge($learnArgs, ['--ipset-ip=203.0.113.0/24']));
$p = [buildProfile(1, $all([])), $ipOnly];
analyzeShadowing($p);
$q = [buildProfile(1, $all(['--ipset-exclude-ip=203.0.113.0/24'])), $ipOnly];
analyzeShadowing($q);
if ($p[1]['state'] !== 'partial' || $q[1]['state'] !== 'active') {
  $fail('a real ipset-ip is free only when excluded above', [$p[1]['state'], $q[1]['state']]);
}

echo "ok shadow excludes\n";
