<?php
// Server section: snapshots, copies on a NAS, change history.
// Loaded by api.php (see LIB there), never opened directly.
defined('API_FILE') || exit;

// ================= сохранность: снимки и история изменений =================
//
// Снимок — tar.gz с конфигом, списками, блобами и настройками интерфейса; делается перед каждым
// изменением через интерфейс (если с прошлого снимка что-то поменялось) и раз в сутки по cron.
// История — журнал изменений отдельных файлов с их версиями (сжатыми), включая правки вне интерфейса:
// их находит сканирование по cron и при каждом открытии интерфейса.

function uiSettingsDefaults(): array
{
  return [
    // remote — копии снимков на другом устройстве (NAS) по ssh; keep_local — сколько последних оставлять на роутере
    'snapshots' => ['max_count' => 50, 'max_days' => 30, 'remote' => ['enabled' => false, 'host' => '', 'port' => 22, 'user' => '', 'dir' => '', 'keep_local' => 5]],
    'monitor' => ['enabled' => true, 'interval' => 30, 'persistent' => false, 'sites' => ['rutracker.org', 'youtube.com', 'discord.com', 'x.com']],
    // via — каким путём слать в Telegram: '' — как обычно, iface — через интерфейс (туннель), proxy — через прокси
    'notify' => ['tg_token' => '', 'tg_chat' => '', 'via' => '', 'iface' => '', 'proxy' => ''],
    'learn_persistent' => true,
    'auto' => ['enabled' => false, 'apply' => false, 'fails' => 2, 'pause' => 12],
    'session' => 604800,   // сколько не выходить из интерфейса без действий, секунды: см. SESSION_LIVES
    'restart_check' => true,   // «Перезапустить» checks the sites and rolls back on failure; off — a plain restart
    'provider' => '',
    'provider_asn' => 0,   // номер AS провайдера: по нему берутся стратегии сообщества
    'seen' => null,        // метки «новое»: см. seenInfo()
    'asn' => [],
    'subs' => [],
    'lint_hide' => [],     // config notes hidden by «don't show»: key => text, see lintMark()
    'problems_hide' => [],
    'list_order' => [],
    'dns_own' => [],       // own DNS servers for the DNS page: an address, a DoT name or a DoH link, see dnsOwnParse()
    'dns_only' => false,   // check only the own servers, without the public ones (see dnsOnly())
    // sharing strategies through the relay (lib/share.php): auto — «help the base» daily, name — the signature in
    // the base, id — this installation's random number (never leaves the relay), me — its public hash for the counter
    'share' => ['auto' => false, 'name' => '', 'id' => '', 'me' => ''],
  ];
}

// A missing file is a new installation. An unreadable or broken one must survive automatic saves.
function storedUiSettings(&$raw = null): ?array
{
  $raw = @file_get_contents(UI_SETTINGS);
  if ($raw === false && !file_exists(UI_SETTINGS)) {
    return [];
  }
  $s = json_decode((string)$raw, true);
  return is_array($s) && settingsFit($s, uiSettingsDefaults()) ? $s : null;
}

// A list in place of a value, or a value in place of a list, is damage too.
function settingsFit(array $s, array $defaults): bool
{
  foreach ($defaults as $k => $d) {
    if (isset($s[$k], $d) && (is_array($s[$k]) !== is_array($d) || (is_array($d) && !settingsFit($s[$k], $d)))) {
      return false;
    }
  }
  return true;
}

function uiSettings(?bool &$unreadable = null): array
{
  $defaults = uiSettingsDefaults();
  $s = storedUiSettings();
  $unreadable = $s === null;
  if ($unreadable) {
    return $defaults;
  }
  $r = array_replace_recursive($defaults, $s);
  // списки берём целиком, иначе слияние по индексам вернёт «хвост» значений по умолчанию
  if (isset($s['monitor']['sites'])) {
    $r['monitor']['sites'] = array_values($s['monitor']['sites']);
  }
  if (isset($s['subs'])) {
    $r['subs'] = array_values($s['subs']);
  }
  if (isset($s['asn'])) {
    $r['asn'] = array_values($s['asn']);
  }
  if (isset($s['dns_own'])) {
    $r['dns_own'] = array_values($s['dns_own']);
  }
  if (isset($s['list_order'])) {
    $r['list_order'] = array_values($s['list_order']);
  }
  return $r;
}

// Метки «новое» у новых функций интерфейса (список функций — FEATURES в js/core/shell.js):
// since — версия, с которой человек начал пользоваться интерфейсом (метки — только у того, что новее),
// open — что из нового уже открыто, told — о какой версии уже показано сообщение «Обновлено до…».
// Хранится на роутере: открыл новое с телефона — метка пропала и на компьютере.
function seenInfo(?bool &$unreadable = null): array
{
  $s = uiSettings($unreadable);
  if ($unreadable) {
    return ['since' => UI_VERSION, 'open' => [], 'told' => UI_VERSION];
  }
  if (!is_array($s['seen'])) {
    // меток ещё не было. Если интерфейсом уже пользовались (эти файлы появляются за первые минуты работы) —
    // это обновление с версии без меток, 1.8.0 или раньше; иначе — новая установка, и новым ничего не считается
    $used = array_filter(['settings.json', 'update.json', 'monitor.json', 'picks.json'], fn($f) => is_file(UI_CONF_DIR . "/$f"));
    $s['seen'] = ['since' => $used ? '1.8.0' : UI_VERSION, 'open' => [], 'told' => $used ? '' : UI_VERSION];
    saveUiSettings($s);
  }
  return $s['seen'] + ['since' => UI_VERSION, 'open' => [], 'told' => ''];
}

// Запись, которая переживает отключение питания: данные сбрасываются на диск до того, как новый файл встанет на место
// старого. Без этого после обрыва на месте файла оказывается пустой или обрезанный (так потерялась история подборов).
function putSynced(string $file, string $data): bool
{
  $h = @fopen($file, 'w');
  if (!$h) {
    return false;
  }
  $ok = @fwrite($h, $data) === strlen($data) && @fflush($h)
    && (!function_exists('fsync') || @fsync($h));
  fclose($h);
  return $ok;
}

// A temporary file of its own for every write: cron and a page request saving the same file at once would otherwise
// share one, and one could rename the other's half-written copy into place (settings.json — the token, the sites)
function putSafe(string $path, string $data, bool $preserve = false): bool
{
  // what a write cut off by a power loss left behind (older than a minute: a write going on now is not touched)
  foreach (glob("$path.tmp*") ?: [] as $old) {
    if (time() - (int)@filemtime($old) > 60) {
      @unlink($old);
    }
  }
  $tmp = "$path.tmp" . getmypid() . bin2hex(random_bytes(3));
  if (putSynced($tmp, $data)
    && (!$preserve || !is_file($path) || (@chown($tmp, fileowner($path)) && @chgrp($tmp, filegroup($path)) && @chmod($tmp, fileperms($path) & 0777)))
    && @rename($tmp, $path)) {
    return true;
  }
  @unlink($tmp);
  return false;
}

// Release metadata includes package checksums. Only use the panel's private cache directory.
function checkCacheDir(): bool
{
  $st = @lstat(CACHE_DIR);
  return $st && ($st['mode'] & 0170777) === 0040700 && $st['uid'] === getmyuid();
}

function checkCache(string $name): array
{
  if (!checkCacheDir()) {
    return [];
  }
  $d = json_decode((string)@file_get_contents(CACHE_DIR . "/$name.json"), true);
  return is_array($d) ? $d : [];
}

function saveCheckCache(string $name, array $data): bool
{
  @mkdir(CACHE_DIR, 0700, true);
  $json = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  return $json !== false && checkCacheDir() && putSafe(CACHE_DIR . "/$name.json", $json);
}

// Until the first new result of this kind, show the one saved before the upgrade.
function testLastResult(string $name): ?array
{
  $cached = checkCache($name);
  if ($cached) {
    return $cached;
  }
  $old = json_decode((string)@file_get_contents(UI_CONF_DIR . "/$name.json"), true);
  return is_array($old) ? $old : null;
}

