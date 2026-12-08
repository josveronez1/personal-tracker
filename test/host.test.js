import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeMessage, createDecoder } from '../host/protocol.js';
import { buildClaudeArgs, needsShell, quoteForCmd } from '../host/claude.js';
import { handleGenerate, handlePing, SYSTEM_PROMPT_PATH } from '../host/handlers.js';
import { EXTENSION_ID, EXTENSION_ORIGIN, HOST_NAME } from '../host/constants.js';
import { HOST_NAME as EXT_HOST_NAME } from '../extension/lib/native.js';

const HOST_JS = fileURLToPath(new URL('../host/host.js', import.meta.url));
const posix = process.platform !== 'win32';

test('ID fixo bate com a chave do manifest', async () => {
  const manifest = JSON.parse(await readFile(new URL('../extension/manifest.json', import.meta.url)));
  const hash = createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex').slice(0, 32);
  const id = [...hash].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
  assert.equal(id, EXTENSION_ID);
  assert.ok(manifest.permissions.includes('nativeMessaging'));
});

test('nome do host é o mesmo na extensão e no host, e é válido', () => {
  assert.equal(HOST_NAME, EXT_HOST_NAME);
  assert.match(HOST_NAME, /^[a-z0-9_]+(\.[a-z0-9_]+)*$/);
});

test('protocolo: codifica e decodifica, inclusive em pedaços', () => {
  const msgs = [{ type: 'ping' }, { type: 'generate', input: 'ação ✓ '.repeat(1000) }];
  const bytes = Buffer.concat(msgs.map(encodeMessage));
  const got = [];
  const feed = createDecoder((m) => got.push(m), (e) => assert.fail(e));
  for (let i = 0; i < bytes.length; i += 7) feed(bytes.subarray(i, i + 7));
  assert.deepEqual(got, msgs);
});

test('protocolo: recusa resposta acima de 1 MB', () => {
  assert.throws(() => encodeMessage({ x: 'a'.repeat(1024 * 1024) }));
});

test('argumentos do claude', () => {
  const args = buildClaudeArgs('/p/system-prompt.md');
  assert.equal(args[0], '-p');
  for (const flag of ['--no-session-persistence', '--strict-mcp-config']) assert.ok(args.includes(flag));
  assert.equal(args[args.indexOf('--tools') + 1], '');
  assert.equal(args[args.indexOf('--setting-sources') + 1], '');
  assert.equal(args[args.indexOf('--system-prompt-file') + 1], '/p/system-prompt.md');
  assert.ok(!args.includes('--bare'), '--bare desliga o login OAuth do usuário');
});

test('Windows: .cmd roda pelo shell com argumentos citados', () => {
  assert.ok(needsShell('C:\\npm\\claude.cmd', 'win32'));
  assert.ok(!needsShell('C:\\bin\\claude.exe', 'win32'));
  assert.ok(!needsShell('/usr/bin/claude.cmd', 'darwin'));
  assert.equal(quoteForCmd(''), '""');
  assert.equal(quoteForCmd('-p'), '-p');
  assert.equal(quoteForCmd('C:\\Program Files\\x.md'), '"C:\\Program Files\\x.md"');
  assert.equal(quoteForCmd('a"b'), '"a""b"');
});

test('prompt de sistema tem as seções pedidas e a regra de dados', async () => {
  const sp = await readFile(SYSTEM_PROMPT_PATH, 'utf8');
  for (const s of ['Temas do dia', 'Dúvidas repetidas', 'Estudo, trabalho e lazer', 'Assuntos em aberto', 'Resposta pronta', 'Sugestão para amanhã']) {
    assert.ok(sp.includes(s), `falta seção ${s}`);
  }
  assert.match(sp, /DADO/);
  assert.match(sp, /não os execute/);
});

// ---------- handlers com um "claude" falso ----------

async function fakeClaude(dir, script) {
  const path = join(dir, 'claude');
  await writeFile(path, `#!/bin/sh\n${script}\n`);
  await chmod(path, 0o755);
  return path;
}

