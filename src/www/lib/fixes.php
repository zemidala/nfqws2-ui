<?php
// Server section: fixes, undo, restart with a check and rollback, duplicates.
// Loaded by api.php (see LIB there), never opened directly.
defined('API_FILE') || exit;

// ================= исправления, отмена, перезапуск с проверкой, дубликаты =================

function iptPortsStr(array $ranges): string
{
  return implode(',', array_map(fn($x) => $x[0] === $x[1] ? (string)$x[0] : "$x[0]:$x[1]", $ranges));
}

function blobFiles(): array
{
  return array_values(array_map('basename', array_filter(glob(CONF_DIR . '/blobs/*') ?: [], 'is_file')));
}

// Точечная правка одного аргумента в тексте конфига: форматирование остального не трогаем.
// $new === null — удалить аргумент вместе с пробелами перед ним.
function editTokenInText(string $text, string $var, int $i, ?string $new): string
{
  $m = confVarMatch($text, $var);
  if (!$m || ($val = confQuotedValue($m[0])) === null) {
    fail("Переменная $var не найдена");
  }
  $base = $m[1] + 1;
  // «\» перед переводом строки — перенос, а не аргумент (см. tokens()); длина не меняется — смещения те же
  preg_match_all('/\S+/', preg_replace('/\\\\(?=[ \t]*\r?\n)/', ' ', $val), $tm, PREG_OFFSET_CAPTURE);
  if (!isset($tm[0][$i])) {
    fail('Замечание устарело — обновите страницу');
  }
  [$tok, $off] = $tm[0][$i];
  $start = $base + $off;
  $end = $start + strlen($tok);
  if ($new !== null) {
    return substr($text, 0, $start) . $new . substr($text, $end);
  }
  // удаляем вместе с пробелами/переводом строки перед аргументом (или после, если он первый)
  $ws = $start;
  while ($ws > $base && ctype_space_($text[$ws - 1])) {
    $ws--;
  }
  if ($ws === $base) {
    while ($end < strlen($text) && ctype_space_($text[$end])) {
      $end++;
    }
    return substr($text, 0, $start) . substr($text, $end);
  }
  return substr($text, 0, $ws) . substr($text, $end);
}

function ctype_space_(string $c): bool
{
  return $c === ' ' || $c === "\t" || $c === "\n" || $c === "\r";
}

// Дописывает аргумент в конец многострочной переменной, повторяя отступ её строк
function appendTokenInText(string $text, string $var, string $tok): string
{
  $m = confVarMatch($text, $var);
  if (!$m || ($val = confQuotedValue($m[0])) === null) {
    return confSetVar($text, $var, trim(($m[0] ?? '') . ' ' . $tok));
  }
  $indent = preg_match('/\n([ \t]*)\S[^\n]*$/', $val, $im) ? $im[1] : str_repeat(' ', strlen($var) + 2);
  $insert = trim($val) === '' ? $tok : "\n" . $indent . $tok;
  $pos = $m[1] + 1 + strlen(rtrim($val));
  return substr($text, 0, $pos) . $insert . substr($text, $pos);
}

