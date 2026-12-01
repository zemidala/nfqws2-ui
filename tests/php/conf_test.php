<?php
// Offline draft parsing: php tests/php/conf_test.php
define('API_FILE', __FILE__);
const CONF_VARS = ['NFQWS_ARGS_CUSTOM', 'NFQWS_EXTRA_ARGS', 'MODE_LIST', 'LOG_LEVEL'];
require __DIR__ . '/../../src/www/lib/conf.php';
require __DIR__ . '/../../src/www/lib/adapt.php';

$text = <<<'CONF'
# A multiline value followed by a reference to the previous assignment.
MODE_LIST='--hostlist=/etc/nfqws2/lists/user.list'
NFQWS_EXTRA_ARGS="${MODE_LIST}"
NFQWS_ARGS_CUSTOM="--filter-tcp=443
--payload=tls_client_hello"   # profile
NFQWS_ARGS_CUSTOM="$NFQWS_ARGS_CUSTOM --new --name=example"
CONF;

$values = confParse($text);
if ($values['NFQWS_EXTRA_ARGS'] !== $values['MODE_LIST']
  || $values['NFQWS_ARGS_CUSTOM'] !== "--filter-tcp=443\n--payload=tls_client_hello --new --name=example") {
  throw new RuntimeException('Unexpected values after expanding the draft');
}
if (confParse($text . "\nprintf '%s' test\n", $line) !== null || $line !== 7
  || confParse("MODE_LIST=\"missing quote\n") !== null) {
  throw new RuntimeException('Only complete assignments and comments are valid in a draft');
}
// Legacy configs must still work without rewriting their assignments.
foreach (['LOG_LEVEL=0', 'LOG_LEVEL=${LOG_LEVEL:-0}', 'export LOG_LEVEL=0', 'LOG_LEVEL=0;', 'export LOG_LEVEL="${LOG_LEVEL:-0}"; # log'] as $line) {
  $native = checkedConfValues("LOG_LEVEL=\n" . $line, $error);
  if (($native['LOG_LEVEL'] ?? null) !== '0') {
    throw new RuntimeException("Cannot validate $line on save");
  }
  if ((confParse($line)['LOG_LEVEL'] ?? null) !== '0') {
    throw new RuntimeException("Cannot preview $line");
  }
}
foreach (['' => '0', '0' => '0', '1' => '1'] as $value => $expected) {
  $line = "LOG_LEVEL=$value\n" . 'LOG_LEVEL="${LOG_LEVEL:-0}"';
  if (confParse($line)['LOG_LEVEL'] !== $expected) {
    throw new RuntimeException('Use the default only for an unset or empty variable');
  }
}
if (confParse('LOG_LEVEL=0; echo other', $badLine) !== null || $badLine !== 1) {
  throw new RuntimeException('A trailing semicolon must not allow a second command in a draft');
}
// Full shell syntax still works on save even when the preview cannot expand it.
$complex = 'LOG_LEVEL=${UNSET_TEST_VALUE:-"0"}';
if (confParse($complex) !== null || (checkedConfValues("UNSET_TEST_VALUE=\n" . $complex, $error)['LOG_LEVEL'] ?? null) !== '0') {
  throw new RuntimeException('An unavailable preview must not block a valid save');
}
foreach ([false, true] as $checkBinary) {
  $result = lintDraft([], "LOG_LEVEL=0; echo other\n", $checkBinary);
  if ($result['dry_run'] !== null || !str_contains($result['issues'][0]['msg'], 'Строка 1')) {
    throw new RuntimeException('An unsupported draft or import must stop before shell and binary checks');
  }
}
echo "ok: config assignments\n";
