import { test, expect } from '../fixtures.mjs';

const conf = (args) => `ISP_INTERFACE="br-lan"\nNFQWS_BASE_ARGS="--qnum=300"\nNFQWS_ARGS="${args.join('\n            ')}"\nNFQWS_ARGS_QUIC=""\nNFQWS_ARGS_UDP=""\nNFQWS_EXTRA_ARGS=""\n`;
const head = ['--filter-tcp=443', '--filter-l7=tls', '--payload=all'];
const strategies = ['--payload=tls_client_hello', '--lua-desync=multisplit:pos=1:strategy=1', '--lua-desync=fake:blob=0x00000000:strategy=2'];
const note = (r) => r.issues.find((x) => x.fix?.op === 'insert_after');

test('--in-range перед learn без --in-range=x после него — замечание с исправлением', async ({ app }) => {
  await app.open('#/');
  const open = await app.api('lint_raw', { content: conf([...head, '--in-range=-s34228', '--lua-desync=learn:fails=2:time=300', ...strategies]) });
  const n = note(open);
  expect(n, 'замечание есть').toBeTruthy();
  expect(n.level).toBe('info');
  expect(n.var).toBe('NFQWS_ARGS');
  expect(n.tok).toBe(4);
  expect(n.msg).toContain('--in-range=-s34228');
  expect(n.msg).toContain('после learn нужен --in-range=x');
  expect(n.fix).toMatchObject({ tok: '--in-range=x', label: 'Добавить --in-range=x' });

  const closed = await app.api('lint_raw', { content: conf([...head, '--in-range=-s34228', '--lua-desync=learn:fails=2:time=300', '--in-range=x', ...strategies]) });
  expect(note(closed), 'с --in-range=x замечания нет').toBeFalsy();

  const v144 = await app.api('lint_raw', { content: conf([...head, '--in-range=-s5556', '--lua-desync=circular:fails=2:time=300:retrans=3:nld=2', '--in-range=x', ...strategies]) });
  expect(note(v144), 'стандартный конфиг 1.4.4 — без замечания').toBeFalsy();

  const none = await app.api('lint_raw', { content: conf([...head, '--lua-desync=circular:fails=2:time=300', ...strategies]) });
  expect(note(none), 'без --in-range замечания нет').toBeFalsy();
});