// Merge check results only for display. Other settings saves must never copy them back to disk.
// An empty batch drops removed subscriptions. A new URL must not inherit the previous result.
function listChecks(string $kind, array $items, ?array $results = null): array
{
  $fields = ['last' => null, 'error' => null];
  if ($kind === 'subs') {
    $fields += ['count' => null, 'status' => null, 'changed' => null];
  }
  $cache = checkCache($kind);
  $keep = [];
  foreach ($items as $i => $item) {
    $list = $item['list'];
    $key = $kind === 'subs' ? md5($list . "\n" . $item['url']) : $list;
    $row = $results[$list] ?? null;
    if ($row && ($row['url'] ?? null) === ($item['url'] ?? null)) {
      $cache[$key] = $row;
    }
    if (isset($cache[$key]) && is_array($cache[$key])) {
      $keep[$key] = array_intersect_key($cache[$key], $fields);
    }
    $items[$i] = ($keep[$key] ?? []) + $fields + $item;
  }
  if ($results !== null) {
    saveCheckCache($kind, $keep);
  }
  return $items;
}

function saveUiSettings(array $s): bool
{
  @mkdir(UI_CONF_DIR, 0755, true);
  $json = json_encode($s, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
  return $json !== false && storedUiSettings($old) !== null && ($old === $json || putSafe(UI_SETTINGS, $json));
}

// For a change made by a person: a switch must not look saved when it is not.
function keepUiSettings(array $s): void
{
  if (!saveUiSettings($s)) {
    fail(storedUiSettings() === null ? 'Настройки не сохранены: файл settings.json повреждён или не читается. Восстановите его из копии.'
      : 'Не удалось сохранить настройки: проверьте свободное место на роутере', 500);
  }
}

// Файлы, версии которых ведёт история: конфиг и списки (кроме огромных)
function trackedFiles(): array
{
  $r = [CONF_FILE];
  foreach (glob(LISTS_DIR . '/*.list') as $f) {
    if (is_file($f) && filesize($f) <= 2 * 1048576) {
      $r[] = $f;
    }
  }
  return $r;
}

function snapIndex(): array
{
  $i = json_decode((string)@file_get_contents(SNAP_DIR . '/index.json'), true);
  return is_array($i) ? $i : [];
}

function snapSaveIndex(array $idx): bool
{
  return putSafe(SNAP_DIR . '/index.json', json_encode(array_values($idx), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
}

function snapPin(string $id, bool $pin): void
{
  $lock = snapLock();
  if (!$lock) {
    fail('Не удалось открыть список снимков', 500);
  }
  try {
    $idx = snapIndex();
    foreach ($idx as $i => $e) {
      if ($e['id'] === $id && ($e['local'] ?? true)) {
        if ((bool)($e['pinned'] ?? false) !== $pin) {
          $idx[$i]['pinned'] = $pin;
          if (!snapSaveIndex($idx)) {
            fail('Не удалось записать список снимков', 500);
          }
        }
        return;
      }
    }
    fail('Снимка больше нет на роутере', 404);
  } finally {
    fclose($lock);
  }
}

function snapFileOf(string $id): string
{
  if (!preg_match('/^\d{8}-\d{6}(-\d+)?$/', $id)) {
    fail('Нет такого снимка', 404);
  }
  return SNAP_DIR . "/$id.tar.gz";
}

const SNAP_HASH_VERSION = 2;
const SNAP_DIFF_MAX = 2 * 1048576;

function snapConfigPaths(): array
{
  return [UI_SETTINGS, UI_CONF_DIR . '/web.json', UI_CONF_DIR . '/https.crt', UI_CONF_DIR . '/https.key'];
}

// Preserve the raw file hashes for older indexes and readers. Badge views alone need no new archive.
function snapHashes(?string &$settingsHash = null): array
{
  $settingsHash = null;
  $h = [];
  $paths = array_merge([CONF_FILE], glob(LISTS_DIR . '/*') ?: [], glob(CONF_DIR . '/blobs/*') ?: [], snapConfigPaths());
  foreach ($paths as $f) {
    if (is_file($f) && !is_link($f) && !str_contains($f, '.restore-ui-') && !str_contains($f, '.tmp')) {
      if ($f === UI_SETTINGS && ($raw = @file_get_contents($f)) !== false) {
        $h[substr($f, 1)] = md5($raw);
        $settings = json_decode($raw);
        if (is_object($settings)) {
          unset($settings->seen);
          $settingsHash = md5(json_encode($settings));
        }
      } else {
        $h[substr($f, 1)] = md5_file($f);
      }
    }
  }
  ksort($h);
  return $h;
}

function snapDiff(array $entry, array $cur, ?string $settingsHash = null): ?array
{
  if (!isset($entry['files'])) {
    return null;
  }
  $files = $entry['files'];
  if ($settingsHash !== null && ($entry['settings_hash'] ?? null) === $settingsHash) {
    $key = substr(UI_SETTINGS, 1);
    unset($files[$key], $cur[$key]);
  }
  $full = ($entry['hash_version'] ?? 0) === SNAP_HASH_VERSION;
  $names = $full ? array_unique(array_merge(array_keys($files), array_keys($cur))) : array_keys($files);
  $diff = [];
  foreach ($names as $f) {
    if (($files[$f] ?? null) !== ($cur[$f] ?? null)) {
      $diff[] = $f;
    }
  }
  // A legacy index can confirm only the differences it recorded.
  return $full || $diff ? $diff : null;
}

function snapPaths(): array
{
  // пути от корня, как на диске: в Entware (Keenetic) — opt/etc/…
  $p = [substr(CONF_FILE, 1), substr(LISTS_DIR, 1), substr(CONF_DIR, 1) . '/blobs'];
  // Keep runtime state with the router that created it.
  foreach (snapConfigPaths() as $f) {
    if (is_file($f) && !is_link($f)) {
      $p[] = substr($f, 1);
    }
  }
  return array_values(array_filter($p, fn($x) => file_exists('/' . $x)));
}

// Создаёт снимок. $ifChanged — не создавать, если с прошлого снимка ничего не поменялось
function snapshotCreate(string $reason, bool $ifChanged = true, string $note = ''): ?array
{
  $lock = snapLock();
  if (!$lock) {
    return null;
  }
  $part = null;
  try {
    $idx = snapIndex();
    $hashes = snapHashes($settingsHash);
    // Legacy indexes do not cover every file that can trigger a snapshot.
    if ($ifChanged && $idx && snapDiff(end($idx), $hashes, $settingsHash) === []) {
      return null;
    }
    if (!is_file(CONF_FILE)) {
      return null;
    }
    // A stopped request can leave an archive here without publishing it.
    foreach (glob(SNAP_DIR . '/.snapshot-*') ?: [] as $old) {
      @unlink($old);
    }
    $part = @tempnam(SNAP_DIR, '.snapshot-');
    if ($part === false) {
      return null;
    }
    if (dirname($part) !== realpath(SNAP_DIR)) {
      return null;
    }
    exec('tar -czf ' . escapeshellarg($part) . ' -C / ' . implode(' ', array_map('escapeshellarg', snapPaths())) . ' 2>&1', $out, $rc);
    if ($rc !== 0 || !is_file($part) || !($size = filesize($part))) {
      return null;
    }
    $used = array_fill_keys(array_column($idx, 'id'), true);
    $base = $id = ldate('Ymd-His');
    for ($n = 2; isset($used[$id]) || file_exists(snapFileOf($id)); $n++) {
      $id = "$base-$n";
    }
    $file = snapFileOf($id);
    if (!@rename($part, $file)) {
      return null;
    }
    $part = null;
    $entry = ['id' => $id, 'ts' => time(), 'reason' => $reason, 'note' => $note, 'size' => $size, 'files' => $hashes, 'full' => true, 'hash_version' => SNAP_HASH_VERSION];
    if ($settingsHash !== null) {
      $entry['settings_hash'] = $settingsHash;
    }
    $idx[] = $entry;
    if (!snapSaveIndex($idx)) {
      @unlink($file);
      return null;
    }
    $saved = $idx;
    snapPrune($idx);
    if ($idx !== $saved) {
      snapSaveIndex($idx);
    }
  } finally {
    if (is_string($part)) {
      @unlink($part);
    }
    fclose($lock);
  }
  remoteKick();
  return $entry;
}

// Snapshot creation, pinning and NAS uploads all update the same index.
function snapLock()
{
  @mkdir(SNAP_DIR, 0700, true);
  $l = @fopen(SNAP_DIR . '/.lock', 'ce');
  return $l && flock($l, LOCK_EX) ? $l : false;
}

// Без копий на NAS: хранить по сроку и числу, пять последних и закреплённые — всегда.
// С копиями на NAS: на роутере — keep_local последних, закреплённые и ещё не отправленные; остальные
// остаются в списке как «только на NAS» (там хранится всё — удалить или перезаписать их с роутера нельзя).
function snapPrune(array &$idx): void
{
  $cfg = uiSettings()['snapshots'];
  $remote = remoteOn();
  $dest = remoteDest($cfg['remote']);
  $minTs = time() - 86400 * max(1, (int)$cfg['max_days']);
  $local = array_values(array_filter($idx, fn($e) => ($e['local'] ?? true)));
  $n = count($local);
  $pos = array_flip(array_column($local, 'id'));
  $keepN = $remote ? max(1, (int)$cfg['remote']['keep_local']) : 5;
  $keep = [];
  foreach ($idx as $e) {
    if (!($e['local'] ?? true)) {
      $keep[] = $e;
      continue;
    }
    $i = $pos[$e['id']];
    $newest = $i >= $n - $keepN;
    if ($newest || !empty($e['pinned'])) {
      $keep[] = $e;
    } elseif ($remote) {
      if (!snapOnNas($e, $dest)) {
        $keep[] = $e;   // ещё не дошёл до NAS
        continue;
      }
      $file = SNAP_DIR . "/{$e['id']}.tar.gz";
      if (is_file($file) && !@unlink($file)) {
        $keep[] = $e;
        continue;
      }
      $e['local'] = false;
      unset($e['files'], $e['settings_hash']);   // хеши файлов нужны только для «отличается от текущего», а список на NAS растёт без конца
      $keep[] = $e;
    } elseif ($i >= $n - max(5, (int)$cfg['max_count']) && $e['ts'] >= $minTs) {
      $keep[] = $e;
    } else {
      $file = SNAP_DIR . "/{$e['id']}.tar.gz";
      if (is_file($file) && !@unlink($file)) {
        $keep[] = $e;
        continue;
      }
      if (snapHasNas($e)) {
        $e['local'] = false;
        unset($e['files'], $e['settings_hash']);
        $keep[] = $e;
      }
    }
  }
  $idx = $keep;
}

// ---------- копии снимков на NAS (или любом устройстве с ssh) ----------
// Роутер сам отправляет каждый новый снимок по ssh своим ключом. На той стороне ключ ограничен строкой
// в authorized_keys (command=…,restrict): им можно только положить новый снимок, прочитать и перечислить
// снимки в одной папке — ни оболочки, ни удаления, ни перезаписи. Скрипт той стороны — remoteScript().

define('REMOTE_KEY', UI_CONF_DIR . '/remote_key');

function remoteCfg(): array
{
  return uiSettings()['snapshots']['remote'];
}

function remoteEndpoint(array $c): array
{
  return [strtolower($c['host']), (int)$c['port'], $c['user']];
}

// A copy belongs to an SSH destination, including the directory forced by authorized_keys.
function remoteDest(array $c): string
{
  return hash('sha256', json_encode([...remoteEndpoint($c), $c['dir']]));
}

// Older receivers return no path, so keep their original folder for each SSH endpoint.
function remoteLegacyDir(array $c): ?string
{
  $lock = snapLock();
  if (!$lock) {
    return null;
  }
  $file = SNAP_DIR . '/.nas-dirs.json';
  $dirs = json_decode((string)@file_get_contents($file), true) ?: [];
  $key = hash('sha256', json_encode(remoteEndpoint($c)));
  if (!isset($dirs[$key])) {
    $dirs[$key] = $c['dir'];
    if (!putSafe($file, json_encode($dirs, JSON_UNESCAPED_SLASHES))) {
      fclose($lock);
      return null;
    }
  }
  fclose($lock);
  return $dirs[$key];
}

// Keep old locations readable without treating their unverified marks as proof for pruning.
function snapRememberNas(array $c): bool
{
  if ($c['host'] !== '' && $c['user'] !== '' && remoteLegacyDir($c) === null) {
    return false;
  }
  if (!array_filter(snapIndex(), fn($e) => !empty($e['remote']))) {
    return true;
  }
  $lock = snapLock();
  if (!$lock) {
    return false;
  }
  $idx = snapIndex();
  $dest = remoteDest($c);
  $changed = false;
  foreach ($idx as &$e) {
    if (!empty($e['remote'])) {
      $e['remote_legacy'] = $dest;
      unset($e['remote']);
      $changed = true;
    }
  }
  unset($e);
  $ok = !$changed || snapSaveIndex($idx);
  fclose($lock);
  return $ok;
}

function snapOnNas(array $entry, string $dest): bool
{
  // A directory listing can confirm presence, never authorize pruning a local archive.
  return in_array($dest, $entry['remote_dests'] ?? [], true)
    || (!($entry['local'] ?? true) && ($entry['remote_listed'] ?? null) === $dest);
}

function snapLegacyOnNas(array $entry, string $dest): bool
{
  return ($entry['remote_legacy'] ?? null) === $dest || !empty($entry['remote']);
}

function snapHasNas(array $entry): bool
{
  return !empty($entry['remote_dests']) || !empty($entry['remote_listed']) || !empty($entry['remote_legacy']) || !empty($entry['remote']);
}

// Older indexes keep the archive size even after the local copy is gone.
function remoteArchiveSizes(array $c): array
{
  [$ok, $list] = remoteCall('list', '', null, null, 20, $c);
  $sizes = [];
  if ($ok) {
    foreach (explode("\n", $list) as $line) {
      if (preg_match('/^(\S+\.tar\.gz)\s+(\d+)\s*$/', $line, $m)) {
        $sizes[$m[1]] = (int)$m[2];
      }
    }
  }
  return $sizes;
}

// dropbear (OpenWrt) или OpenSSH (Entware): у них разные ключи и параметры
function remoteTool(): ?string
{
  foreach (['dbclient' => 'dropbear', 'ssh' => 'openssh'] as $bin => $kind) {
    $p = binPath($bin);
    if ($p !== null) {
      // на OpenWrt ssh — это сам dropbear
      return $kind === 'openssh' && is_link($p) && strpos((string)readlink($p), 'dropbear') !== false ? 'dropbear' : $kind;
    }
    $o = [];
  }
  return null;
}

function remoteOn(): bool
{
  $c = remoteCfg();
  return !empty($c['enabled']) && $c['host'] !== '' && $c['user'] !== '' && is_file(REMOTE_KEY);
}

function remotePubKey(): string
{
  if (!is_file(REMOTE_KEY)) {
    return '';
  }
  $cmd = remoteTool() === 'openssh' ? 'cat ' . escapeshellarg(REMOTE_KEY . '.pub') : 'dropbearkey -y -f ' . escapeshellarg(REMOTE_KEY);
  exec($cmd . ' 2>/dev/null', $o);
  foreach ($o as $l) {
    if (preg_match('/^ssh-\S+ \S+/', $l)) {
      return preg_replace('/ \S+$/', '', trim($l)) . ' nfqws2-ui';
    }
  }
  return '';
}

function remoteKeyCreate(): string
{
  @mkdir(UI_CONF_DIR, 0700, true);
  if (!is_file(REMOTE_KEY)) {
    $tool = remoteTool();
    $tool || fail('На роутере нет ssh-клиента (dbclient или ssh)');
    $cmd = $tool === 'openssh' ? 'ssh-keygen -q -t ed25519 -N "" -C nfqws2-ui -f ' . escapeshellarg(REMOTE_KEY) : 'dropbearkey -t ed25519 -f ' . escapeshellarg(REMOTE_KEY);
    exec($cmd . ' 2>&1', $o, $rc);
    ($rc === 0 && is_file(REMOTE_KEY)) || fail('Не удалось создать ключ: ' . implode(' ', $o));
    @chmod(REMOTE_KEY, 0600);
  }
  return remotePubKey();
}

// Without the key nothing can be sent, so sending is switched off too: the page then says so instead of an error
function remoteKeyDelete(): void
{
  foreach ([REMOTE_KEY, REMOTE_KEY . '.pub'] as $f) {
    (!is_file($f) || @unlink($f)) || fail('Не удалось удалить ' . $f);
  }
  $s = uiSettings();
  if (!empty($s['snapshots']['remote']['enabled'])) {
    $s['snapshots']['remote']['enabled'] = false;
    saveUiSettings($s);
  }
}

// Одна команда на той стороне: ping | list | put <имя> | get <имя>. $in — файл на вход, $out — куда писать вывод
function remoteCall(string $op, string $name = '', ?string $in = null, ?string $out = null, int $timeout = 30, ?array $c = null): array
{
  $c ??= remoteCfg();
  $tool = remoteTool();
  if (!$tool) {
    return [false, 'на роутере нет ssh-клиента'];
  }
  $target = escapeshellarg($c['user'] . '@' . $c['host']);
  $key = escapeshellarg(REMOTE_KEY);
  $port = (int)$c['port'];
  $remote = escapeshellarg(trim("$op $name"));
  // ключ хоста запоминается при первом подключении (в UI_CONF_DIR/.ssh) и дальше сверяется
  $cmd = $tool === 'openssh'
    ? "ssh -i $key -p $port -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=" . escapeshellarg(UI_CONF_DIR . '/known_hosts') . " -o ConnectTimeout=10 $target $remote"
    : "dbclient -y -i $key -p $port $target $remote";
  $p = proc_open('exec ' . $cmd, [0 => $in ? ['file', $in, 'r'] : ['file', '/dev/null', 'r'], 1 => $out ? ['file', $out, 'w'] : ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, null, ['HOME' => UI_CONF_DIR, 'PATH' => JOB_PATH]);
  if (!is_resource($p)) {
    return [false, 'не удалось запустить ssh'];
  }
  $text = '';
  $err = '';
  foreach ($pipes as $pp) {
    stream_set_blocking($pp, false);
  }
  $deadline = time() + $timeout;
  do {
    $st = proc_get_status($p);
    if (isset($pipes[1])) {
      $text .= (string)stream_get_contents($pipes[1]);
    }
    $err .= (string)stream_get_contents($pipes[2]);
    if (!$st['running']) {
      break;
    }
    usleep(100000);
  } while (time() < $deadline);
  if ($st['running']) {
    proc_terminate($p, 9);
    proc_close($p);
    return [false, 'нет ответа за ' . $timeout . ' с'];
  }
  if (isset($pipes[1])) {
    $text .= (string)stream_get_contents($pipes[1]);
  }
  $err .= (string)stream_get_contents($pipes[2]);
  foreach ($pipes as $pp) {
    fclose($pp);
  }
  proc_close($p);
  $rc = $st['exitcode'];
  $err = trim(preg_replace('/^.*(Warning|Host .* is not in the trusted hosts file|Fingerprint|Do you want to continue|Permanently added).*$/mi', '', $err));
  return [$rc === 0, $rc === 0 ? $text : ($err !== '' ? $err : "код $rc")];
}

function remoteMatches(string $reply, array $c): bool
{
  if ($reply === 'ok') {
    return remoteLegacyDir($c) === $c['dir'];
  }
  return $c['dir'] !== '' && $reply === 'ok ' . $c['dir'];
}

function remoteCheck(array $c): ?string
{
  [$ok, $msg] = remoteCall('ping', '', null, null, 20, $c);
  if (!$ok) {
    $hint = preg_match('/denied|authenticat/i', $msg) ? ' — ключ роутера не добавлен на NAS или добавлен не тому пользователю'
      : (preg_match('/refused|timed out|нет ответа|No route|unreachable/i', $msg) ? ' — NAS не отвечает по ssh: адрес, порт, включён ли SSH' : '');
    return trim($msg) . $hint;
  }
  return remoteMatches(trim($msg), $c) ? null : 'Папка на NAS не совпадает. Выполните заново команду настройки из интерфейса.';
}

function remoteState(array $patch = []): array
{
  $s = checkCache('remote');
  if ($patch) {
    $s = array_merge(($s['dest'] ?? null) === ($patch['dest'] ?? null) ? $s : [], $patch);
    saveCheckCache('remote', $s);
  }
  return ($s['dest'] ?? null) === remoteDest(remoteCfg()) ? $s : [];
}

// Отправить всё, что ещё не на NAS, и список снимков; после — убрать с роутера лишнее
function remotePush(): array
{
  if (!remoteOn()) {
    return ['sent' => 0, 'error' => 'отправка на NAS выключена'];
  }
  // the folder appears with the first snapshot: a copy turned on before it would get no lock file (flock(false) — fatal)
  @mkdir(SNAP_DIR, 0700, true);
  $l = @fopen(SNAP_DIR . '/.push.lock', 'c');
  if (!$l) {
    return ['sent' => 0, 'error' => 'не удалось открыть ' . SNAP_DIR . '/.push.lock'];
  }
  if (!flock($l, LOCK_EX | LOCK_NB)) {
    return ['sent' => 0, 'error' => null, 'busy' => true];   // уже идёт фоновая отправка
  }
  $c = remoteCfg();
  $dest = remoteDest($c);
  $meta = ['dest' => $dest];
  remoteState(['try' => time()] + $meta);
  $sent = 0;
  $conflicts = [];
  $sizes = null;
  $error = remoteCheck($c);
  foreach ($error === null ? snapIndex() : [] as $e) {
    if (!($e['local'] ?? true)) {
      if (snapLegacyOnNas($e, $dest)) {
        $sizes ??= remoteArchiveSizes($c);
      }
      continue;
    }
    $f = SNAP_DIR . "/{$e['id']}.tar.gz";
    if (snapOnNas($e, $dest) || !is_file($f)) {
      continue;
    }
    $name = "{$e['id']}.tar.gz";
    [$ok, $msg] = remoteCall('put', $name, $f, null, 120, $c);
    if (!$ok && str_contains($msg, 'уже есть')) {
      // A matching name is not enough to discard the local archive.
      $tmp = tempnam('/tmp', 'nfqnas');
      if ($tmp === false) {
        $error = "Не удалось создать временный файл для проверки $name";
        break;
      }
      [$fetched, $msg] = remoteCall('get', $name, null, $tmp, 120, $c);
      $remoteHash = $fetched ? @hash_file('sha256', $tmp) : false;
      @unlink($tmp);
      $localHash = @hash_file('sha256', $f);
      if ($remoteHash === false || $localHash === false) {
        $error = "Не удалось проверить $name" . ($fetched ? '' : ': ' . trim($msg));
        break;
      }
      if ($remoteHash !== $localHash) {
        $conflicts[] = $name;
        continue;
      }
    } elseif (!$ok) {
      $error = trim($msg) ?: 'не удалось отправить снимок';
      break;
    }
    $lock = snapLock();
    if (!$lock) {
      $error = 'Не удалось открыть список снимков';
      break;
    }
    $idx = snapIndex();
    foreach ($idx as &$x) {
      if ($x['id'] === $e['id']) {
        $x['remote_dests'][] = $dest;
        if (snapLegacyOnNas($x, $dest)) {
          unset($x['remote'], $x['remote_legacy']);
        }
      }
    }
    unset($x);
    $saved = snapSaveIndex($idx);
    fclose($lock);
    if (!$saved) {
      $error = 'Не удалось сохранить отметку о копии на NAS';
      break;
    }
    $sent++;
  }
  if ($error === null) {
    $lock = snapLock();
    if ($lock) {
      $idx = snapIndex();
      $before = $idx;
      if ($sizes) {
        foreach ($idx as &$e) {
          $size = $sizes[$e['id'] . '.tar.gz'] ?? 0;
          if ($size > 0 && (!isset($e['size']) || $size === (int)$e['size'])
            && !($e['local'] ?? true) && snapLegacyOnNas($e, $dest)) {
            $e['remote_listed'] = $dest;
            unset($e['remote'], $e['remote_legacy']);
          }
        }
        unset($e);
      }
      snapPrune($idx);
      $saved = ($idx === $before && is_file(SNAP_DIR . '/index.json')) || snapSaveIndex($idx);
      fclose($lock);
      if ($saved) {
        [$ok, $msg] = remoteCall('put', 'index.json', SNAP_DIR . '/index.json', null, 30, $c);
        $error = $ok ? null : 'список снимков: ' . trim($msg);
      } else {
        $error = 'Не удалось записать список снимков';
      }
    } else {
      $error = 'Не удалось открыть список снимков';
    }
  }
  if ($conflicts) {
    $error = 'На NAS уже есть файлы с теми же именами, но другим содержимым: ' . implode(', ', $conflicts) . '. Снимки остались на роутере.' . ($error ? ' ' . $error : '');
  }
  remoteState(($error !== null ? ['error' => $error, 'error_ts' => time()] : ['ok' => time(), 'error' => null]) + $meta);
  fclose($l);
  return ['sent' => $sent, 'error' => $error];
}

// Отправка в фоне — запрос интерфейса не ждёт ssh
function remoteKick(): void
{
  if (remoteOn() && getenv('NFQWS_UI_CLI') !== 'push') {
    exec('(env -i PATH=' . JOB_PATH . ' NFQWS_UI_CLI=push php-cgi -q -f ' . escapeshellarg(API_FILE) . ' >/dev/null 2>&1 &)');
  }
}

// Архив снимка на роутере; если он только на NAS — скачать во временную папку
function snapArchive(string $id): string
{
  $file = snapFileOf($id);
  if (is_file($file)) {
    return $file;
  }
  $c = remoteCfg();
  $dest = remoteDest($c);
  $known = array_filter(snapIndex(), fn($e) => $e['id'] === $id && (snapOnNas($e, $dest) || snapLegacyOnNas($e, $dest)));
  ($known && remoteOn()) || fail('Снимка нет на выбранном NAS', 404);
  $error = remoteCheck($c);
  if ($error !== null) {
    fail('Не удалось взять снимок с NAS: ' . $error, 502);
  }
  $tmp = tempnam('/tmp', 'nfqnas');
  if ($tmp === false) {
    fail('Не удалось создать временный файл', 500);
  }
  register_shutdown_function(fn() => @unlink($tmp));
  [$ok, $msg] = remoteCall('get', "$id.tar.gz", null, $tmp, 120, $c);
  exec('tar -tzf ' . escapeshellarg($tmp) . ' >/dev/null 2>&1', $o, $rc);
  if (!$ok || $rc !== 0) {
    @unlink($tmp);
    fail('Не удалось взять снимок с NAS: ' . ($ok ? 'архив повреждён' : $msg), 502);
  }
  return $tmp;
}

// Whether a snapshot can be read: a file on the router, or a NAS copy while sending to the NAS is on
function snapAvailable(string $id): bool
{
  if (is_file(snapFileOf($id))) {
    return true;
  }
  $dest = remoteDest(remoteCfg());
  return remoteOn() && (bool)array_filter(snapIndex(), fn($e) => $e['id'] === $id && (snapOnNas($e, $dest) || snapLegacyOnNas($e, $dest)));
}

// Скрипт той стороны: кладётся в домашнюю папку пользователя, вызывается только из authorized_keys
function remoteScript(): string
{
  return <<<'SH'
#!/bin/sh
# nfqws2-ui: приём снимков с роутера. Вызывается только из ~/.ssh/authorized_keys (command=...),
# поэтому ключом роутера нельзя ничего, кроме: положить НОВЫЙ снимок, прочитать и перечислить снимки в одной папке.
dir=$1
set -f
set -- $SSH_ORIGINAL_COMMAND
set +f
op=$1 name=$2
case "$op" in ping|list) ;; put|get)
  case "$name" in
    index.json|[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9].tar.gz) ;;
    [0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9]-[0-9].tar.gz) ;;
    [0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9].tar.gz) ;;
    *) echo "имя не подходит: $name" >&2; exit 2 ;;
  esac ;;
  *) echo "неизвестная команда: $op" >&2; exit 2 ;;
