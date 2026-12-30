<?php
// Server section: lists of sites and addresses.
// Loaded by api.php (see LIB there), never opened directly.
defined('API_FILE') || exit;

// ================= списки =================

function readListLines(string $path): array
{
  $src = is_file($path) ? $path : (is_file("$path.gz") ? "compress.zlib://$path.gz" : null);
  if ($src === null) {
    return [];
  }
  $out = [];
  foreach (@file($src, FILE_IGNORE_NEW_LINES) ?: [] as $l) {
    if (($e = listEntry($l)) !== null) {
      $out[] = $e;
    }
  }
  return $out;
}

// A list line as nfqws2 reads it (zapret2 nfq2/hostlist.c, ipset.c): «#», «;» or «/» first is a comment, and of the
// rest only the first word counts — «1.2.3.4 # office» is the address 1.2.3.4. null: nothing on the line for nfqws2
function listEntry(string $line): ?string
{
  $t = ltrim($line, " \t");
  if ($t === '' || strpbrk($t[0], "#;/\r") !== false) {
    return null;
  }
  return substr($t, 0, strcspn($t, " \t\r"));
}

// Вид списка по подключению: --ipset → ip, --hostlist → host. Профили передаёт listsInventory, иначе читаем сами
function listUse(?array $profiles = null): array
{
  static $use = null;
  if ($profiles !== null || $use === null) {
    $use = [];
    foreach ($profiles ?? currentProfiles() as $p) {
      foreach (['ipsets' => 'ip', 'ipset_excludes' => 'ip', 'hostlists' => 'host', 'hostlist_excludes' => 'host'] as $key => $kind) {
        foreach ($p[$key] as $path) {
          $use[$path] ??= $kind;
        }
      }
      if ($p['autolist']) {
        $use[$p['autolist']] ??= 'host';
      }
    }
  }
  return $use;
}

// Подключён ли список к профилю. Неподключённые не проверяются: в той же папке лежат и чужие списки
// (для XKeen и т. п.) со своим форматом — проверять их незачем, а большие ещё и читать долго
function listUsed(string $path): bool
{
  foreach (array_keys(listUse()) as $p) {
    if (basename($p) === basename($path)) {
      return true;
    }
  }
  return false;
}

// Вид списка: как его подключают профили; неподключённый — по содержимому (больше половины строк —
// адреса и подсети); пустой — по имени. $lines — записи, если они уже прочитаны или ещё не сохранены
function listKind(string $name, ?array $lines = null): string
{
  $use = listUse();
  if (isset($use[LISTS_DIR . "/$name"])) {
    return $use[LISTS_DIR . "/$name"];
  }
  if ($lines === null) {
    return listMeta(LISTS_DIR . "/$name")['kind'] ?? (str_starts_with($name, 'ipset') ? 'ip' : 'host');
  }
  return listContentKind($lines) ?? (str_starts_with($name, 'ipset') ? 'ip' : 'host');
}

function listContentKind(array $lines): ?string
{
  $lines = array_slice($lines, 0, 200);
  return $lines ? (count(array_filter($lines, 'validCidr')) * 2 > count($lines) ? 'ip' : 'host') : null;
}

// Число записей и вид по содержимому — из кеша, пока у файла те же время и размер: опись списков входит в каждое
// состояние, а читать все списки целиком (бывают и на сотню тысяч строк) на слабом роутере — сотни миллисекунд
function listMeta(string $path): array
{
  $real = is_file($path) ? $path : (is_file("$path.gz") ? "$path.gz" : null);
  if ($real === null) {
    return ['entries' => 0, 'kind' => null];
  }
  return cached('listmeta-' . md5($path), [$real], function () use ($path) {
    $lines = readListLines($path);
    return ['entries' => count($lines), 'kind' => listContentKind($lines)];
  });
}

function listsHaveEntries(array $paths): bool
{
  foreach ($paths as $path) {
    if (listMeta($path)['entries'] > 0) {
      return true;
    }
  }
  return false;
}

