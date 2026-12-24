<?php
define('API_FILE', __FILE__);
define('UI_CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-offload-' . bin2hex(random_bytes(6)));
require __DIR__ . '/../../src/www/lib/offload.php';
require __DIR__ . '/../../src/www/lib/snapshots.php';

function fail(string $msg): void { throw new RuntimeException($msg); }
function runTimeout(array $cmd, int $timeout): array
{
  global $rule, $reloads, $reject, $nftDown;
  if ($cmd[0] === 'fw4') {
    $reloads++;
    return [0, ''];
  }
  if (!empty($nftDown)) {
    return [1, ''];
  }
  $text = is_file($rule) ? file_get_contents($rule) : '';
  return [0, $reject === true || (is_int($reject) && str_contains($text, "packets < $reject ")) ? '' : $text];
}

function check(bool $ok, string $msg): void
{
  if (!$ok) {
    throw new RuntimeException($msg);
  }
}

$q = ' -m connbytes --connbytes 1:%d --connbytes-mode packets --connbytes-dir %s -j NFQUEUE --queue-num 300 --queue-bypass';
$udpPost = '-A nfqws_post -o eth1 -p udp -m multiport --dports 443' . sprintf($q, 6, 'original');
$tcpPost = fn(int $n) => '-A nfqws_post -o eth1 -p tcp -m multiport --dports 80,443' . sprintf($q, $n, 'original');
$tcpPre = fn(int $n) => '-A nfqws_pre -i eth1 -p tcp -m multiport --sports 80,443' . sprintf($q, $n, 'reply');
$noise = [
  '-A nfqws_post -o eth1 -p tcp -m multiport --dports 80,443 -m tcp --tcp-flags FIN FIN -j NFQUEUE --queue-num 300 --queue-bypass',
  '-A other_chain -p tcp -m connbytes --connbytes 1:500 --connbytes-mode packets -j NFQUEUE --queue-num 9',
  '-A nfqws_post -o eth1 -p tcp -m connbytes --connbytes 1:300 --connbytes-mode packets -j MARK --set-mark 1',
];
$now = array_merge([$udpPost, $tcpPost(64), $tcpPre(3)], $noise);
$old = array_merge([$udpPost, $tcpPost(15), $tcpPre(3)], $noise);

check(offloadQueued($now) === 64, 'Only NFQUEUE rules of the nfqws2 chains count');
check(offloadQueued([$tcpPost(15), $tcpPre(80)]) === 80, 'The reply chain counts too');
check(offloadRuleStale(offloadRuleText(16), $now) === 65, 'Raise the rule after nfqws2 queues 64 packets');
check(offloadRuleStale(offloadRuleText(65), $old) === 16, 'Lower the rule after nfqws2 goes back to 15');
check(offloadRuleStale(offloadRuleText(65), $now) === null, 'Leave a matching rule alone');
check(offloadRuleStale(offloadRuleText(65), []) === null, 'nfqws2 stopped: leave the rule alone');
check(offloadRuleStale(offloadRuleText(65), [$udpPost, $tcpPre(3)]) === null, 'Chains half built, no TCP queue yet: leave the rule alone');
check(offloadRuleStale(str_replace(OFFLOAD_TAG, 'someone else', offloadRuleText(16)), $now) === null, 'A rule without our comment is not ours');
check(offloadRuleStale('garbage ' . OFFLOAD_TAG, $now) === null, 'A rule the panel did not write must not be rewritten');
mkdir(UI_CONF_DIR, 0700, true);
$rule = UI_CONF_DIR . '/test.nft';
$reloads = 0;
$reject = false;
try {
  offloadInstall($rule, 16);
  touch($rule, 1000000000);
  touch(UI_CONF_DIR, 1000000000);
  offloadInstall($rule, 16);
  clearstatcache();
  check($reloads === 2 && filemtime($rule) === 1000000000 && filemtime(UI_CONF_DIR) === 1000000000,
    'Reload without replacing the same rule');
  offloadInstall($rule, 65);
  check(file_get_contents($rule) === offloadRuleText(65), 'Install a changed rule');
  $reject = true;
  foreach ([65, 16] as $n) {
    try {
      offloadInstall($rule, $n);
      throw new LogicException('A rejected rule looked successful');
    } catch (RuntimeException $e) {
      check(file_get_contents($rule) === offloadRuleText(65), 'Keep the previous rule on failure');
    }
  }
  $reject = 16;
  try {
    offloadInstall($rule, 16);
    throw new LogicException('A rejected rule looked successful');
  } catch (RuntimeException $e) {
    check(file_get_contents($rule) === offloadRuleText(65) && !str_contains($e->getMessage(), 'вернуть'),
      'The previous rule is back and placed: report only the rejection');
  }
  $reject = true;
  try {
    offloadInstall($rule, 16);
    throw new LogicException('A rejected rule looked successful');
  } catch (RuntimeException $e) {
    check(str_contains($e->getMessage(), 'не удалось вернуть'), 'The previous rule was put back but is not placed: say so');
  }
  unlink($rule);
  try {
    offloadInstall($rule, 16);
    throw new LogicException('A rejected new rule looked successful');
  } catch (RuntimeException $e) {
    check(!file_exists($rule), 'Remove a rejected new rule');
  }
  $nftDown = true;
  try {
    offloadInstall($rule, 16);
    throw new LogicException('A rule nft could not list looked successful');
  } catch (RuntimeException $e) {
    check(!file_exists($rule) && str_contains($e->getMessage(), 'не удалось вернуть'), 'nft failing after removal is not proof the rule is gone');
  }
  $nftDown = false;
} finally {
  @unlink($rule);
  rmdir(UI_CONF_DIR);
}
echo "offload sync: ok\n";
