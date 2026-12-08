import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { browserTargets, buildHostManifest, buildWrapper, hostManifestFileName, shQuote } from '../installer/paths.js';
import { commonClaudePaths, pickWindowsCandidate } from '../installer/find-claude.js';
import { EXTENSION_ORIGIN, HOST_NAME } from '../host/constants.js';

const posix = process.platform !== 'win32';

test('pastas de manifest no macOS seguem a documentação do Chrome', () => {
  const t = browserTargets('darwin', '/Users/ana');
  const byName = Object.fromEntries(t.map((x) => [x.name, x.dir]));
  assert.equal(byName['Google Chrome'], '/Users/ana/Library/Application Support/Google/Chrome/NativeMessagingHosts');
  assert.equal(byName['Chrome for Testing'], '/Users/ana/Library/Application Support/Google/ChromeForTesting/NativeMessagingHosts');
  assert.equal(byName['Chromium'], '/Users/ana/Library/Application Support/Chromium/NativeMessagingHosts');
  assert.ok(t.find((x) => x.name === 'Brave').unofficial);
});

test('pastas de manifest no Linux, respeitando XDG_CONFIG_HOME', () => {
  const t = browserTargets('linux', '/home/ana');
  assert.equal(t[0].dir, '/home/ana/.config/google-chrome/NativeMessagingHosts');
  assert.equal(t.find((x) => x.name === 'Chromium').dir, '/home/ana/.config/chromium/NativeMessagingHosts');
  const xdg = browserTargets('linux', '/home/ana', { XDG_CONFIG_HOME: '/cfg' });
  assert.equal(xdg[0].dir, '/cfg/google-chrome/NativeMessagingHosts');
});

test('chaves de registro no Windows (por usuário)', () => {
  const t = browserTargets('win32', 'C:\\Users\\ana');
  assert.equal(t[0].key, `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${HOST_NAME}`);
  assert.ok(t.every((x) => x.kind === 'registry' && x.key.startsWith('HKCU\\')));
});

test('sistema não suportado gera erro', () => {
  assert.throws(() => browserTargets('aix', '/'));
});

test('manifest do host', () => {
  const m = buildHostManifest('/repo/host/run-host.sh', EXTENSION_ORIGIN);
  assert.deepEqual(Object.keys(m).sort(), ['allowed_origins', 'description', 'name', 'path', 'type']);
  assert.equal(m.name, HOST_NAME);
  assert.equal(m.type, 'stdio');
  assert.deepEqual(m.allowed_origins, [EXTENSION_ORIGIN]);
  assert.ok(!m.allowed_origins[0].includes('*'));
  assert.equal(hostManifestFileName, `${HOST_NAME}.json`);
});

test('script do host no Windows', () => {
  const bat = buildWrapper('win32', 'C:\\Program Files\\nodejs\\node.exe', 'C:\\pt\\host\\host.js');
  assert.equal(bat, '@echo off\r\n"C:\\Program Files\\nodejs\\node.exe" "C:\\pt\\host\\host.js" %*\r\n');
});

test('aspas do sh', () => {
  assert.equal(shQuote("a b"), "'a b'");
  assert.equal(shQuote("it's"), "'it'\\''s'");
});

test('script do host no macOS/Linux roda com espaços e aspas no caminho', { skip: !posix }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "pt dir's "));
  try {
    const script = join(dir, 'echo args.js');
    await writeFile(script, 'console.log(JSON.stringify(process.argv.slice(2)))');
    const wrapper = join(dir, 'run-host.sh');
    await writeFile(wrapper, buildWrapper('darwin', process.execPath, script));
    await chmod(wrapper, 0o755);
    const out = await new Promise((resolve, reject) =>
      execFile(wrapper, [EXTENSION_ORIGIN, '--x=1'], (err, stdout) => (err ? reject(err) : resolve(stdout)))
    );
    assert.deepEqual(JSON.parse(out), [EXTENSION_ORIGIN, '--x=1']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Windows: prefere claude.exe a claude.cmd', () => {
  assert.equal(pickWindowsCandidate(['C:\\npm\\claude', 'C:\\npm\\claude.cmd', 'C:\\bin\\claude.exe']), 'C:\\bin\\claude.exe');
  assert.equal(pickWindowsCandidate(['C:\\npm\\claude', 'C:\\npm\\claude.cmd', '']), 'C:\\npm\\claude.cmd');
  assert.equal(pickWindowsCandidate(['C:\\npm\\claude']), null);
});

test('caminhos comuns do Claude Code são absolutos', () => {
  for (const p of commonClaudePaths('darwin', '/Users/ana')) assert.ok(p.startsWith('/'), p);
  for (const p of commonClaudePaths('win32', 'C:\\Users\\ana', { APPDATA: 'C:\\A' })) assert.match(p, /^C:\\/);
});

test('arquivos gerados pelo instalador não vão para o git', async () => {
  const gitignore = await readFile(new URL('../.gitignore', import.meta.url), 'utf8');
  for (const p of ['host/config.json', 'host/run-host.sh', 'host/run-host.bat', 'host/*.host.json', 'keys/']) {
    assert.ok(gitignore.includes(p), `falta ${p} no .gitignore`);
  }
});

test('pasta de instalação fica fora de pastas protegidas e do repositório', async () => {
  const { appDataDir } = await import('../installer/paths.js');
  assert.equal(appDataDir('darwin', '/Users/ana'), '/Users/ana/Library/Application Support/PersonalTracker');
  assert.equal(appDataDir('linux', '/home/ana'), '/home/ana/.local/share/personal-tracker');
  assert.equal(appDataDir('linux', '/home/ana', { XDG_DATA_HOME: '/d' }), '/d/personal-tracker');
  assert.equal(appDataDir('win32', 'C:\\Users\\ana', { LOCALAPPDATA: 'C:\\L' }), join('C:\\L', 'PersonalTracker'));
});

test('o host copiado é autossuficiente (só importa arquivos da lista)', async () => {
  const { HOST_FILES } = await import('../installer/paths.js');
  const { readdir } = await import('node:fs/promises');
  const sources = (await readdir(new URL('../host/', import.meta.url))).filter((f) => !f.startsWith('.'));
  assert.deepEqual([...sources].sort(), [...HOST_FILES].sort(), 'todo arquivo de host/ precisa estar em HOST_FILES');
  for (const f of HOST_FILES.filter((x) => x.endsWith('.js'))) {
    const src = await readFile(new URL(`../host/${f}`, import.meta.url), 'utf8');
    for (const [, spec] of src.matchAll(/from '([^']+)'/g)) {
      if (spec.startsWith('node:')) continue;
      assert.ok(spec.startsWith('./') && HOST_FILES.includes(spec.slice(2)), `${f} importa ${spec}`);
    }
  }
});
