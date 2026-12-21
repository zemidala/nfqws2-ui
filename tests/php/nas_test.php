<?php
// Use the generated receiver in a temporary directory instead of connecting to a NAS.
define('API_FILE', __FILE__);
define('ROOT', sys_get_temp_dir() . '/nfqws-ui-nas-test-' . bin2hex(random_bytes(6)));
define('CONF_DIR', ROOT . '/etc/nfqws2');
define('CONF_FILE', CONF_DIR . '/nfqws2.conf');
define('LISTS_DIR', CONF_DIR . '/lists');
define('SNAP_DIR', CONF_DIR . '/.snapshots');
define('UI_CONF_DIR', ROOT . '/etc/nfqws-ui');
define('CACHE_DIR', ROOT . '/cache');
define('UI_SETTINGS', UI_CONF_DIR . '/settings.json');
define('JOB_PATH', ROOT . '/bin:/opt/bin:/opt/sbin:/usr/bin:/bin');
function ldate(string $fmt): string { return date($fmt); }
function binPath(string $bin): ?string { return is_file(ROOT . "/bin/$bin") ? ROOT . "/bin/$bin" : null; }
function fail(string $msg, int $code = 400): void { throw new RuntimeException($msg, $code); }
require __DIR__ . '/../../src/www/lib/snapshots.php';