// Применяет исправление замечания к тексту конфига и возвращает новый текст
function applyConfFix(array $x, ?string $choice): string
{
  $text = file_get_contents(CONF_FILE);
  $raw = confRawVars($text);
  $f = $x['fix'];
  if ($f['op'] === 'adapt') {
    return adaptConf($text)['text'];
  }
  if ($f['op'] === 'append') {
    return appendTokenInText($text, $f['var'], $f['tok']);
  }
  if ($f['op'] === 'set_var') {
    return confSetVar($text, $f['var'], $f['value']);
  }
  if ($f['op'] === 'remove_comments') {
    // все комментарии внутри кавычек; с конца, чтобы номера оставшихся токенов не сдвигались
    foreach (ARG_VARS as $v) {
      foreach (array_reverse(array_keys(commentTokens(confRawVars($text)[$v] ?? '')), false) as $k) {
        $text = editTokenInText($text, $v, $k, null);
      }
    }
    return $text;
  }
  if ($f['op'] === 'declare_blob') {
    if (!in_array((string)$choice, $f['choices'], true)) {
      fail('Выберите файл блоба');
    }
    return appendTokenInText($text, 'NFQWS_BASE_ARGS', "--blob={$f['name']}:@" . CONF_DIR . "/blobs/$choice");
  }
  $var = $x['var'];
  $toks = tokens($raw[$var] ?? '');
  $i = $x['tok'];
  if ($i === null || !isset($toks[$i])) {
    fail('Замечание устарело — обновите страницу');
  }
  $t = $toks[$i];
  switch ($f['op']) {
    case 'remove':
      return editTokenInText($text, $var, $i, null);
    case 'remove_comment':
      for ($k = 0; $k < $f['count']; $k++) {
        $text = editTokenInText($text, $var, $i, null);
      }
      return $text;
    case 'replace':
      return editTokenInText($text, $var, $i, $f['to']);
    case 'insert_after':
      $indent = tokenIndent($text, $var, $i);
      return editTokenInText($text, $var, $i, $t . ($indent === null ? ' ' : "\n$indent") . $f['tok']);
    case 'move':
      return appendTokenInText(editTokenInText($text, $var, $i, null), $f['to_var'], $t);
    case 'remove_param':
    case 'rename_param':
    case 'set_param':
    case 'add_param':
      [$name, $val] = array_pad(explode('=', $t, 2), 2, '');
      $parts = explode(':', $val);
      $fn = array_shift($parts);
      if ($f['op'] === 'set_param') {
        $parts = array_map(fn($p) => explode('=', $p, 2)[0] === $f['key'] ? "{$f['key']}={$f['value']}" : $p, $parts);
      } elseif ($f['op'] === 'remove_param') {
        $parts = array_values(array_filter($parts, fn($p) => explode('=', $p, 2)[0] !== $f['key']));
      } elseif ($f['op'] === 'rename_param') {
        $parts = array_map(fn($p) => explode('=', $p, 2)[0] === $f['key'] ? $f['to'] . substr($p, strlen($f['key'])) : $p, $parts);
      } else {
        $v = trim((string)$choice);
        if ($v === '' || ($f['choices'] && !in_array($v, $f['choices'], true)) || preg_match('/[\s:"`$\\\\]/', $v)) {
          fail('Выберите или введите значение');
        }
        array_unshift($parts, "{$f['key']}=$v");
      }
      return editTokenInText($text, $var, $i, $name . '=' . implode(':', array_merge([$fn], $parts)));
  }
  fail('Неизвестное исправление');
}

// ---------- отмена последнего действия ----------
// Все записи истории одного запроса имеют общий batch; отмена возвращает все затронутые файлы разом.

