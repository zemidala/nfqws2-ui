<?php
// When the nfqws2 release check asks GitHub again: php tests/php/nfqupdate_test.php
define('API_FILE', __FILE__);
const UI_CONF_DIR = __DIR__;
const ROOT = false;
require __DIR__ . '/../../src/www/lib/update.php';

$now = 1797531839;
$old = ['checked' => $now - 35631, 'latest' => '1.5.4'];
$cases = [
  ['a newer version installed than the saved latest', $old, '1.6.1', NFQ_CHECK_EVERY, true],
  ['the same version installed, saved answer is 10 h old', $old, '1.5.4', NFQ_CHECK_EVERY, true],
  ['the same version installed, saved answer is 1 h old', ['checked' => $now - 3600, 'latest' => '1.5.4'], '1.5.4', NFQ_CHECK_EVERY, false],
  ['newer installed, already rechecked for it', ['checked' => $now - 60, 'latest' => '1.5.4', 'cur' => '1.6.1'], '1.6.1', NFQ_CHECK_EVERY, false],
  ['dialog opened, answer older than an hour', ['checked' => $now - 3700, 'latest' => '1.5.4'], '1.5.4', NFQ_CHECK_FRESH, true],
  ['dialog opened, answer 20 min old', ['checked' => $now - 1200, 'latest' => '1.5.4'], '1.5.4', NFQ_CHECK_FRESH, false],
  ['last check failed 5 min ago', ['checked' => $now - 300, 'latest' => '1.5.4', 'error' => 'timeout'], '1.6.1', NFQ_CHECK_FRESH, false],
  ['last check failed 11 min ago', ['checked' => $now - 660, 'error' => 'timeout'], '1.5.4', NFQ_CHECK_EVERY, true],
  ['never checked', [], '1.5.4', NFQ_CHECK_EVERY, true],
  ['not a package', ['checked' => $now - 60, 'latest' => '1.6.1'], null, NFQ_CHECK_EVERY, false],
];
$fail = 0;
foreach ($cases as [$name, $d, $cur, $age, $want]) {
  $got = nfqCheckDue($d, $cur, $age, $now);
  if ($got !== $want) {
    echo "FAIL: $name: got " . var_export($got, true) . "\n";
    $fail++;
  }
}
echo $fail ? "$fail failed\n" : "ok\n";
exit($fail ? 1 : 0);
