<?php
defined('API_FILE') || exit;

const OFFLOAD_RULE = '/usr/share/nftables.d/ruleset-post/90-nfqws2-ui-offload.nft';
const OFFLOAD_TAG = 'nfqws2-ui: first packets go to nfqws2, not to the flowtable';
define('OFFLOAD_SAVED', UI_CONF_DIR . '/offload.json');
const OFFLOAD_FAIL = '/tmp/nfqws-ui-offload-fail';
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

function offloadQueued(array $rules): int
{
  $n = 0;
  foreach ($rules as $line) {
    if (preg_match('/^-A nfqws_(post|pre) .*--connbytes \d+:(\d+).*-j NFQUEUE\b/', $line, $m)) {
      $n = max($n, (int)$m[2]);
    }
  }
  return $n;
}

function offloadPackets(): int
{
  return (offloadQueued(mangleRules()) ?: 15) + 1;
}

function offloadRuleText(int $n): string
{
  return 'insert rule inet fw4 forward meta l4proto { tcp, udp } ct state established ct original packets < ' . $n . ' accept comment "' . OFFLOAD_TAG . '"' . "\n";
}

function offloadRuleStale(string $rule, array $rules): ?int
{
  if (!preg_grep('/^-A nfqws_post .*-p tcp .*--connbytes \d+:\d+.*-j NFQUEUE\b/', $rules)
      || !str_contains($rule, OFFLOAD_TAG) || !preg_match('/ct original packets < (\d+) accept /', $rule, $m)) {
    return null;
  }
  $n = offloadQueued($rules) + 1;
  return (int)$m[1] === $n ? null : $n;
}

function offloadLock(bool $wait = true)
{
  $l = @fopen(OFFLOAD_LOCK, 'c');
  return $l && flock($l, LOCK_EX | ($wait ? 0 : LOCK_NB)) ? $l : null;
}

function offloadSync(): void
{
  if (offloadFw() !== 'fw4' || !is_file(OFFLOAD_RULE) || offloadUci('flow_offloading_hw') === '1' || !findPid()
      || !($lock = offloadLock(false))) {
    return;
  }
  clearstatcache();
  if (!is_file(OFFLOAD_RULE)) {
    return;
  }
  $old = (string)@file_get_contents(OFFLOAD_RULE);
  $n = offloadRuleStale($old, mangleRules(true));
  if ($n === null || (trim((string)@file_get_contents(OFFLOAD_FAIL)) === (string)$n && time() - (int)@filemtime(OFFLOAD_FAIL) < 21600)) {
    return;
  }
  if (!putSafe(OFFLOAD_RULE, offloadRuleText($n))) {
    @file_put_contents(OFFLOAD_FAIL, (string)$n);
    offloadLog('offload: nfqws2 now queues ' . ($n - 1) . ' packets, could not write ' . OFFLOAD_RULE . ', kept the old rule');
    return;
  }
  [$rc, $out] = offloadReload();
  if ($rc === 0 && offloadPlaced($n)) {
    @unlink(OFFLOAD_FAIL);
    offloadLog('offload: nfqws2 now queues ' . ($n - 1) . ' packets, rule updated to match');
    return;
  }
  @file_put_contents(OFFLOAD_FAIL, (string)$n);
  preg_match('/ct original packets < (\d+) accept /', $old, $m);
  $back = putSafe(OFFLOAD_RULE, $old) && offloadReload()[0] === 0 && offloadPlaced((int)$m[1]);
  offloadLog('offload: nfqws2 now queues ' . ($n - 1) . ' packets, the firewall did not take the new rule, '
    . ($back ? 'kept the old one' : 'and the old one could not be put back') . (trim($out) !== '' ? ': ' . offloadTail($out) : ''));
}

function offloadSaved(): ?array
{
  $d = json_decode((string)@file_get_contents(OFFLOAD_SAVED), true);
  return is_array($d) && isset($d['at']) ? $d : null;
}