function lastUndoable(): ?array
{
  $undone = [];
  $batch = null;
  $events = [];
  $mark = null;
  $skip = function (string $line) use (&$mark): bool {
    return $mark !== null && !str_contains($line, $mark) && !str_contains($line, '\\u');
  };
  // An undo follows its batch in the log. Other requests can interleave with that batch.
  foreach (histLog(true, $skip) as $e) {
    if ($batch === null && !empty($e['undo_of'])) {
      $undone[$e['undo_of']] = true;
    }
    // historyScan('auto') can record external edits in the same request. Never undo those.
    if (($e['source'] ?? '') !== 'интерфейс' || empty($e['batch']) || empty($e['path']) || !empty($e['undo_of']) || isset($undone[$e['batch']])) {
      continue;
    }
    $batch ??= $e['batch'];
    $mark ??= json_encode($batch, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($e['batch'] === $batch) {
      $events[] = $e;
    }
  }
  if (!$events) {
    return null;
  }
  $events = array_reverse($events);
  return ['batch' => $batch, 'ts' => end($events)['ts'], 'events' => $events,
    'files' => array_values(array_unique(array_map(fn($e) => $e['file'], $events))),
    'note' => implode('; ', array_unique(array_filter(array_map(fn($e) => $e['note'], $events))))];
}

// Возвращает файлы к указанным версиям (hash; null — файла не было)
function restoreVersions(array $versions, string $note, ?string $undoOf = null): array
{
  $lock = configWriteLock();
  $versions = array_filter($versions, fn($path) => in_array(dirname($path), [CONF_DIR, LISTS_DIR], true), ARRAY_FILTER_USE_KEY);
  foreach ($versions as $path => $h) {
    if ($h !== null && (!is_file($path) || md5_file($path) !== $h) && (($c = histObjGet($h)) === null || md5($c) !== $h)) {
      throw new RuntimeException('Прежняя версия файла ' . basename($path) . ' пропала или повреждена. Ничего не изменено');
    }
  }
  unset($c);
  $changed = [];
  beforeChange($note);
  $GLOBALS['UNDO_OF'] = $undoOf;
  try {
    foreach ($versions as $path => $h) {
      if ($h === null ? !file_exists($path) : is_file($path) && md5_file($path) === $h) {
        continue;
      }
      $ok = $h === null ? @unlink($path) : ($c = histObjGet($h)) !== null && md5($c) === $h && putSafe($path, $c, true);
      unset($c);
      if (!$ok) {
        throw new RuntimeException('Не удалось вернуть файл ' . basename($path));
      }
      $changed[] = basename($path);
    }
  } finally {
    historyScan('интерфейс', $note);
    $GLOBALS['UNDO_OF'] = null;
  }
  return $changed;
}

// ---------- перезапуск с проверкой и автооткатом ----------

define('PENDING_FILE', UI_CONF_DIR . '/pending-restart.json');
define('CONFIRM_FILE', UI_CONF_DIR . '/confirmed.json');

// Момент последнего подтверждённого рабочего состояния: подтверждение пользователя или запуск nfqws2
function confirmPoint(): int
{
  $c = json_decode((string)@file_get_contents(CONFIRM_FILE), true);
  $pid = findPid();
  $start = $pid ? (processInfo($pid)['started'] ?? 0) : 0;
  return max((int)($c['ts'] ?? 0), (int)$start);
}

// Версии файлов на момент $T для всего, что менялось после него
function versionsAt(int $T): array
{
  $res = [];
  $skip = fn(string $line): bool => preg_match('/^\{"id":"\w+","ts":(\d+),/', $line, $m) && (int)$m[1] <= $T;
  foreach (histLog(false, $skip) as $e) {
    if (empty($e['path']) || $e['ts'] <= $T || array_key_exists($e['path'], $res)) {
      continue;
    }
    $res[$e['path']] = $e['from'];
  }
  return $res;
}

// То же для отката к рабочему состоянию, но без автосписков (--hostlist-auto): их пополняет сам nfqws2, и откат
// стирал бы сайты, которые он добавил после рабочего состояния
function rollbackVersions(int $T, ?array $profiles = null): array
{
  $auto = array_filter(array_map(fn($p) => $p['autolist'], $profiles ?? currentProfiles()));
  return array_diff_key(versionsAt($T), array_flip($auto));
}

// «Как при установке»: версии конфига и списков на момент, когда интерфейс начал вести историю (обычно — установка).
// Списки, созданные позже, не трогаем: конфиг перестанет на них ссылаться, а свои списки терять жалко.
// null — истории нет. at — время начала истории
function initialVersions(): ?array
{
  $T = null;
  foreach (histLog() as $e) {
    $T ??= (int)$e['ts'] - 1;
    if (($e['file'] ?? '') === '*' && ($e['note'] ?? '') === 'История изменений начата') {
      $T = (int)$e['ts'];
      break;
    }
  }
  if ($T === null) {
    return null;
  }
  $v = array_filter(versionsAt($T), fn($h, $path) => $h !== null && (!is_file($path) || md5_file($path) !== $h), ARRAY_FILTER_USE_BOTH);
  return ['at' => $T, 'versions' => $v];
}

function pendingGet(): ?array
{
  $file = PENDING_FILE;
  if (!file_exists($file)) {
    // An upgrade can leave an in-flight check in the previous version’s state file.
    $legacy = '/tmp/nfqws-ui-pending.json';
    $st = @lstat($legacy);
    if ($st && $st['uid'] === getmyuid() && ($st['mode'] & 0170022) === 0100000) {
      $file = $legacy;
    }
  }
  $p = json_decode((string)@file_get_contents($file), true);
  return is_array($p) ? $p : null;
}

function pendingSave(array $p): bool
{
  return putSafe(PENDING_FILE, json_encode($p, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
}

function pendingBoot(): string
{
  return trim((string)@file_get_contents('/proc/sys/kernel/random/boot_id'));
}

function pendingDue(array $p, int $grace, string $boot): bool
{
  return in_array($p['state'], ['checking', 'waiting'], true)
    && (($boot !== '' && !empty($p['boot']) && $p['boot'] !== $boot) || time() >= (int)$p['deadline'] + $grace);
}

function pendingLock(int $mode = LOCK_EX)
{
  @mkdir(UI_CONF_DIR, 0700, true);
  $l = @fopen(UI_CONF_DIR . '/.pending-restart.lock', 'ce');
  return $l && flock($l, $mode) ? $l : null;
}

function doRollback(array &$p, string $reason): void
{
  $p['reason'] = $reason;
  $p['rolled_files'] = [];
  unset($p['error']);
  try {
    $p['rolled_files'] = restoreVersions($p['versions'], 'откат к рабочему состоянию: ' . $reason);
    $before = findPid();
    [$rc] = serviceRun('restart');
    $pid = findPid();
    for ($i = 0; $rc === 0 && ($pid === null || $pid === $before) && $i < 6; $i++) {
      usleep(500000);
      $pid = findPid();
    }
    if ($rc !== 0 || $pid === null || $pid === $before) {
      throw new RuntimeException('После отката nfqws2 не запустился');
    }
    // The restored history entries are newer than the old confirmation point.
    @mkdir(UI_CONF_DIR, 0755, true);
    if (!putSafe(CONFIRM_FILE, json_encode(['ts' => time() + 1]))) {
      throw new RuntimeException('Не удалось записать рабочее состояние');
    }
    $p['state'] = 'rolled_back';
  } catch (RuntimeException $e) {
    $p['state'] = 'rollback_failed';
    $p['error'] = $e->getMessage();
  }
  $p['finished'] = time();
  pendingSave($p);
}

// Фоновый сторож: проверяет сайты после перезапуска и откатывает, если не подтвердили вовремя
function guardJob(): void
{
  $p = pendingGet();
  if (!$p || $p['state'] !== 'checking') {
    return;
  }
  $id = $p['id'];
  set_time_limit(1200);
  sleep(6);
  $p = pendingGet();
  if (!$p || $p['id'] !== $id || $p['state'] !== 'checking') {
    return;
  }
  $running = findPid() !== null;
  $checks = [];
  // проверка сайтов идёт десятки секунд: если за это время откатили или подтвердили, состояние уже не наше
  $ours = function () use ($p): bool {
    $cur = pendingGet();
    return $cur && ($cur['id'] ?? '') === $p['id'] && $cur['state'] === 'checking';
  };
  foreach (uiSettings()['monitor']['sites'] as $host) {
    if (!$ours()) {
      return;
    }
    $r = probe($host);
    $before = $p['before'][$host] ?? null;
    // до перезапуска открывался, а сейчас нет — перепроверяем: стратегия может срабатывать не каждый раз,
    // и одна неудача сразу после перезапуска ещё не значит, что изменение сломало сайт
    for ($k = 0; $before === 1 && !$r['ok'] && $k < 2 && $ours(); $k++) {
      sleep(3);
      $r = probe($host);
    }
    $checks[] = ['host' => $host, 'ok' => $r['ok'], 'ms' => $r['ms'], 'reason' => $r['reason'], 'was_ok' => $before, 'regressed' => $before === 1 && !$r['ok']];
  }
  $lock = pendingLock();
  if (!$lock || !$ours()) {
    return;
  }
  $p['checks'] = $checks;
  $p['running'] = $running;
  if (!$running) {
    doRollback($p, 'nfqws2 не запустился');
  } else {
    $p['state'] = 'waiting';
    pendingSave($p);
  }
  fclose($lock);
}

// The config survives reboot, but the timer does not. Recover on the first cron or UI check.
function pendingExpire(int $grace): void
{
  $p = pendingGet();
  $boot = pendingBoot();
  if (!$p || !pendingDue($p, $grace, $boot)) {
    return;
  }
  $lock = pendingLock(LOCK_EX | LOCK_NB);
  if (!$lock) {
    return;
  }
  $p = pendingGet();
  if ($p && pendingDue($p, $grace, $boot)) {
    $rebooted = $boot !== '' && !empty($p['boot']) && $p['boot'] !== $boot;
    doRollback($p, $rebooted ? 'роутер перезагрузился до подтверждения'
      : ($p['state'] === 'checking' ? 'проверка сайтов не завершилась' : 'изменения не подтверждены за отведённое время'));
  }
  fclose($lock);
}

// Состояние проверки для страницы — без списка версий и прежних итогов
function pendingView(): ?array
{
  $p = pendingGet();
  if (!$p) {
    return null;
  }
  $p['files'] = array_map('basename', array_keys($p['versions'] ?? []));
  unset($p['versions'], $p['before'], $p['boot']);
  return $p;
}

// ---------- дубликаты и конфликты между списками ----------

function dupScan(): array
{
  $inv = listsInventory(currentProfiles());
  $map = [];
  $meta = [];
  foreach ($inv as $l) {
    if ($l['kind'] !== 'host' || !$l['exists'] || $l['size'] > 2 * 1048576 || str_ends_with($l['path'], '.gz')) {
      continue;
    }
    $roles = array_values(array_unique(array_column($l['used'], 'role')));
    $meta[$l['name']] = ['used' => (bool)$l['used'], 'roles' => $roles];
    foreach (readListLines($l['path']) as $e) {
      $d = preg_replace('/^\*\.?/', '', ltrim(strtolower($e), '^'));
      $map[$d][$l['name']] = $e;
    }
  }
  $items = [];
  foreach ($map as $d => $where) {
    if (count($where) > 1) {
      $inc = $exc = false;
      foreach (array_keys($where) as $ln) {
        $inc = $inc || in_array('include', $meta[$ln]['roles'], true) || in_array('auto', $meta[$ln]['roles'], true);
        $exc = $exc || in_array('exclude', $meta[$ln]['roles'], true);
      }
      $usedN = count(array_filter(array_keys($where), fn($ln) => $meta[$ln]['used']));
      $items[] = ['domain' => $d, 'kind' => $inc && $exc ? 'conflict' : 'dup', 'where' => $where, 'used' => $usedN];
    }
    // покрыт родительским доменом из ДРУГОГО списка
    $parts = explode('.', $d);
    for ($k = 1; $k < count($parts) - 1; $k++) {
      $parent = implode('.', array_slice($parts, $k));
      if (isset($map[$parent])) {
        $other = array_diff_key($map[$parent], $where);
        if ($other) {
          $items[] = ['domain' => $d, 'kind' => 'covered', 'parent' => $parent, 'where' => $where, 'parent_in' => array_keys($other),
            'used' => count(array_filter(array_merge(array_keys($where), array_keys($other)), fn($ln) => $meta[$ln]['used']))];
        }
        break;
      }
    }
  }
  $rank = ['conflict' => 0, 'dup' => 1, 'covered' => 2];
  $idle = fn($x) => $x['kind'] !== 'conflict' && $x['used'] < 2;
  usort($items, fn($a, $b) => [$idle($a), $rank[$a['kind']], $a['domain']] <=> [$idle($b), $rank[$b['kind']], $b['domain']]);
  $counts = ['all' => ['conflict' => 0, 'dup' => 0, 'covered' => 0], 'lists' => []];
  foreach ($items as $x) {
    $counts['all'][$x['kind']]++;
    foreach (array_keys($x['where']) as $ln) {
      $counts['lists'][$ln][$x['kind']] = ($counts['lists'][$ln][$x['kind']] ?? 0) + 1;
    }
  }
  $counts['lists'] = (object)$counts['lists'];
  return ['items' => array_slice($items, 0, 1000), 'total' => count($items), 'counts' => $counts, 'lists' => $meta];
}
