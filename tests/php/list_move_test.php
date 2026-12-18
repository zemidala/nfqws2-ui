<?php
// Simulate failure at either write and a concurrent edit after the first write.
define('API_FILE', __FILE__);
require __DIR__ . '/../../src/www/lib/lists.php';
function fail(string $msg, int $code = 400): void { throw new RuntimeException($msg, $code); }
function configWriteLock() { return $GLOBALS['lock'] ?? true; }
function normalizeText(string $text): string { return $text; }
function writeLocked(string $path, string $content, string $note, string $expected): bool
{
  if ($path === $GLOBALS['failed'] || md5_file($path) !== $expected) {
    return false;
  }
  file_put_contents($path, $content);
  if ($path === $GLOBALS['to'] && $GLOBALS['edited']) {
    file_put_contents($GLOBALS['edited'], 'manual');
  }
  return true;
}

$from = tempnam(sys_get_temp_dir(), 'nfquifrom');
$to = tempnam(sys_get_temp_dir(), 'nfquito');
try {
  $site = 'example.com';
  $cases = [
    // Failed write, external edit, expected source and destination.
    [$to, null, $site, ''],
    [$from, null, $site, $site],
    [null, $from, 'manual', $site],
    [null, $to, $site, 'manual'],
    [null, null, '', $site],
  ];
  foreach ($cases as [$failed, $edited, $source, $destination]) {
    file_put_contents($from, $site);
    file_put_contents($to, '');
    try {
      if (listMove($from, $to, [$site], false) !== 1 || $failed || $edited) {
        throw new LogicException('Unexpected success or count');
      }
    } catch (RuntimeException $e) {
      if ($e->getCode() !== 500 || (!$failed && !$edited)) {
        throw $e;
      }
    }
    if (file_get_contents($from) !== $source || file_get_contents($to) !== $destination) {
      throw new RuntimeException('Unexpected list contents after a move');
    }
  }
  $failed = $edited = null;
  file_put_contents($from, $site);
  file_put_contents($to, 'EXAMPLE.COM');
  if (listMove($from, $to, [$site, "bad\nline", 42], true) !== 1
    || file_get_contents($from) !== $site || file_get_contents($to) !== 'EXAMPLE.COM') {
    throw new RuntimeException('Copy changed the source or added an invalid or duplicate entry');
  }
  $lock = false;
  file_put_contents($from, $site);
  file_put_contents($to, '');
  if (listMove($from, $to, [$site], false) !== 1 || file_get_contents($from) !== '' || file_get_contents($to) !== $site) {
    throw new RuntimeException('A move must not depend on getting the lock');
  }
} finally {
  unlink($from);
  unlink($to);
}
echo "ok: list moves and copies respect write failures and later edits\n";