mkdir(LISTS_DIR, 0700, true);
mkdir(UI_CONF_DIR, 0700, true);
mkdir(ROOT . '/bin', 0700);
mkdir(ROOT . '/old', 0700);
mkdir(ROOT . '/new', 0700);
try {
  mkdir(ROOT . '/.ssh', 0700);
  $otherKey = 'ssh-ed25519 BBBB other-key';
  $keys = ROOT . '/.ssh/authorized_keys';
  file_put_contents($keys, 'command="sh .nfqws-ui-store.sh /old",restrict ssh-ed25519 AAAA old-label' . "\n" . $otherKey . "\n");
  exec('HOME=' . escapeshellarg(ROOT) . ' sh -c ' . escapeshellarg(remoteSetupCmd(ROOT . '/new', 'ssh-ed25519 AAAA nfqws2-ui')), $out, $rc);
  if ($rc !== 0 || file($keys, FILE_IGNORE_NEW_LINES) !== [
    $otherKey, 'command="sh .nfqws-ui-store.sh ' . ROOT . '/new",restrict ssh-ed25519 AAAA nfqws2-ui',
  ]) {
    throw new RuntimeException('Changing the folder must replace only the line for this key');
  }
  file_put_contents(ROOT . '/receiver.sh', remoteScript());
  file_put_contents(ROOT . '/bin/ssh', <<<'SH'
#!/bin/sh
root=${0%/*}/..
for command do :; done
if [ "$command" = list ]; then
  echo list >> "$root/lists"
  [ ! -f "$root/list-fails" ] || exit 1
fi
if [ "$command" = ping ] && [ -f "$root/legacy-ping" ]; then
  echo ok
  exit
fi
SSH_ORIGINAL_COMMAND="$command" exec sh "$root/receiver.sh" "$(cat "$root/destination")"
SH);
  chmod(ROOT . '/bin/ssh', 0700);
  file_put_contents(REMOTE_KEY, 'fixture');
  $entries = [];
  foreach ([443, 8443, 9443] as $port) {
    file_put_contents(CONF_FILE, "TCP_PORTS=$port\n");
    $entries[] = snapshotCreate('тест', false);
  }
  [$legacy, $move, $latest] = $entries;
  $legacyName = $legacy['id'] . '.tar.gz';
  $moveName = $move['id'] . '.tar.gz';
  $legacyFile = snapFileOf($legacy['id']);
  $moveFile = snapFileOf($move['id']);
  $latestFile = snapFileOf($latest['id']);
  $legacyHash = hash_file('sha256', $legacyFile);
  $moveHash = hash_file('sha256', $moveFile);
  rename($legacyFile, ROOT . '/old/' . $legacyName);
  copy($moveFile, ROOT . '/old/' . $moveName);
  $entries[0]['local'] = false;
  $entries[0]['remote'] = $entries[1]['remote'] = true;
  snapSaveIndex($entries);
  $old = ['enabled' => true, 'host' => 'nas.example', 'user' => 'backups', 'port' => 22, 'dir' => ROOT . '/old', 'keep_local' => 1];
  $new = array_replace($old, ['dir' => ROOT . '/new']);
  saveUiSettings(['snapshots' => ['remote' => $old]]);
  file_put_contents(ROOT . '/destination', $old['dir']);
  touch(ROOT . '/legacy-ping');
  if (!snapAvailable($legacy['id']) || hash_file('sha256', snapArchive($legacy['id'])) !== $legacyHash || !snapRememberNas($old)) {
    throw new RuntimeException('An archive marked by an older version must remain readable at its original location');
  }
  $idx = snapIndex();
  snapPrune($idx);
  if (!is_file($moveFile) || snapOnNas($idx[1], remoteDest($old))) {
    throw new RuntimeException('A legacy mark alone must never permit pruning');
  }

  saveUiSettings(['snapshots' => ['remote' => $new]]);
  if (snapAvailable($legacy['id']) || remotePush()['error'] === null || !is_file($moveFile)) {
    throw new RuntimeException('A legacy receiver cannot confirm the new folder');
  }
  unlink(ROOT . '/legacy-ping');
  if (remotePush()['error'] === null || !is_file($moveFile)) {
    throw new RuntimeException('A receiver still configured for the old folder must not allow pruning');
  }

  rename(ROOT . '/bin/ssh', ROOT . '/bin/dbclient');
  file_put_contents(ROOT . '/destination', $new['dir']);
  $remoteFile = $new['dir'] . '/' . $moveName;
  copy($latestFile, $remoteFile);
  $result = remotePush();
  $uploaded = $new['dir'] . '/' . basename($latestFile);
  if (!str_contains($result['error'] ?? '', $moveName) || remoteState()['error'] !== $result['error']
    || !is_file($moveFile) || snapOnNas(snapIndex()[1], remoteDest($new))
    || hash_file('sha256', $remoteFile) !== hash_file('sha256', $latestFile)) {
    throw new RuntimeException('Report the conflicting name and keep both archives intact');
  }
  $index = json_decode(file_get_contents($new['dir'] . '/index.json'), true);
  if ($result['sent'] !== 1 || !snapOnNas($index[2], remoteDest($new))
    || hash_file('sha256', $uploaded) !== hash_file('sha256', $latestFile)) {
    throw new RuntimeException('A name conflict must not block later archives or the index');
  }
  copy($moveFile, $remoteFile);
  $result = remotePush();
  if ($result['error'] !== null || $result['sent'] !== 1 || is_file($moveFile) || !is_file($latestFile)
    || hash_file('sha256', snapArchive($move['id'])) !== $moveHash || !is_file($new['dir'] . '/index.json')) {
    throw new RuntimeException('Only a matching copy at the new location may replace a local archive: ' . json_encode($result));
  }
  file_put_contents(ROOT . '/destination', $old['dir']);
  saveUiSettings(['snapshots' => ['remote' => $old]]);
  if (hash_file('sha256', snapArchive($legacy['id'])) !== $legacyHash
    || hash_file('sha256', snapArchive($move['id'])) !== $moveHash) {
    throw new RuntimeException('Changing back must make old copies available again');
  }
  if (is_file(ROOT . '/lists')) {
    throw new RuntimeException('Do not list the new folder for copies at the old destination');
  }

  // An upgrade can leave both unbound and destination-bound NAS-only entries.
  $entries = snapIndex();
  $entries[1]['remote'] = true;
  unset($entries[1]['remote_legacy']);
  $entries[2]['remote'] = true;
  snapSaveIndex($entries);
  $sameSize = str_repeat('x', $latest['size']);
  file_put_contents($old['dir'] . '/' . basename($latestFile), $sameSize);
  touch(ROOT . '/legacy-ping');
  touch(ROOT . '/list-fails');
  remotePush();
  if (snapOnNas(snapIndex()[0], remoteDest($old))) {
    throw new RuntimeException('A failed listing must leave legacy entries unconfirmed');
  }
  unlink(ROOT . '/list-fails');
  file_put_contents($old['dir'] . '/' . $moveName, 'short');
  $result = remotePush();
  $idx = snapIndex();
  if (!snapOnNas($idx[0], remoteDest($old)) || snapOnNas($idx[0], remoteDest($new))
    || snapOnNas($idx[1], remoteDest($old)) || snapOnNas($idx[2], remoteDest($old))
    || !is_file($latestFile) || !str_contains($result['error'] ?? '', basename($latestFile))) {
    throw new RuntimeException('Only a matching NAS-only entry at this destination may be counted from the list');
  }
  copy($new['dir'] . '/' . $moveName, $old['dir'] . '/' . $moveName);
  remotePush();
  $index = json_decode(file_get_contents($old['dir'] . '/index.json'), true);
  if (!snapOnNas($index[1], remoteDest($old)) || snapOnNas(array_replace($index[1], ['local' => true]), remoteDest($old))) {
    throw new RuntimeException('A listed archive must never authorize pruning a local copy');
  }
  remotePush();
  if (is_file(UI_CONF_DIR . '/remote.json') || !is_file(CACHE_DIR . '/remote.json')) {
    throw new RuntimeException('NAS check times must stay off the configuration volume');
  }
  if (count(file(ROOT . '/lists')) !== 3) {
    throw new RuntimeException('List once per push and stop listing after migration');
  }
} finally {
  exec('rm -rf ' . escapeshellarg(ROOT));
}
echo "ok: verify copies of snapshots at the selected NAS destination\n";