function offloadInfo(): array
{
  $fw = offloadFw();
  if ($fw === null) {
    return ['fw' => null];
  }
  $sw = offloadUci('flow_offloading') === '1';
  $hw = offloadUci('flow_offloading_hw') === '1';
  $saved = offloadSaved();
  if ($saved && ($sw || $hw)) {
    @unlink(OFFLOAD_SAVED);
    $saved = null;
  }
  $acct = @file_get_contents('/proc/sys/net/netfilter/nf_conntrack_acct');
  $ours = $fw === 'fw4' && is_file(OFFLOAD_RULE);
  return ['fw' => $fw, 'sw' => $sw, 'hw' => $hw, 'ours' => $ours, 'since' => $ours ? (@filemtime(OFFLOAD_RULE) ?: null) : null,
    'n' => offloadPackets(), 'acct' => $acct === false || trim($acct) !== '0',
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

function offloadPlaced(?int $n = null): bool
{
  [$rc, $out] = runTimeout(['nft', 'list', 'chain', 'inet', 'fw4', 'forward'], 10);
  return $rc === 0 && str_contains($out, ($n === null ? '' : "packets < $n accept comment \"") . OFFLOAD_TAG);
}

// A matching file may still need a reload. Only undo changes made by this request.
function offloadInstall(string $file, int $n): void
{
  $old = is_file($file) ? @file_get_contents($file) : null;
  if ($old === false) {
    fail('Не удалось прочитать ' . $file);
  }
  $rule = offloadRuleText($n);
  if ($old !== $rule && !putSafe($file, $rule)) {
    fail('Не удалось записать ' . $file);
  }
  [$rc, $out] = offloadReload();
  if ($rc !== 0 || !offloadPlaced($n)) {
    if ($old !== $rule) {
      $restored = $old === null ? @unlink($file) : putSafe($file, $old);
      $back = $restored && offloadReload()[0] === 0;
      if ($back && $old === null) {
        [$rc2, $chain] = runTimeout(['nft', 'list', 'chain', 'inet', 'fw4', 'forward'], 10);
        $back = $rc2 === 0 && !str_contains($chain, OFFLOAD_TAG);
      } elseif ($back && str_contains($old, OFFLOAD_TAG) && preg_match('/ct original packets < (\d+) accept /', $old, $m)) {
        $back = offloadPlaced((int)$m[1]);
      }
      if (!$back) {
        fail('Межсетевой экран не принял правило, не удалось вернуть прежнее состояние ' . $file);
      }
    }
    fail('Межсетевой экран не принял правило' . (trim($out) !== '' ? ': ' . offloadTail($out) : ''));
  }
}

function offloadOn(): array
{
  offloadFw() === 'fw4' || fail('Своё правило ставится только на OpenWrt с межсетевым экраном fw4 (OpenWrt 22.03 и новее)');
  offloadUci('flow_offloading_hw') !== '1' || fail('С аппаратной разгрузкой правило ещё не проверено — выключите разгрузку');
  ($lock = offloadLock()) || fail('Не удалось открыть ' . OFFLOAD_LOCK);
  @unlink(OFFLOAD_FAIL);
  $n = offloadPackets();
  @mkdir(dirname(OFFLOAD_RULE), 0755, true);
  offloadInstall(OFFLOAD_RULE, $n);
  offloadLog('offload: rule added, the first ' . ($n - 1) . ' packets of every connection go to nfqws2 before the flowtable; offload settings unchanged (flow_offloading='
    . (offloadUci('flow_offloading') ?? 'unset') . ', flow_offloading_hw=' . (offloadUci('flow_offloading_hw') ?? 'unset') . ')');
  return offloadInfo();
}

function offloadOff(): array
{
  ($lock = offloadLock()) || fail('Не удалось открыть ' . OFFLOAD_LOCK);
  @unlink(OFFLOAD_FAIL);
  if (is_file(OFFLOAD_RULE)) {
    @unlink(OFFLOAD_RULE) || fail('Не удалось удалить ' . OFFLOAD_RULE);
    [$rc, $out] = offloadReload();
    $rc === 0 || fail('Правило удалено, но межсетевой экран не перезапустился: ' . offloadTail($out));
    offloadLog('offload: rule removed, offload settings unchanged');
  }
  return offloadInfo();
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
  $sw = offloadUci('flow_offloading');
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
  $s = offloadSaved();
  $s !== null || fail('Нечего возвращать: интерфейс разгрузку не выключал');
  ($e = offloadUciApply(['flow_offloading' => $s['sw'] ?? null, 'flow_offloading_hw' => $s['hw'] ?? null])) === null || fail('Разгрузка не вернулась: ' . $e);
  @unlink(OFFLOAD_SAVED);
  [$rc, $out] = offloadReload();
  $rc === 0 || fail('Настройки возвращены, но межсетевой экран не перезапустился: ' . offloadTail($out));
  offloadLog('offload: flow offloading restored (flow_offloading=' . ($s['sw'] ?? 'unset') . ', flow_offloading_hw=' . ($s['hw'] ?? 'unset') . ')');
  return offloadInfo();
}
