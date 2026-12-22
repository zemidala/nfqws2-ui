<?php
define('API_FILE', __FILE__);
define('UI_CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-offload-' . bin2hex(random_bytes(6)));
require __DIR__ . '/../../src/www/lib/offload.php';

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
echo "offload sync: ok\n";
