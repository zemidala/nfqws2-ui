<?php
// Simulate failure on either side of applying a DNS change, without contacting a router.
const API_FILE = __FILE__;
define('UI_CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-dns-' . bin2hex(random_bytes(6)));
require __DIR__ . '/../../src/www/lib/dnsset.php';

function ndmcPath(): string { return 'sh ' . escapeshellarg(UI_CONF_DIR . '/ndmc'); }
function dnsLocalServers(): array { return ['router' => '192.0.2.53']; }
function dnsUdp(...$args): array { return ['ok' => true, 'rcode' => 0]; }
function checkCache(string $name): array { return $GLOBALS['cache'][$name] ?? []; }
function saveCheckCache(string $name, array $data): bool
{
  $GLOBALS['cache'][$name] = $data;
  $GLOBALS['steps'][] = dnsSetView()['step'];
  return true;
}
function putSafe(string $file, string $data): bool
{
  $job = json_decode($data, true);
  $GLOBALS['attempts'][] = $job['state'];
  if ($job['state'] === $GLOBALS['reject']) {
    return false;
  }
  return file_put_contents($file, $data) === strlen($data);
}

mkdir(UI_CONF_DIR, 0700);
try {
  file_put_contents(UI_CONF_DIR . '/ndmc', <<<'SH'
cd "$(dirname "$0")" || exit 1
case "$2" in
  'show running-config')
    echo dns-proxy
    if [ -f applied ]; then echo ' tls upstream 192.0.2.1 853 sni dns.example'; fi ;;
  'show dns-proxy') echo 'dns_server = 127.0.0.1:5053 test # 192.0.2.1' ;;
  'dns-proxy tls upstream '*) echo apply >> actions; touch applied ;;
  'no dns-proxy tls upstream '*) [ ! -f blocked ] || exit 1; echo undo >> actions; rm -f applied ;;
  *) exit 1 ;;
esac
SH);
  $job = ['state' => 'working', 'kind' => 'keenetic', 'started' => time(), 'name' => 'test', 'step' => 'start',
    'target' => ['dot' => 'dns.example', 'doh' => '', 'ip' => '192.0.2.1'], 'remove' => []];
  $reject = 'working';
  file_put_contents(DNSSET_FILE, json_encode($job));
  dnsSetJob();
  if (file_exists(UI_CONF_DIR . '/actions') || dnsSetData()['state'] !== 'failed') {
    throw new RuntimeException('Do not apply DNS without a saved rollback');
  }
  $reject = 'pending';
  $attempts = $steps = [];
  file_put_contents(DNSSET_FILE, json_encode($job));
  dnsSetJob();
  if (file_get_contents(UI_CONF_DIR . '/actions') !== "apply\nundo\n" || dnsSetData()['state'] !== 'failed'
    || $attempts !== ['working', 'pending', 'failed'] || count(array_unique($steps)) !== 2) {
    throw new RuntimeException('Roll back if pending cannot be saved and keep progress in RAM');
  }
  touch(UI_CONF_DIR . '/blocked');
  file_put_contents(DNSSET_FILE, json_encode($job));
  dnsSetJob();
  $saved = dnsSetData();
  if ($saved['state'] !== 'working' || $saved['before'] !== [] || !file_exists(UI_CONF_DIR . '/applied')) {
    throw new RuntimeException('Do not discard recovery data if undo fails');
  }
  unlink(UI_CONF_DIR . '/blocked');
  dnsSetRecover($saved);
  if (dnsSetData()['state'] !== 'failed' || file_exists(UI_CONF_DIR . '/applied')) {
    throw new RuntimeException('Retry recovery from the saved DNS configuration');
  }
  $job['started']++;
  if (dnsSetView($job)['step'] !== 'start' || dnsSetSave(['error' => "\xff"]) || dnsSetData()['state'] !== 'failed') {
    throw new RuntimeException('Do not reuse stale progress or replace a job on encoding failure');
  }
} finally {
  foreach (glob(UI_CONF_DIR . '/*') as $path) {
    unlink($path);
  }
  rmdir(UI_CONF_DIR);
}
echo "ok: save DNS rollback before changes and recover on a failed pending write\n";