function listsInventory(array $profiles): array
{
  listUse($profiles);
  $usage = [];
  $roles = ['hostlists' => 'include', 'hostlist_excludes' => 'exclude', 'ipsets' => 'include', 'ipset_excludes' => 'exclude'];
  foreach ($profiles as $p) {
    foreach ($roles as $key => $role) {
      foreach ($p[$key] as $path) {
        $usage[$path][] = ['profile' => $p['index'], 'role' => $role];
      }
    }
    if ($p['autolist']) {
      $usage[$p['autolist']][] = ['profile' => $p['index'], 'role' => 'auto'];
    }
  }
  $paths = [];
  foreach (glob(LISTS_DIR . '/*') as $f) {
    if (is_file($f) && preg_match('/\.list(\.gz)?$/', $f)) {
      $paths[preg_replace('/\.gz$/', '', $f)] = true;
    }
  }
  foreach (array_keys($usage) as $path) {
    $paths[$path] = true;
  }
  $res = [];
  foreach (array_keys($paths) as $path) {
    $real = is_file($path) ? $path : (is_file("$path.gz") ? "$path.gz" : null);
    $name = basename($path);
    $res[] = [
      'name' => $name,
      'path' => $path,
      'kind' => listUse()[$path] ?? listKind($name),
      'exists' => $real !== null,
      'editable' => $real === $path && dirname($path) === LISTS_DIR,
      // стандартные списки nfqws2-keenetic не удаляются и не переименовываются: на них ссылается стандартный конфиг
      // (MODE_LIST, MODE_AUTO, NFQWS_ARGS_IPSET) — без файла nfqws2 после возврата к нему не запустится. Очистить можно
      'removable' => !in_array($name, PROTECTED_LISTS, true) && empty($usage[$path]), 'stock' => in_array($name, PROTECTED_LISTS, true),
      'entries' => $real ? listMeta($path)['entries'] : 0,
      'size' => $real ? filesize($real) : 0,
      'mtime' => $real ? filemtime($real) : null,
      'used' => $usage[$path] ?? [],
      'problems' => $real === $path && !empty($usage[$path]) ? listProblems($path) : ['error' => 0, 'warning' => 0, 'info' => 0],
    ];
  }
  usort($res, fn($a, $b) => [!$a['used'], $a['kind'] !== 'host', $a['name']] <=> [!$b['used'], $b['kind'] !== 'host', $b['name']]);
  return $res;
}

function listFind(string $q, int $cap = 5): array
{
  $h = strtolower(trim($q));
  $h = preg_replace(['#^[a-z][a-z0-9+.-]*://#', '#[/?\#].*$#', '#^\*\.#', '#^\^#'], '', $h);
  if (!str_contains($h, ':')) {
    $h = preg_replace('#:\d+$#', '', $h);
  }
  if ($h === '' || strlen($h) > 253) {
    return ['q' => $h, 'lists' => []];
  }
  $dom = (bool)preg_match('/^[a-z0-9-]+(\.[a-z0-9-]+)+$/', $h) && !preg_match('/^[\d.]+$/', $h);
  $parts = explode('.', $h);
  $tail = $dom ? implode('.', array_slice($parts, -2)) : $h;
  $out = [];
  foreach (listsInventory(currentProfiles()) as $l) {
    if (!$l['exists'] || $l['size'] > 8 * 1048576) {
      continue;
    }
    $real = is_file($l['path']) ? $l['path'] : "compress.zlib://{$l['path']}.gz";
    $text = @file_get_contents($real);
    if ($text === false || stripos($text, $tail) === false) {
      continue;
    }
    $hits = [];
    $total = 0;
    foreach (explode("\n", $text) as $line) {
      if (($e = listEntry($line)) === null) {
        continue;
      }
      $d = strtolower(ltrim($e, '^'));
      $k = $d === $h ? 0 : ($dom && $e[0] !== '^' && str_ends_with($h, ".$d") ? 1 : (str_contains($d, $h) ? 2 : -1));
      if ($k < 0) {
        continue;
      }
      $total++;
      $hits[] = ['entry' => $e, 'k' => $k] + ($k === 1 ? ['parent' => $d] : []);
    }
    if ($total) {
      usort($hits, fn($a, $b) => $a['k'] <=> $b['k']);
      $out[] = ['name' => $l['name'], 'total' => $total, 'full' => $hits[0]['k'] < 2, 'hits' => array_slice($hits, 0, $cap)];
    }
  }
  return ['q' => $h, 'domain' => $dom, 'lists' => $out];
}