esac
mkdir -p "$dir" || exit 1
umask 077
case "$op" in
  ping) printf 'ok %s\n' "$dir" ;;
  list) cd "$dir" && for f in [0-9]*.tar.gz; do [ -f "$f" ] && echo "$f $(wc -c < "$f")"; done; exit 0 ;;
  get) cat "$dir/$name" ;;
  put)
    if [ "$name" != index.json ] && [ -e "$dir/$name" ]; then cat > /dev/null; echo "уже есть: $name" >&2; exit 3; fi
    cat > "$dir/.$name.part" && mv -f "$dir/.$name.part" "$dir/$name" ;;
esac
SH;
}

// Одна команда для той стороны: положить скрипт и разрешить ключ роутера только для него
function remoteSetupCmd(string $dir, string $pub): string
{
  $line = 'command="sh .nfqws-ui-store.sh ' . $dir . '",restrict ' . $pub;
  $key = implode(' ', array_slice(preg_split('/\s+/', trim($pub)), 0, 2));
  return "umask 077 && mkdir -p ~/.ssh && cat > ~/.nfqws-ui-store.sh <<'NFQWSUI'\n" . remoteScript() . "\nNFQWSUI\n"
    . "touch ~/.ssh/authorized_keys && tmp=\$(mktemp ~/.ssh/authorized_keys.XXXXXX) && awk -v key=" . escapeshellarg($key)
    . " 'index(\" \" \$0 \" \", \" \" key \" \") == 0' ~/.ssh/authorized_keys > \"\$tmp\" && printf '%s\\n' "
    . escapeshellarg($line) . " >> \"\$tmp\" && mv \"\$tmp\" ~/.ssh/authorized_keys";
}

