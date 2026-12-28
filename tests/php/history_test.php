<?php
// Read both ways under a memory limit smaller than the decoded log.
ini_set('memory_limit', '24M');
const REQUEST_BATCH = 'test';
define('API_FILE', __FILE__);
define('HIST_DIR', sys_get_temp_dir() . '/nfqws-ui-history-test-' . bin2hex(random_bytes(6)));
define('UI_CONF_DIR', HIST_DIR);
require __DIR__ . '/../../src/www/lib/snapshots.php';
require __DIR__ . '/../../src/www/lib/fixes.php';

mkdir(HIST_DIR, 0700, true);
$file = HIST_DIR . '/log.jsonl';
try {
  if (lastUndoable() !== null || initialVersions() !== null) {
    throw new RuntimeException('Unexpected history before the first change');
  }
  $f = fopen($file, 'w');
  for ($i = 1; $i <= 40000; $i++) {
    fwrite($f, json_encode(['id' => $i, 'ts' => $i, 'batch' => 'outside', 'file' => 'test.list', 'path' => '/test.list',
      'source' => 'вне интерфейса', 'note' => str_repeat('note ', 20), 'from' => (string)$i]) . "\n");
  }
  $row = ['ts' => 40001, 'file' => 'test.list', 'path' => '/test.list', 'source' => 'интерфейс', 'note' => '', 'from' => 'old'];
  fwrite($f, json_encode(['id' => 40001, 'batch' => 'keep'] + $row) . "\n");
  fwrite($f, json_encode(['id' => 40002, 'batch' => 'undone'] + $row) . "\n");
  fwrite($f, json_encode(['id' => 40003, 'batch' => 'undo', 'undo_of' => 'undone'] + $row));
  fclose($f);
  $expected = 40003;
  foreach (histLog(true) as $entry) {
    if ($entry['id'] !== $expected--) {
      throw new RuntimeException('Unexpected order when reading the log backwards');
    }
  }
  if ($expected !== 0 || lastUndoable()['batch'] !== 'keep' || versionsAt(30000) !== ['/test.list' => '30001']) {
    throw new RuntimeException('Missing entries or wrong rollback version');
  }
  // Older logs may lack the initial marker. Preserve the first version in that case.
  if (initialVersions()['at'] !== 0 || initialVersions()['versions'] !== ['/test.list' => '1']) {
    throw new RuntimeException('Missing initial version in a log without a start marker');
  }
  $long = str_repeat('я', 35000);
  $rows = [
    ['id' => 1, 'batch' => 'keep', 'note' => $long] + $row,
    ['id' => 2, 'batch' => 'other'] + $row,
    ['id' => 3, 'batch' => 'keep', 'source' => 'вне интерфейса'] + $row,
    ['id' => 4, 'batch' => 'keep'] + $row,
  ];
  file_put_contents($file, implode("\n\n", array_map(fn($e) => json_encode($e, JSON_UNESCAPED_UNICODE), $rows)) . "\n{bad json}\n");
  $undo = lastUndoable();
  if ($undo['events'] !== [$rows[0], $rows[3]] || $undo['note'] !== $long) {
    throw new RuntimeException('Wrong order or unrelated edits in the last batch');
  }
  $line = fn(string $id, int $ts, string $batch, array $more = []) => array_merge(['id' => $id, 'ts' => $ts, 'batch' => $batch, 'file' => 'a.list',
    'path' => '/a.list', 'source' => 'интерфейс', 'note' => '', 'from' => $id], $more);
  $mixed = [
    $line('a1', 100, 'one'), $line('a2', 300, 'one', ['path' => '/b.list']), $line('a3', 200, 'two'),
    ['ts' => 250, 'id' => 'a4', 'batch' => 'three/я', 'file' => 'c.list', 'path' => '/c.list', 'source' => 'интерфейс', 'note' => '', 'from' => 'a4'],
    $line('a5', 90, 'four', ['source' => 'вне интерфейса', 'note' => '"three/я"']),
    $line('a6', 210, 'three/я'),
  ];
  $kept = file_get_contents($file);
  file_put_contents($file, implode("\n", array_map(fn($e) => json_encode($e, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $mixed)) . "\n");
  if (versionsAt(200) !== ['/b.list' => 'a2', '/c.list' => 'a4', '/a.list' => 'a6'] || versionsAt(99)['/a.list'] !== 'a1' || versionsAt(300) !== []) {
    throw new RuntimeException('Wrong rollback versions with times out of order');
  }
  if (array_column(lastUndoable()['events'], 'id') !== ['a4', 'a6']) {
    throw new RuntimeException('Wrong events of the last batch');
  }
  file_put_contents($file, implode("\n", array_map(fn($e) => json_encode($e), array_slice($mixed, 0, 5))) . "\n"
    . json_encode($mixed[5], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n");
  if (array_column(lastUndoable()['events'], 'id') !== ['a4', 'a6']) {
    throw new RuntimeException('An escaped batch name is the same batch');
  }
  file_put_contents($file, $kept);
  $ids = [];
  foreach (histLog() as $entry) {
    if (!$ids) {
      $writer = fopen($file, 'a');
      histAppend($writer, ['file' => '*', 'note' => 'История изменений начата', 'ts' => 42]);
      fclose($writer);
    }
    $ids[] = $entry['id'];
  }
  if ($ids !== [1, 2, 3, 4] || initialVersions()['at'] !== 42) {
    throw new RuntimeException('An append must only appear on the next read');
  }
} finally {
  unlink($file);
  rmdir(HIST_DIR);
}
echo "ok: stream large history logs and find the rollback version\n";
