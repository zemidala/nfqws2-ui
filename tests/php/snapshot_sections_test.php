<?php
define('API_FILE', __FILE__);
define('UI_CONF_DIR', sys_get_temp_dir() . '/nfqws-ui-sections-' . bin2hex(random_bytes(6)));
define('UI_SETTINGS', UI_CONF_DIR . '/settings.json');
require __DIR__ . '/../../src/www/lib/snapshots.php';

function check(bool $ok, string $msg): void
{
  if (!$ok) {
    throw new RuntimeException($msg);
  }
}

$old = json_encode(['monitor' => ['enabled' => true, 'sites' => ['a.org']], 'notify' => ['tg_token' => 'secret-1', 'tg_chat' => '42'],
  'list_order' => ['b.list', 'a.list'], 'session' => 604800, 'seen' => null, 'secret-key-name' => 1]);
$cur = json_encode(['monitor' => ['enabled' => true, 'sites' => ['a.org', 'b.org']], 'notify' => ['tg_token' => 'secret-2', 'tg_chat' => '42'],
  'list_order' => ['b.list', 'a.list'], 'session' => '604800', 'dns_only' => true, 'another-odd-key' => 2]);

$s = snapSettingsSections($old, $cur);
check($s === ['*', 'dns_only', 'monitor', 'notify', 'seen', 'session'], 'Changed, added, removed and retyped sections, unknown ones as *: ' . json_encode($s));
check(!str_contains(json_encode($s), 'secret') && !str_contains(json_encode($s), 'odd'), 'No value and no unknown key name may leave the server');
check(snapSettingsSections($old, $old) === [], 'The same file has no changed sections');
check(snapSettingsSections(json_encode(['monitor' => 1, 'seen' => 2]), json_encode(['monitor' => 1, 'seen' => 2], JSON_PRETTY_PRINT)) === [], 'Only the layout changed');
check(snapSettingsSections(json_encode(['notify' => ['tg_token' => 'a', 'tg_chat' => 'b']]), json_encode(['notify' => ['tg_chat' => 'b', 'tg_token' => 'a']])) === [],
  'Key order inside a section is not a change');
check(snapSettingsSections(json_encode(['list_order' => ['a', 'b']]), json_encode(['list_order' => ['b', 'a']])) === ['list_order'], 'List order is a change');
check(snapSettingsSections('{"problems_hide":{}}', '{"problems_hide":[]}') === ['problems_hide'], 'An empty object and an empty list differ');
check(snapSettingsSections('{"monitor":{"interval":30}}', '{"monitor":{"interval":30.0}}') === [], '30 and 30.0 are the same setting');
check(snapSettingsSections('{"monitor":{"interval":30}}', '{"monitor":{"interval":"30"}}') === ['monitor'], 'A number and a string differ');
check(snapSettingsSections($old, null) === ['*', 'list_order', 'monitor', 'notify', 'seen', 'session'], 'No current file: every section of the snapshot');
check(snapSettingsSections('not json', $cur) === null, 'A broken snapshot file gives no sections');
check(snapSettingsSections($old, '[1,2]') === null && snapSettingsSections($old, '[]') === null, 'A list is not a settings object');
check(snapSettingsSections('{}', '{}') === [], 'Empty settings on both sides');
check(snapSettingsSections(json_encode(['7' => 1]), json_encode(['7' => 2])) === ['*'], 'A numeric key is unknown');
echo "snapshot sections: ok\n";