// Содержимое одного файла из снимка
function snapReadFile(string $id, string $rel): ?string
{
  $file = snapArchive($id);
  if (!preg_match('#^(opt/)?etc/nfqws2/(nfqws2\.conf|lists/[A-Za-z0-9_.-]+|blobs/[A-Za-z0-9_.-]+)$#', $rel)) {
    return null;
  }
  return snapTarRead($file, $rel);
}

function snapTarRead(string $file, string $rel): ?string
{
  if (!is_file($file)) {
    return null;
  }
  $p = popen('tar -xzOf ' . escapeshellarg($file) . ' ' . escapeshellarg($rel) . ' 2>/dev/null', 'r');
  if (!$p) {
    return null;
  }
  $out = stream_get_contents($p, SNAP_DIFF_MAX + 1);
  $rc = pclose($p);
  if ($out !== false && strlen($out) > SNAP_DIFF_MAX) {
    fail('Файл слишком большой для сравнения', 413);
  }
  return $rc === 0 && $out !== false ? $out : null;
}

function snapJsonCanon($v): string
{
  if ($v instanceof stdClass) {
    $v = get_object_vars($v);
    ksort($v, SORT_STRING);
    return '{' . implode(',', array_map(fn($k) => json_encode((string)$k) . ':' . snapJsonCanon($v[$k]), array_keys($v))) . '}';
  }
  if (is_array($v)) {
    return '[' . implode(',', array_map('snapJsonCanon', $v)) . ']';
  }
  return json_encode($v);
}

