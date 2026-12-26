<?php
defined('API_FILE') || exit;

const OFFLOAD_HOOK = '/usr/share/nfqws-ui/offload.sh';
define('OFFLOAD_SAVED', UI_CONF_DIR . '/offload.json');
const OFFLOAD_LOCK = '/tmp/nfqws-ui-offload.lock';

function offloadUci(string $opt, bool $fresh = false): ?string
{
  static $all = null;
  if ($all === null || $fresh) {
    $all = [];
    foreach (explode("\n", (string)shell_exec('uci -q show firewall.@defaults[0] 2>/dev/null')) as $l) {
      if (preg_match("/^firewall\.[^.]+\.(\w+)='?([^']*)'?$/", trim($l), $m)) {
        $all[$m[1]] = $m[2];
      }
    }
  }
  return $all[$opt] ?? null;
}

function offloadFw(): ?string
{
  if (ROOT !== '' || !is_file('/etc/openwrt_release')) {
    return null;
  }
  return is_file('/sbin/fw4') ? 'fw4' : (is_file('/sbin/fw3') ? 'fw3' : null);
}

function offloadSync(): void
{
  if (offloadFw() === 'fw4' && is_file(OFFLOAD_HOOK)) {
    runTimeout(['sh', OFFLOAD_HOOK, 'sync'], 12);
  }
}

function offloadSaved(): ?array
{
  $d = json_decode((string)@file_get_contents(OFFLOAD_SAVED), true);
  return is_array($d) && isset($d['at']) ? $d : null;
}

function offloadStatus(): array
{
  [$rc, $out] = runTimeout(['sh', OFFLOAD_HOOK, 'status'], 5);
  if ($rc !== 0 || !preg_match('/^(0|1|missing|foreign) (idle|stock|external|legacy [1-9]\d*|active [1-9]\d* \d+)$/D', trim($out))) {
    return ['unknown', 'unknown', 0, 0];
  }
  return array_pad(explode(' ', trim($out)), 4, 0);
}

function offloadInfo(bool $details = true): array
{
  $fw = offloadFw();
  if ($fw === null) {
    return ['fw' => null];
  }
  $sw = offloadUci('flow_offloading') === '1';
  $hw = offloadUci('flow_offloading_hw') === '1';
  $saved = offloadSaved();
  if ($saved && ($sw || $hw)) {
    if (time() - (int)$saved['at'] > 120 && runTimeout(['uci', 'changes', 'firewall'], 5) === [0, '']) {
      @unlink(OFFLOAD_SAVED);
    }
    $saved = null;
  }
  $acct = trim((string)@file_get_contents('/proc/sys/net/netfilter/nf_conntrack_acct')) === '1';
  $mode = $state = null;
  $n = 0;
  if ($fw === 'fw4' && ($sw || $details)) {
    [$mode, $state, $n] = offloadStatus();
  }
  $ours = $state === 'active' || $state === 'legacy';
  return ['fw' => $fw, 'sw' => $sw, 'hw' => $hw, 'ours' => $ours, 'since' => null,
    'mode' => $mode, 'rule' => $state, 'n' => (int)$n, 'acct' => $acct,
    'luci' => is_file('/usr/share/luci/menu.d/luci-app-firewall.json') || is_file('/usr/lib/lua/luci/controller/firewall.lua'),
    'hw_off_by_us' => $saved ? ['sw' => ($saved['sw'] ?? null) === '1', 'hw' => ($saved['hw'] ?? null) === '1', 'at' => (int)$saved['at']] : null];
}

function offloadKeenetic(): array
{
  [$rc, $out] = runTimeout(['ndmc', '-c', 'show running-config'], 10);
  if ($rc !== 0) {
    return ['fw' => null];
  }
  return ['fw' => 'keenetic', 'sw' => !preg_match('/^\s*no ppe software\s*$/m', $out), 'hw' => !preg_match('/^\s*no ppe hardware\s*$/m', $out)];
}

function offloadLog(string $text): void
{
  runTimeout(['logger', '-t', 'nfqws-ui', $text], 5);
}

function offloadTail(string $out): string
{
  return implode(' · ', array_slice(explode("\n", trim($out)), -3));
}

function offloadReload(): array
{
  return runTimeout(['fw4', 'reload'], 60);
}

