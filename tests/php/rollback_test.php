<?php
// Missing history or a failed restart must leave the working state unconfirmed.
define('API_FILE', __FILE__);
define('UI_CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-rollback-test-' . bin2hex(random_bytes(6)));
define('CONF_DIR', UI_CONF_DIR);
define('LISTS_DIR', CONF_DIR . '/lists');
require __DIR__ . '/../../src/www/lib/fixes.php';

function configWriteLock() { return true; }
function beforeChange(string $note): void {}
function historyScan(string $source, string $note): void {}
function histObjGet(string $hash): ?string { return $GLOBALS['previous']; }
function serviceRun(string $action): array
{
  $GLOBALS['pid'] = match ($GLOBALS['restart']) {
    'new' => 124,
    'old' => 123,
    default => null,
  };
  return [$GLOBALS['restart'] === 'failed' ? 1 : 0, '', null];
}
function findPid(): ?int { return $GLOBALS['pid']; }
function putSafe(string $path, string $data, bool $preserve = false): bool
{
  $GLOBALS['written'][$path] = $data;
  return $path !== PENDING_FILE || file_put_contents($path, $data) !== false;
}

$beforeBoot = ['state' => 'checking', 'boot' => 'boot-one', 'deadline' => time() + 180];
if (dirname(PENDING_FILE) !== UI_CONF_DIR || pendingDue($beforeBoot, 60, 'boot-one')
  || !pendingDue($beforeBoot, 60, 'boot-two') || pendingDue(['state' => 'confirmed'] + $beforeBoot, 60, 'boot-two')) {
  throw new RuntimeException('A reboot should expire only an unconfirmed restart');
}

mkdir(UI_CONF_DIR, 0700, true);
try {
  if (!pendingSave($beforeBoot) || pendingGet() !== $beforeBoot) {
    throw new RuntimeException('Pending restart should survive a fresh read from disk');
  }
  $expired = ['deadline' => time() - 3] + $beforeBoot;
  if (!pendingDue($expired, 0, 'boot-one') || pendingDue($expired, 60, 'boot-one')) {
    throw new RuntimeException('The deadline and the cron grace period should be respected');
  }
  $conf = CONF_DIR . '/nfqws2.conf';
  $old = "TCP_PORTS=443\n";
  foreach ([[null, 'new'], [$old, 'failed'], [$old, 'old'], [$old, 'new']] as [$previous, $restart]) {
    $pid = 123;
    $written = [];
    $pending = ['versions' => [$conf => md5($old)]];
    doRollback($pending, 'тест');
    $ok = $previous !== null && $restart === 'new';
    if (isset($written[CONFIRM_FILE]) !== $ok || $pending['state'] !== ($ok ? 'rolled_back' : 'rollback_failed')) {
      throw new RuntimeException('Unexpected rollback result');
    }
  }
} finally {
  @unlink(PENDING_FILE);
  if (is_dir(UI_CONF_DIR)) {
    rmdir(UI_CONF_DIR);
  }
}
echo "ok: verify rollback before confirming\n";