function snapSettingsSections(string $old, ?string $cur): ?array
{
  $a = json_decode($old);
  $b = $cur === null ? new stdClass() : json_decode($cur);
  if (!$a instanceof stdClass || !$b instanceof stdClass) {
    return null;
  }
  $a = get_object_vars($a);
  $b = get_object_vars($b);
  $known = array_keys(uiSettingsDefaults());
  $out = [];
  foreach (array_unique(array_merge(array_keys($a), array_keys($b))) as $k) {
    if (!array_key_exists($k, $a) || !array_key_exists($k, $b) || snapJsonCanon($a[$k]) !== snapJsonCanon($b[$k])) {
      $out[] = in_array((string)$k, $known, true) ? (string)$k : '*';
    }
  }
  $out = array_values(array_unique($out));
  sort($out, SORT_STRING);
  return $out;
}

function snapSettingsDiff(string $id, string $rel): array
{
  preg_match('#^(opt/)?etc/nfqws-ui/settings\.json$#', $rel) || fail('Разделы показываются только для settings.json');
  $old = snapTarRead(snapArchive($id), $rel);
  $old !== null || fail('Файла нет в снимке', 404);
  $cur = null;
  if (is_file(UI_SETTINGS)) {
    $cur = @file_get_contents(UI_SETTINGS, false, null, 0, SNAP_DIFF_MAX + 1);
    $cur !== false || fail('Не удалось прочитать ' . UI_SETTINGS, 500);
    strlen($cur) <= SNAP_DIFF_MAX || fail('Файл слишком большой для сравнения', 413);
  }
  return ['sections' => snapSettingsSections($old, $cur), 'current' => $cur !== null];
}

