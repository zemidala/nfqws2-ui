<?php
define('API_FILE', __FILE__);
require __DIR__ . '/../../src/www/lib/adapt.php';

$funcs = ['fake' => [
  'file' => 'zapret-antidpi.lua', 'args' => ['blob' => [], 'payload' => []],
  'file_keys' => [], 'std' => [], 'required' => ['blob'],
]];
$help = ['full' => true, 'payloads' => ['empty', 'unknown']];

foreach ([
  'empty' => [],
  '~empty' => [],
  '~empty,unknown' => [],
  '~typo' => ['~typo'],
  '~empty,typo' => ['typo'],
  'empty,~unknown' => ['~unknown'],
  '~~empty' => ['~~empty'],
  '~' => ['~'],
] as $payload => $invalid) {
  $issues = [];
  lintDesync('NFQWS_ARGS', 0, "fake:blob=0x00:payload=$payload", $funcs, ['std' => []],
    ['zapret-antidpi.lua' => true], [], $help, function ($var, $i, $level, $msg) use (&$issues) {
      $issues[] = [$level, $msg];
    });
  if ($issues !== array_map(fn($p) => ['error', "Неизвестный тип payload «{$p}»"], $invalid)) {
    throw new RuntimeException("payload=$payload: " . json_encode($issues, JSON_UNESCAPED_UNICODE));
  }
}
echo "ok: Lua payload filters\n";
