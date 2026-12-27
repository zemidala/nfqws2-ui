<?php
// The state, compressed versions and journal should agree after an interrupted scan.
const API_FILE = __FILE__, REQUEST_BATCH = 'test';
define('CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-history-' . bin2hex(random_bytes(6)));
define('UI_CONF_DIR', CONF_DIR);
define('CONF_FILE', CONF_DIR . '/nfqws2.conf');
define('LISTS_DIR', CONF_DIR . '/lists');
define('HIST_DIR', CONF_DIR . '/.history');
require __DIR__ . '/../../src/www/lib/snapshots.php';

mkdir(LISTS_DIR, 0700, true);
$log = HIST_DIR . '/log.jsonl';
$index = HIST_DIR . '/state.json';
$list = LISTS_DIR . '/user.list';
try {
  file_put_contents(CONF_FILE, "TCP_PORTS=443\n");
  file_put_contents($list, 'a');
  historyScan('auto');
  $first = file_get_contents($index);
  $start = filesize($log);
  $obj = HIST_DIR . '/obj/' . md5('a') . '.gz';
  foreach (['short', gzencode('wrong')] as $bad) {
    file_put_contents($obj, $bad);
    if (histObjGet(md5('a')) !== null || historyScan('auto') || histObjGet(md5('a')) !== 'a') {
      throw new RuntimeException('Repair a damaged current object without a new event');
    }
  }
  file_put_contents($list, 'b');
  file_put_contents($index, '{"bad":');
  historyScan('auto');
  if (histState() !== [CONF_FILE => md5_file(CONF_FILE), $list => md5('b')] || count(file($log)) !== 1) {
    throw new RuntimeException('A broken index is rebuilt without restarting history');
  }
  file_put_contents($index, $first);
  rename($log, "$log.old");
  mkdir($log);
  historyScan('auto');
  rmdir($log);
  rename("$log.old", $log);
  if (file_get_contents($index) !== $first || historyScan('auto') !== 1) {
    throw new RuntimeException('Advance only after the log is writable again');
  }
  // Simulate exit after a complete append but before rename, followed by another real edit.
  rename($index, HIST_DIR . "/.state-$start-1");
  file_put_contents($index, $first);
  file_put_contents($list, 'a');
  if (historyScan('auto') !== 1 || historyScan('auto') !== 0 || file_get_contents($index) !== $first
    || array_column(iterator_to_array(histLog()), 'to') !== [null, md5('b'), md5('a')]) {
    throw new RuntimeException('Recover the completed batch once, preserving A to B to A');
  }
  // Simulate exit in the second line of a two-file batch.
  $start = filesize($log);
  file_put_contents(CONF_FILE, "TCP_PORTS=80\n");
  file_put_contents($list, 'c');
  file_put_contents(HIST_DIR . "/.state-$start-2", json_encode([CONF_FILE => md5_file(CONF_FILE), $list => md5('c')]));
  file_put_contents($log, json_encode(['file' => 'user.list', 'path' => $list, 'from' => md5('a'), 'to' => md5('c')]) . "\n{\"file\":", FILE_APPEND);
  if (historyScan('auto') !== 1 || count(file($log)) !== 5 || count(iterator_to_array(histLog())) !== 5
    || histObjGet(histState()[$list]) !== 'c') {
    throw new RuntimeException('Keep the recorded half of a batch and add the other half');
  }
  file_put_contents($index, "\0\0");
  file_put_contents($list, 'd');
  if (historyScan('auto') !== 1 || histState()[$list] !== md5('d') || historyScan('auto') !== 0) {
    throw new RuntimeException('Rebuild the index from the log and record the edit');
  }
  $last = array_slice(iterator_to_array(histLog(), false), -1)[0];
  if ($last['from'] !== md5('c') || $last['to'] !== md5('d')) {
    throw new RuntimeException('The edit continues from the last version in the log');
  }
  $size = filesize($log);
  $junk = [["/.state-" . ($size + 100) . "-1"], ["/.state-$size-1", "/.state-$size-2"], ["/.state-0-1"], ["/.state-x-y"]];
  foreach ($junk as $k => $names) {
    foreach ($names as $name) {
      file_put_contents(HIST_DIR . $name, '{}');
    }
    file_put_contents($list, "junk $k");
    if (historyScan('auto') !== 1 || glob(HIST_DIR . '/.state-*')) {
      throw new RuntimeException("History stopped by a leftover, case $k");
    }
  }
  $events = file($log);
  file_put_contents(HIST_DIR . '/.state-0-' . (count($events) + 1), '{}');
  if (historyScan('auto') !== 0 || file($log) !== $events || glob(HIST_DIR . '/.state-*')) {
    throw new RuntimeException('A leftover emptied the log');
  }
  file_put_contents(HIST_DIR . '/.state-0-' . count($events), '{}');
  if (historyScan('auto') !== 0 || file($log) !== $events || !histState()) {
    throw new RuntimeException('A wrong index replaced a good one');
  }
  file_put_contents($index, '{"bad":');
  file_put_contents(HIST_DIR . '/.state-1-1', "\0");
  file_put_contents($list, 'both');
  if (historyScan('auto') !== 1 || count(file($log)) !== count($events) + 1 || histState()[$list] !== md5('both')) {
    throw new RuntimeException('History began anew though the log is whole');
  }
  $before = file_get_contents($index);
  file_put_contents($list, 'once');
  historyScan('auto');
  $events = file($log);
  file_put_contents($index, $before);
  file_put_contents(HIST_DIR . '/.state-' . strlen(implode('', array_slice($events, 0, -1))) . '-1', "\0\0");
  if (historyScan('auto') !== 0 || file($log) !== $events || histState()[$list] !== md5('once')) {
    throw new RuntimeException('A finished event was recorded twice');
  }
  unlink($index);
  file_put_contents($list, 'anew');
  historyScan('auto');
  file_put_contents($index, "\0");
  if (historyScan('auto') !== 0 || histState()[$list] !== md5('anew')) {
    throw new RuntimeException('Events before a restart of history are not its state');
  }
  $big = function (string $end) {
    for ($s = '', $i = 0; $i < 265000; $i++) {
      $s .= base_convert((string)$i, 10, 36) . $end . "\n";
    }
    return $s;
  };
  [$old, $new] = [$big('.de'), $big('.fr')];
  ini_set('memory_limit', '64M');
  foreach ([1, 2] as $_) {
    $d = lineDelta($old, $new);
    if ($d['n_added'] !== 265000 || $d['n_removed'] !== 265000 || count($d['added']) !== 20 || count($d['removed']) !== 20) {
      throw new RuntimeException('Compare two big lists, and once more');
    }
  }
  $d = lineDelta("a\nb\n\n1\na\n", " a\nc\n2\n");
  if (array_values($d) !== [['c', '2'], ['b', '1', 'a'], 2, 3] || lineDelta($new, $new)['n_added'] !== 0) {
    throw new RuntimeException('Compare the lines of two lists');
  }
  unset($old, $new);
  $other = LISTS_DIR . '/other.list';
  file_put_contents($other, 'x');
  historyScan('auto');
  file_put_contents($other, 'stuck');
  file_put_contents($list, 'goes on');
  mkdir(HIST_DIR . '/obj/' . md5('stuck') . '.gz');
  $n = count(file($log));
  if (historyScan('auto') !== 1 || histState()[$other] !== md5('x') || count(file($log)) !== $n + 1) {
    throw new RuntimeException('A version that cannot be stored stopped the other files');
  }
  rmdir(HIST_DIR . '/obj/' . md5('stuck') . '.gz');
  if (historyScan('auto') !== 1 || histState()[$other] !== md5('stuck')) {
    throw new RuntimeException('The skipped version is recorded later');
  }
  rename($log, "$log.old");
  file_put_contents(HIST_DIR . '/.state-5-1', '{}');
  file_put_contents($list, 'no log');
  if (historyScan('auto') !== 1) {
    throw new RuntimeException('History stopped by a missing log');
  }
} finally {
  foreach ([HIST_DIR . '/obj', HIST_DIR, LISTS_DIR, CONF_DIR] as $dir) {
    foreach (glob("$dir/*") as $path) {
      @unlink($path);
    }
    foreach (glob("$dir/.state-*") as $path) {
      @unlink($path);
    }
    @rmdir($dir);
  }
}
echo "ok: recover complete and interrupted history batches\n";