// Проверяет архив и раскладывает его поверх текущих файлов (файлы, которых нет в архиве, не трогает).
// Пути в архиве — etc/… (OpenWrt) или opt/etc/… (Keenetic); файлы ложатся туда, где они у этой системы,
// так что копию с одного роутера можно восстановить и на другом.
// $nfqOnly — только конфиг, списки и блобы nfqws2, без настроек интерфейса (откат пакета nfqws2);
// $keep — пути файлов (как на роутере), которые не трогать
// Lists and blobs that exist now but are absent from a snapshot (by snapshot paths, as snapHashes keys them).
// Autolists are left out: nfqws2 fills them itself.
function snapExtra(array $snapFiles, ?array $cur = null): array
{
  static $auto = null;
  $dirs = [substr(LISTS_DIR, 1) . '/', substr(CONF_DIR, 1) . '/blobs/'];
  $auto ??= array_map(fn($p) => substr($p, 1), array_filter(array_map(fn($p) => $p['autolist'], currentProfiles())));
  $extra = [];
  // $cur — current files to compare (the snapshot list passes its hashes); by default every *.list and blob on disk,
  // big lists included: restoring compares with the archive's full file list
  $cur ??= array_flip(array_map(fn($f) => substr($f, 1), array_merge(glob(LISTS_DIR . '/*.list') ?: [], glob(CONF_DIR . '/blobs/*') ?: [])));
  foreach (array_keys($cur) as $f) {
    $inDir = array_filter($dirs, fn($d) => str_starts_with($f, $d));
    if ($inDir && (!str_starts_with($f, $dirs[0]) || str_ends_with($f, '.list')) && !isset($snapFiles[$f]) && !in_array($f, $auto, true)) {
      $extra[] = $f;
    }
  }
  return $extra;
}

// $prune: also delete lists and blobs that the archive does not have, so the result is exactly the snapshot.
// Done only for directories the archive carries; the "before restore" snapshot keeps what is deleted.
function restoreArchive(string $archive, string $reason, bool $nfqOnly = false, array $keep = [], bool $prune = false): array
{
  exec('tar -tzf ' . escapeshellarg($archive) . ' 2>&1', $list, $rc);
  if ($rc !== 0 || !$list) {
    fail('Это не архив tar.gz или он повреждён');
  }
  $allowed = '#^(opt/?|(opt/)?(etc/?|etc/nfqws2/?|etc/nfqws2/(nfqws2\.conf|lists/?|blobs/?|lists/[A-Za-z0-9_.-]+|blobs/[A-Za-z0-9_.-]+)|etc/nfqws-ui/?|etc/nfqws-ui/[A-Za-z0-9_.-]+))$#';
  $conf = false;
  foreach ($list as $e) {
    if (!preg_match($allowed, $e) || in_array(basename($e), ['.', '..'], true)) {
      fail("В архиве лишний файл: $e — восстановление отменено");
    }
    $conf = $conf || preg_match('#^(opt/)?etc/nfqws2/nfqws2\.conf$#', $e);
  }
  // our snapshots hold plain files and folders only. A link (etc/nfqws2/lists → /etc) would let tar write through it
  // outside the temporary folder while unpacking, and a linked file would be copied into a readable list
  exec('tar -tvzf ' . escapeshellarg($archive) . ' 2>/dev/null', $tv, $rc);
  if ($rc !== 0 || count($tv) !== count($list) || preg_grep('/^[^-d]/', $tv)) {
    fail('В архиве должны быть только обычные файлы и папки — восстановление отменено');
  }
  if (!$conf) {
    fail('В архиве нет конфига nfqws2 — только настройки интерфейса. Так собирались копии на Keenetic до версии 1.15.4: конфиг, списки и блобы в них не попадали. Восстановить из такой копии нечего — сделайте новый снимок.');
  }
  $tmp = '/tmp/nfqws-ui-restore-' . bin2hex(random_bytes(6));
  if (!mkdir($tmp, 0700)) {
    fail('Не удалось создать временную папку', 500);
  }
  $staged = $changed = [];
  $error = null;
  try {
    exec('tar -xzf ' . escapeshellarg($archive) . ' -C ' . escapeshellarg($tmp) . ' 2>&1', $o, $rc);
    if ($rc !== 0 || (!is_file("$tmp/etc/nfqws2/nfqws2.conf") && !is_file("$tmp/opt/etc/nfqws2/nfqws2.conf"))) {
      throw new RuntimeException('Архив не распаковался: ' . (trim(implode(' ', array_slice($o, -3))) ?: 'нет файла конфига'));
    }
    historyScan('auto');
    $backup = snapshotCreate('перед восстановлением', false, $reason);
    if (!$backup) {
      throw new RuntimeException('Не удалось сделать снимок перед восстановлением');
    }
    // Stage files on the destination filesystem before replacing any live files.
    foreach ($list as $e) {
      $src = "$tmp/$e";
      if (!is_file($src) || ($nfqOnly && !preg_match('#^(opt/)?etc/nfqws2/#', $e))) {
        continue;
      }
      $dst = ROOT . '/' . preg_replace('#^opt/#', '', $e);
      // Older snapshots also contain job state. Leave the current jobs alone.
      if (dirname($dst) === UI_CONF_DIR && !in_array($dst, snapConfigPaths(), true)) {
        continue;
      }
      $hash = md5_file($src);
      if (in_array($dst, $keep, true) || ($hash !== false && is_file($dst) && md5_file($dst) === $hash)) {
        continue;
      }
      if ($dst === UI_SETTINGS && !snapRememberNas(remoteCfg())) {
        throw new RuntimeException('Не удалось сохранить привязку старых снимков к NAS');
      }
      $dir = dirname($dst);
      if (isset($staged[$dst]) || is_link($dst) || (file_exists($dst) && !is_file($dst))
        || (!is_dir($dir) && !@mkdir($dir, $dir === UI_CONF_DIR ? 0700 : 0755, true))) {
        throw new RuntimeException("Не удалось подготовить файл $e");
      }
      $stage = $dst . '.restore-ui-' . basename($tmp);
      $staged[$dst] = [$stage, $e];
      $mode = is_file($dst) ? fileperms($dst) & 0777 : ($dir === UI_CONF_DIR ? 0600 : 0644);
      if ($hash === false || !@copy($src, $stage) || md5_file($stage) !== $hash || !@chmod($stage, $mode)
        || (is_file($dst) && (!@chown($stage, fileowner($dst)) || !@chgrp($stage, filegroup($dst))))) {
        throw new RuntimeException("Не удалось подготовить файл $e");
      }
    }
    foreach ($staged as $dst => [$stage, $e]) {
      if (!@rename($stage, $dst)) {
        throw new RuntimeException("Не удалось заменить $e. Прежние файлы есть в снимке {$backup['id']}.");
      }
      $changed[] = $e;
    }
  } catch (RuntimeException $e) {
    $error = $e->getMessage();
  } finally {
    foreach ($staged as [$stage]) {
      @unlink($stage);
    }
    exec('rm -rf ' . escapeshellarg($tmp));
  }
  if ($error !== null) {
    if ($changed) {
      historyScan('восстановление', $reason);
    }
    fail($error, 500);
  }
  $removed = [];
  if ($prune) {
    $have = [];
    foreach ($list as $e) {
      $have[substr(ROOT . '/' . preg_replace('#^opt/#', '', $e), 1)] = 1;
    }
    $carried = array_filter([substr(LISTS_DIR, 1) . '/', substr(CONF_DIR, 1) . '/blobs/'], fn($d) => isset($have[$d])
      || array_filter(array_keys($have), fn($k) => str_starts_with($k, $d)));
    foreach (snapExtra($have) as $f) {
      if (array_filter($carried, fn($d) => str_starts_with($f, $d)) && !in_array("/$f", $keep, true) && @unlink("/$f")) {
        $removed[] = $f;
      }
    }
  }
  historyScan('восстановление', $reason);
  return ['changed' => $changed, 'removed' => $removed];
}