function listCleanItems(array $items, bool $ip): array
{
  $clean = [];
  foreach ($items as $it) {
    if (!is_string($it)) {
      continue;
    }
    $it = $ip ? trim($it) : cleanHost($it);
    if ($it === '') {
      continue;
    }
    if ($ip ? !validCidr($it) : !validHost(ltrim($it, '^'))) {
      fail("Некорректная запись: $it");
    }
    $clean[$it] = true;
  }
  return array_map('strval', array_keys($clean));
}

function listKey(string $entry): string
{
  return strtolower(rtrim(trim($entry), '.'));
}

function listDropItems(array $lines, array $items): array
{
  $drop = array_flip(array_map('listKey', $items));
  $n = 0;
  foreach ($lines as $i => $l) {
    if (($e = listEntry($l)) !== null && isset($drop[listKey($e)])) {
      unset($lines[$i]);
      $n++;
    }
  }
  return [$lines, $n];
}

function listEdit(string $path, callable $edit, bool $create = false): int
{
  $lock = configWriteLock();
  for ($try = 0; $try < 3; $try++) {
    $missing = !is_file($path);
    if ($missing && !$create) {
      fail('Файл не найден', 404);
    }
    $old = $missing ? '' : @file_get_contents($path);
    if ($old === false) {
      fail('Не удалось прочитать список', 500);
    }
    $rev = $missing ? null : md5($old);
    $text = rtrim($old, "\n");
    unset($old);
    [$lines, $note, $changed] = $edit($text === '' ? [] : explode("\n", $text));
    if (!$changed || writeLocked($path, implode("\n", $lines), $note, $rev)) {
      return $changed;
    }
    unset($lines);
    if ($rev === null || @md5_file($path) === $rev) {
      break;
    }
  }
  fail('Не удалось записать ' . basename($path), 500);
}

// Keep both lists under the same lock. Only remove entries after the destination is saved.
function listMove(string $from, string $toPath, array $items, bool $copy): int
{
  if (!is_file($from) || !is_file($toPath)) {
    fail('Файл не найден', 404);
  }
  $from === $toPath && fail('Это тот же список');
  $lock = configWriteLock();
  // One selected item must not add extra lines.
  $items = array_values(array_filter($items, fn($x) => is_string($x) && !preg_match('/[\r\n]/', $x)));
  $want = array_flip(array_map(fn($x) => strtolower(trim($x)), $items));
  $toText = @file_get_contents($toPath);
  $fromText = $copy ? '' : @file_get_contents($from);
  if ($toText === false || $fromText === false) {
    fail('Не удалось прочитать список', 500);
  }
  $expected = md5($toText);
  $toText = rtrim($toText, "\n");
  $toLines = $toText === '' ? [] : explode("\n", $toText);
  $have = array_flip(array_map(fn($l) => strtolower(trim($l)), $toLines));
  foreach ($items as $it) {
    $key = strtolower(trim($it));
    if (!isset($have[$key])) {
      $toLines[] = trim($it);
      $have[$key] = true;
    }
  }
  $what = implode(', ', array_slice($items, 0, 5)) . (count($items) > 5 ? ' и ещё ' . (count($items) - 5) : '');
  $new = normalizeText(implode("\n", $toLines));
  unset($toText, $toLines, $have);
  if (!writeLocked($toPath, $new, ($copy ? 'скопировано из ' : 'перенесено из ') . basename($from) . ": $what", $expected)) {
    fail('Список назначения изменился или не удалось его записать', 500);
  }
  if (!$copy) {
    $fromLines = array_filter(explode("\n", rtrim($fromText, "\n")), fn($l) => !isset($want[strtolower(trim($l))]));
    if (@md5_file($toPath) !== md5($new)) {
      fail('Список назначения изменился. Исходный список оставлен без изменений.', 500);
    }
    if (!writeLocked($from, implode("\n", $fromLines), 'перенесено в ' . basename($toPath) . ": $what", md5($fromText))) {
      fail('Записи добавлены в новый список. Удалить их из исходного списка не удалось.', 500);
    }
  }
  return count($items);
}