function offloadToggle(bool $on, ?string $expected): array
{
  offloadFw() === 'fw4' || fail('Правило ставится только на OpenWrt с межсетевым экраном fw4 (OpenWrt 22.03 и новее)');
  ($lock = @fopen(OFFLOAD_LOCK, 'c')) && flock($lock, LOCK_EX) || fail('Не удалось открыть ' . OFFLOAD_LOCK);
  offloadNoPending();
  if ($expected !== null && $expected !== offloadStatus()[0]) {
    fail('Настройки правила изменились, обновите страницу');
  }
  [$rc, $out] = runTimeout(['sh', OFFLOAD_HOOK, $on ? 'on' : 'off'], 15);
  if ($rc !== 0) {
    fail(match ($rc) {
      4 => 'Правило действует, но не удалось сохранить пороги для следующего запуска fw4',
      3 => 'В LuCI остались изменения межсетевого экрана. Примените или отмените их и повторите.',
      2 => 'Не удалось подтвердить возврат прежнего правила. Проверьте межсетевой экран.',
      default => 'Не удалось изменить правило ускорения. Проверьте настройки fw4 и обновите страницу.',
    });
  }
  offloadLog($on ? (str_starts_with(trim($out), 'active') ? 'offload: rule switched on, the first packets go to nfqws2 before the flowtable; offload settings unchanged'
    : 'offload: rule registered, not working yet: ' . trim($out))
    : 'offload: rule removed, offload settings unchanged');
  return offloadInfo();
}

function offloadNoPending(): void
{
  [$rc, $changes] = runTimeout(['uci', 'changes', 'firewall'], 5);
  $rc === 0 && trim($changes) === '' || fail('Сначала примените или отмените изменения межсетевого экрана в LuCI');
}

function offloadUciApply(array $values): ?string
{
  foreach ($values as $opt => $v) {
    [$rc, $out] = runTimeout($v === null ? ['uci', '-q', 'delete', "firewall.@defaults[0].$opt"] : ['uci', 'set', "firewall.@defaults[0].$opt=$v"], 10);
    if ($rc !== 0 && $v !== null) {
      runTimeout(['uci', 'revert', 'firewall'], 10);
      return "не удалось изменить $opt: " . offloadTail($out);
    }
  }
  [$rc, $out] = runTimeout(['uci', 'commit', 'firewall'], 10);
  if ($rc !== 0) {
    runTimeout(['uci', 'revert', 'firewall'], 10);
    return 'не удалось сохранить настройки межсетевого экрана: ' . offloadTail($out);
  }
  foreach ($values as $opt => $v) {
    if (offloadUci($opt, true) !== $v) {
      return "настройка $opt не изменилась";
    }
  }
  return null;
}

function offloadHwDisable(): array
{
  offloadFw() === 'fw4' || fail('Выключать разгрузку отсюда можно только на OpenWrt с fw4; на других — в LuCI');
  offloadNoPending();
  $sw = offloadUci('flow_offloading');
  $sw === '1' || fail('Настройки изменились, обновите страницу');
  $hw = offloadUci('flow_offloading_hw');
  @mkdir(UI_CONF_DIR, 0755, true);
  putSafe(OFFLOAD_SAVED, json_encode(['sw' => $sw, 'hw' => $hw, 'at' => time()])) || fail('Не удалось запомнить прежние настройки');
  if (($e = offloadUciApply(['flow_offloading' => null, 'flow_offloading_hw' => null])) !== null) {
    if (offloadUci('flow_offloading', true) === $sw && offloadUci('flow_offloading_hw') === $hw) {
      @unlink(OFFLOAD_SAVED);
    }
    fail('Разгрузка не выключилась: ' . $e);
  }
  [$rc, $out] = offloadReload();
  $rc === 0 || fail('Настройки изменены, но межсетевой экран не перезапустился: ' . offloadTail($out));
  offloadLog('offload: flow offloading switched off (was flow_offloading=' . ($sw ?? 'unset') . ', flow_offloading_hw=' . ($hw ?? 'unset') . ')');
  return offloadInfo();
}

function offloadHwRestore(): array
{
  offloadFw() === 'fw4' || fail('Требуется OpenWrt с fw4');
  offloadNoPending();
  offloadUci('flow_offloading') !== '1' && offloadUci('flow_offloading_hw') !== '1' || fail('Настройки изменились, обновите страницу');
  $s = offloadSaved();
  $s !== null || fail('Нечего возвращать: интерфейс разгрузку не выключал');
  ($e = offloadUciApply(['flow_offloading' => $s['sw'] ?? null, 'flow_offloading_hw' => $s['hw'] ?? null])) === null || fail('Разгрузка не вернулась: ' . $e);
  @unlink(OFFLOAD_SAVED);
  [$rc, $out] = offloadReload();
  $rc === 0 || fail('Настройки возвращены, но межсетевой экран не перезапустился: ' . offloadTail($out));
  offloadLog('offload: flow offloading restored (flow_offloading=' . ($s['sw'] ?? 'unset') . ', flow_offloading_hw=' . ($s['hw'] ?? 'unset') . ')');
  return offloadInfo();
}