// ---------- история изменений ----------

function histState(string $file = HIST_DIR . '/state.json'): ?array
{
  $s = json_decode((string)@file_get_contents($file), true);
  if (!is_array($s)) {
    return null;
  }
  foreach ($s as $path => $hash) {
    if (!is_string($path) || !is_string($hash) || !preg_match('/^[0-9a-f]{32}$/', $hash)) {
      return null;
    }
  }
  return $s;
}

function histObjPut(string $file, string $hash): bool
{
  if (histObjGet($hash) !== null) {
    return true;
  }
  $text = @file_get_contents($file);
  if ($text === false || md5($text) !== $hash) {
    return false;
  }
  @mkdir(HIST_DIR . '/obj', 0700, true);
  $gz = gzencode($text, 6);
  return $gz !== false && putSafe(HIST_DIR . "/obj/$hash.gz", $gz);
}

function histObjGet(?string $h): ?string
{
  if ($h === null || !preg_match('/^[0-9a-f]{32}$/', $h)) {
    return null;
  }
  $c = @file_get_contents(HIST_DIR . "/obj/$h.gz");
  $text = $c === false ? false : @gzdecode($c);
  return $text === false || md5($text) !== $h ? null : $text;
}

function lineDelta(string $a, string $b): array
{
  $la = array_count_values(array_filter(array_map('trim', explode("\n", $a)), 'strlen'));
  $lb = array_count_values(array_filter(array_map('trim', explode("\n", $b)), 'strlen'));
  $added = [];
  $removed = [];
  foreach ($lb as $l => $n) {
    if (($la[$l] ?? 0) < $n) {
      $added[] = $l;
    }
  }
  foreach ($la as $l => $n) {
    if (($lb[$l] ?? 0) < $n) {
      $removed[] = $l;
    }
  }
  return [$added, $removed];
}

// Сверяет файлы с последним известным состоянием и записывает изменения в журнал.
// $source === 'auto' — изменение сделано вне интерфейса: различаем обновление пакета и всё остальное
function historyScan(string $source, string $note = '', ?callable $profiles = null): int
{
  @mkdir(HIST_DIR, 0700, true);
  // Cron and the page can both notice the same edit. Keep the lock through index publication.
  $lock = @fopen(HIST_DIR, 're');
  if (!$lock || !flock($lock, LOCK_EX)) {
    return 0;
  }
  clearstatcache();
  if (!histRecover($stale)) {
    return 0;
  }
  $state = histState();
  $cur = $skip = [];
  foreach (trackedFiles() as $f) {
    $h = @md5_file($f);
    if ($h === false) {
      $skip[$f] = true;
    } else {
      $cur[$f] = $h;
    }
  }
  if ($stale ? $state !== null : ($state === null && file_exists(HIST_DIR . '/state.json'))) {
    $state = histRebuild($state ?? $cur);
    if ($state === null) {
      return 0;
    }
  }
  foreach ($stale as $f) {
    if (!@unlink($f)) {
      return 0;
    }
  }
  // One file that cannot be read keeps its last version and does not stop the others.
  $cur += array_intersect_key($state ?? [], $skip);
  // Frequent scans can batch appends to --hostlist-auto until the daily scan,
  // a history request or the next edit. Keep the saved hash even if another file changed.
  if ($profiles && $state && $state !== $cur) {
    foreach ($cur as $f => $h) {
      if ($f === CONF_FILE || !isset($state[$f]) || $state[$f] === $h) {
        continue;
      }
      $auto ??= array_column($profiles(), 'autolist');
      if (in_array($f, $auto, true)) {
        $old = histObjGet($state[$f]);
        if ($old !== null && ($old === '' || str_ends_with($old, "\n")) && filesize($f) > strlen($old)
          && @file_get_contents($f, false, null, 0, strlen($old)) === $old) {
          $cur[$f] = $state[$f];
        }
      }
    }
  }
  // Full scans also repair a missing or truncated current object left by older versions.
  foreach ($cur as $f => $h) {
    $new = ($state[$f] ?? null) !== $h;
    if (($new || !$profiles) && !histObjPut($f, $h) && $new) {
      return 0;
    }
  }
  $changed = array_diff_assoc($cur, $state ?? []) + array_diff_key($state ?? [], $cur);
  if ($state !== null && !$changed) {
    return 0;
  }
  $log = @fopen(HIST_DIR . '/log.jsonl', 'a+b');
  $json = json_encode($cur, JSON_UNESCAPED_SLASHES);
  if (!$log || !flock($log, LOCK_EX) || $json === false) {
    return 0;
  }
  // Stage the normal index once. Its temporary name records the old log size and expected line count.
  $start = fstat($log)['size'];
  $count = $state === null ? 1 : count($changed);
  $pending = HIST_DIR . "/.state-$start-$count";
  if (!putSynced($pending, $json)) {
    @unlink($pending);
    return 0;
  }
  if (!histWriteChanges($log, $changed, $state, $cur, $source, $note) || !@fflush($log)
    || (function_exists('fsync') && !@fsync($log))) {
    if (@ftruncate($log, $start)) {
      @unlink($pending);
    }
    return 0;
  }
  return @rename($pending, HIST_DIR . '/state.json') && $state !== null ? $count : 0;
}

// A scan stopped between staging and rename: finish a complete batch. Any other leftover goes to $stale,
// the events already in the log stay. false: a write failed, try again later.
function histRecover(?array &$stale = null): bool
{
  $stale = glob(HIST_DIR . '/.state-*-*') ?: [];
  if (!$stale) {
    return true;
  }
  if (count($stale) === 1 && preg_match('/^\.state-(\d+)-(\d+)$/', basename($stale[0]), $m)
    && histState($stale[0]) !== null && histBatchWhole((int)$m[1], (int)$m[2])) {
    $pending = array_pop($stale);
    return @rename($pending, HIST_DIR . '/state.json');
  }
  return histMend();
}

function histBatchWhole(int $start, int $count): bool
{
  $log = @fopen(HIST_DIR . '/log.jsonl', 'rb');
  if (!$log || fstat($log)['size'] < $start || fseek($log, $start) !== 0) {
    return false;
  }
  while (($line = fgets($log)) !== false) {
    if (--$count < 0 || !str_ends_with($line, "\n") || !is_array(json_decode($line, true))) {
      return false;
    }
  }
  return $count === 0;
}

// The next event must start on its own line. Only a line cut off by a stopped write is removed.
function histMend(): bool
{
  $file = HIST_DIR . '/log.jsonl';
  if (!file_exists($file)) {
    return true;
  }
  $log = @fopen($file, 'r+b');
  if (!$log || !flock($log, LOCK_EX)) {
    return false;
  }
  $end = 0;
  $last = "\n";
  while (($line = fgets($log)) !== false) {
    $end = str_ends_with($line, "\n") ? ftell($log) : $end;
    $last = $line;
  }
  if (!feof($log)) {
    return false;
  }
  if (str_ends_with($last, "\n")) {
    return true;
  }
  return is_array(json_decode($last, true)) ? fseek($log, 0, SEEK_END) === 0 && @fwrite($log, "\n") === 1 : @ftruncate($log, $end);
}

// The index is damaged or older than the log. The log has the last version of every edited file,
// the rest are taken from $base.
function histRebuild(array $base): ?array
{
  $known = [];
  foreach (histLog() as $e) {
    if (($e['file'] ?? '') === '*') {
      $known = []; // History began anew here.
    } elseif (isset($e['path']) && array_key_exists('to', $e)) {
      $known[$e['path']] = $e['to'];
    }
  }
  $state = array_filter($known + $base, 'is_string');
  $json = json_encode($state, JSON_UNESCAPED_SLASHES);
  return $json !== false && putSafe(HIST_DIR . '/state.json', $json) ? $state : null;
}