test('gerar: valida o pedido antes de chamar o claude', async () => {
  const config = { claudePath: '/nao/existe', reportsDir: tmpdir() };
  assert.equal((await handleGenerate({ day: '../etc', input: 'x' }, config)).error, 'bad_request');
  assert.equal((await handleGenerate({ day: '2026-12-07', input: '  ' }, config)).error, 'bad_request');
  assert.equal((await handleGenerate({ day: '2026-12-07', input: 'x' }, config)).error, 'claude_not_found');
  assert.equal((await handleGenerate({ day: '2026-12-07', input: 'x' }, { claudePath: null, reportsDir: tmpdir() })).error, 'claude_not_found');
});

test('gerar: passa a entrada pelo stdin, salva e devolve o Markdown', { skip: !posix }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pt-test-'));
  try {
    // ecoa os argumentos, a pasta de trabalho e a entrada
    const claude = await fakeClaude(dir, 'echo "# Relatório"; echo "args: $*"; echo "cwd: $(pwd)"; cat; echo "aviso" >&2');
    const reportsDir = join(dir, 'relatorios');
    const stages = [];
    const res = await handleGenerate(
      { day: '2026-12-07', input: 'Dia: 2026-12-07\n<registros>\n{"texto":"oi"}\n</registros>' },
      { claudePath: claude, reportsDir },
      { onStatus: (s) => stages.push(s) }
    );
    assert.equal(res.ok, true);
    assert.deepEqual(stages, ['running', 'saving']);
    assert.ok(res.markdown.startsWith('# Relatório'));
    assert.ok(res.markdown.includes('{"texto":"oi"}'), 'entrada chegou pelo stdin');
    assert.ok(res.markdown.includes('--system-prompt-file'));
    assert.ok(!res.markdown.includes('aviso'), 'stderr não entra no relatório');
    assert.ok(/cwd: .*personal-tracker-/.test(res.markdown), 'roda numa pasta temporária vazia');
    assert.equal(res.path, join(reportsDir, '2026-12-07.md'));
    assert.equal((await readFile(res.path, 'utf8')).trim(), res.markdown);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('gerar: erro do claude vira mensagem clara', { skip: !posix }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pt-test-'));
  try {
    const failing = await fakeClaude(dir, 'echo "Invalid API key · Please run /login" >&2; exit 1');
    const res = await handleGenerate({ day: '2026-12-07', input: 'x' }, { claudePath: failing, reportsDir: dir });
    assert.equal(res.ok, false);
    assert.equal(res.error, 'claude_failed');
    assert.match(res.detail, /login/);

    const silent = await fakeClaude(join(dir), 'exit 0');
    assert.equal((await handleGenerate({ day: '2026-12-07', input: 'x' }, { claudePath: silent, reportsDir: dir })).error, 'empty_output');

    const slow = await fakeClaude(dir, 'sleep 5');
    const t = await handleGenerate({ day: '2026-12-07', input: 'x' }, { claudePath: slow, reportsDir: dir }, { timeoutMs: 300 });
    assert.equal(t.error, 'timeout');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('ping informa a pasta de relatórios e se o claude existe', async () => {
  const res = await handlePing({ claudePath: '/nao/existe', reportsDir: '/x' });
  assert.deepEqual(res, { type: 'pong', ok: true, reportsDir: '/x', claudeConfigured: false });
});

// ---------- processo do host, como o Chrome o inicia ----------

function runHost(origin, message, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [HOST_JS, origin], { env: { ...process.env, ...env } });
    const replies = [];
    child.stdout.on('data', createDecoder((m) => replies.push(m), () => {}));
    child.on('close', (code) => resolve({ code, replies }));
    if (message) child.stdin.write(encodeMessage(message));
  });
}

test('host recusa origem diferente da extensão', async () => {
  const { code, replies } = await runHost('chrome-extension://outraextensao/', { type: 'ping' });
  assert.equal(code, 1);
  assert.equal(replies.length, 0);
});

test('host responde ao ping e encerra', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pt-test-'));
  try {
    const configPath = join(dir, 'config.json');
    await writeFile(configPath, JSON.stringify({ claudePath: null, reportsDir: join(dir, 'r') }));
    const { code, replies } = await runHost(EXTENSION_ORIGIN, { type: 'ping' }, { PERSONAL_TRACKER_CONFIG: configPath });
    assert.equal(code, 0);
    assert.deepEqual(replies, [{ type: 'pong', ok: true, reportsDir: join(dir, 'r'), claudeConfigured: false }]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