function histWriteChanges($log, array $changed, ?array $state, array $cur, string $source, string $note): bool
{
  if ($state === null) {
    return histAppend($log, ['file' => '*', 'source' => 'интерфейс', 'note' => 'История изменений начата', 'from' => null, 'to' => null]);
  }
  foreach ($changed as $f => $_) {
    $old = $state[$f] ?? null;
    $new = $cur[$f] ?? null;
    $newText = $new ? histObjGet($new) : '';
    if ($newText === null) {
      return false;
    }
    [$added, $removed] = lineDelta((string)histObjGet($old), $newText);
    $src = $source;
    $ts = time();
    if ($source === 'auto') {
      $ts = $new ? (@filemtime($f) ?: time()) : time();
      $src = 'вне интерфейса';
      foreach (glob(dirname($f) . '/*-opkg') as $o) {
        if (abs(filemtime($o) - $ts) < 30) {
          $src = 'обновление пакета';
          break;
        }
      }
    }
    if (!histAppend($log, ['ts' => $ts, 'file' => basename($f), 'path' => $f, 'source' => $src, 'note' => $note,
      'from' => $old, 'to' => $new, 'added' => array_slice($added, 0, 20), 'removed' => array_slice($removed, 0, 20),
      'n_added' => count($added), 'n_removed' => count($removed)])) {
      return false;
    }
  }
  return true;
}

function histAppend($log, array $e): bool
{
  // batch — один запрос к API; undo_of — это событие отменяет другой batch
  $e = ['id' => bin2hex(random_bytes(6)), 'ts' => $e['ts'] ?? time(), 'batch' => REQUEST_BATCH] + $e;
  if (!empty($GLOBALS['UNDO_OF'])) {
    $e['undo_of'] = $GLOBALS['UNDO_OF'];
  }
  $json = json_encode($e, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  return $json !== false && @fwrite($log, $json . "\n") === strlen($json) + 1;
}

// Read backwards in blocks for recent changes and Undo. A line may span several blocks.
function histLines($f, int $end, bool $newestFirst): Generator
{
  if (!$newestFirst) {
    while (ftell($f) < $end && ($line = fgets($f)) !== false) {
      yield $line;
    }
    return;
  }
  $tail = '';
  for (; $end > 0; $end -= $size) {
    $size = min(32768, $end);
    if (fseek($f, $end - $size) !== 0 || ($chunk = fread($f, $size)) === false) {
      return;
    }
    $lines = explode("\n", $chunk . $tail);
    $tail = array_shift($lines);
    for ($i = count($lines) - 1; $i >= 0; $i--) {
      yield $lines[$i];
    }
  }
  yield $tail;
}

function histLog(bool $newestFirst = false): Generator
{
  $f = @fopen(HIST_DIR . '/log.jsonl', 'r');
  if (!$f) {
    return;
  }
  try {
    flock($f, LOCK_SH);
    $size = fstat($f)['size'];
    // Reverting a version can append to the log while this reader is still open.
    flock($f, LOCK_UN);
    foreach (histLines($f, $size, $newestFirst) as $line) {
      $e = json_decode($line, true);
      if (is_array($e)) {
        yield $e;
      }
    }
  } finally {
    fclose($f);
  }
}

// putSafe replaces the file, so lock the directory shared by all writers, not the old inode.
function configWriteLock()
{
  $lock = @fopen(CONF_DIR, 're');
  return $lock && flock($lock, LOCK_EX) ? $lock : false;
}

function writeWithBackup(string $path, string $content, string $note = '', ?string $expected = null): bool
{
  $lock = configWriteLock();
  return writeLocked($path, $content, $note, $expected);
}

// The caller holds configWriteLock() until all writes in the operation are complete.
function writeLocked(string $path, string $content, string $note, ?string $expected): bool
{
  $content = normalizeText($content);
  $old = @file_get_contents($path);
  if ($expected !== null && ($old === false || md5($old) !== $expected)) {
    return false;
  }
  if ($old === $content) {
    return true;
  }
  unset($old);
  beforeChange($note);
  // An external editor can change the file while the snapshot is being made.
  if ($expected !== null && @md5_file($path) !== $expected) {
    return false;
  }
  // auto.list can belong to nobody and must remain writable by it.
  if (!putSafe($path, $content, true)) {
    return false;
  }
  historyScan('интерфейс', $note);
  return true;
}

function beforeChange(string $note): void
{
  historyScan('auto');
  // История хранит каждую версию файла, а снимок — точка отката всего набора:
  // при серии быстрых правок достаточно одного снимка перед первой
  $idx = snapIndex();
  if (!$idx || time() - end($idx)['ts'] > 900) {
    snapshotCreate('перед изменением', true, $note);
  }
}

// Версии файла для диалога «История»: из журнала, шаблоны пакета и ручные .bak
function historyOf(string $path): array
{
  $base = basename($path);
  $dir = dirname($path);
  $r = [];
  foreach (histLog(true) as $e) {
    if (($e['path'] ?? null) === $path && $e['to']) {
      $r[] = ['id' => 'h:' . $e['to'], 'kind' => 'history', 'name' => $e['note'] ?: $e['source'], 'source' => $e['source'], 'mtime' => $e['ts'], 'size' => null];
    }
  }
  foreach (scandir($dir) as $f) {
    $p = "$dir/$f";
    if (!is_file($p) || $f === $base) {
      continue;
    }
    if (in_array($f, [$base . '-opkg', $base . '-old', $base . '.apk-new'], true)) {
      $kind = 'template';
    } elseif (preg_match('/^' . preg_quote($base, '/') . '\.(bak[\w.-]*|working|orig)$/', $f)) {
      $kind = 'bak';
    } else {
      continue;
    }
    $r[] = ['id' => 'file:' . $f, 'kind' => $kind, 'name' => $f, 'mtime' => filemtime($p), 'size' => filesize($p)];
  }
  return $r;
}

function historyContent(string $path, string $id): ?string
{
  if (str_starts_with($id, 'h:')) {
    return histObjGet(substr($id, 2));
  }
  foreach (historyOf($path) as $item) {
    if ($item['id'] === $id) {
      return file_get_contents(dirname($path) . '/' . $item['name']);
    }
  }
  return null;
}

// Новые стандартные версии файлов, которые менеджер пакетов положил рядом с изменёнными вручную
// при обновлении nfqws2: opkg — «имя-opkg», apk — «имя.apk-new». nfqws2 их не читает.
function pkgLeftovers(bool $full = false): array
{
  $r = [];
  foreach ([CONF_DIR => '', LISTS_DIR => 'lists/'] as $dir => $pre) {
    foreach (@scandir($dir) ?: [] as $f) {
      if (!preg_match('/^(.+?)(-opkg|\.apk-new)$/', $f, $m) || !is_file("$dir/$f")) {
        continue;
      }
      $e = ['name' => $pre . $f, 'base' => $m[1], 'mtime' => filemtime("$dir/$f")];
      if ($full) {
        $own = "$dir/{$m[1]}";
        $e['size'] = filesize("$dir/$f");
        $e['own'] = is_file($own);
        $e['same'] = $e['own'] && md5_file($own) === md5_file("$dir/$f");
      }
      $r[] = $e;
    }
  }
  return $r;
}

function pkgLeftoversDelete(array $names): int
{
  $known = array_column(pkgLeftovers(), 'name');
  $n = 0;
  foreach ($names as $name) {
    if (is_string($name) && in_array($name, $known, true) && @unlink(CONF_DIR . '/' . $name)) {
      $n++;
    }
  }
  return $n;
}

// Путь к редактируемому файлу по имени: nfqws2.conf или список
// A list only: deleting, renaming or moving lines must never reach nfqws2.conf, which editablePath also gives
function listPath(string $name): string
{
  $name === 'nfqws2.conf' && fail('Это не список');
  return editablePath($name);
}

function editablePath(string $name): string
{
  if ($name === 'nfqws2.conf') {
    return CONF_FILE;
  }
  if (!preg_match('/^[A-Za-z0-9_.-]+\.list$/', $name)) {
    fail('Недопустимое имя файла');
  }
  return LISTS_DIR . '/' . $name;
}
