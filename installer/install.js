#!/usr/bin/env node
// Registra o host de Native Messaging do Personal Tracker.
//
// Uso: node installer/install.js [--claude <caminho>] [--reports-dir <pasta>]
//
// O que faz:
//   1. confere a versão do Node e localiza o Claude Code;
//   2. copia o host para a pasta de dados do aplicativo (fora do repositório)
//      e grava lá config.json com os caminhos completos (o Chrome pode não herdar o PATH);
//   3. cria o script que o Chrome executa (run-host.sh ou run-host.bat);
//   4. registra o host nos navegadores Chromium encontrados;
//   5. testa o host com um "ping".

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, copyFile, mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { EXTENSION_ID, EXTENSION_ORIGIN, HOST_NAME } from '../host/constants.js';
import { DEFAULT_REPORTS_DIR } from '../host/handlers.js';
import { createDecoder, encodeMessage } from '../host/protocol.js';
import { browserTargets, buildHostManifest, buildWrapper, hostManifestFileName, HOST_FILES } from './paths.js';
import { claudeVersion, findClaude } from './find-claude.js';
import { CONFIG_PATH, HOST_DIR, HOST_SCRIPT, REPO_DIR, SOURCE_HOST_DIR, WRAPPER_PATH, color, fail, reg } from './common.js';

const MIN_NODE = 18;
const platform = process.platform;
const home = homedir();

const { values: opts } = parseArgs({
  options: {
    claude: { type: 'string' },
    'reports-dir': { type: 'string' },
    help: { type: 'boolean', short: 'h' }
  }
});

if (opts.help) {
  console.log(`Uso: node installer/install.js [opções]

  --claude <caminho>       caminho do executável do Claude Code (se não for achado sozinho)
  --reports-dir <pasta>    onde salvar os relatórios (padrão: ${DEFAULT_REPORTS_DIR})
  -h, --help               mostra esta ajuda`);
  process.exit(0);
}

console.log('Personal Tracker: instalando o conector com o Claude Code\n');

// 1. Dependências -------------------------------------------------------------

if (!['darwin', 'linux', 'win32'].includes(platform)) fail(`sistema não suportado (${platform}).`);

const nodeMajor = Number(process.versions.node.split('.')[0]);
if (nodeMajor < MIN_NODE) {
  fail(`o Node ${process.versions.node} é antigo demais.`, `Instale o Node ${MIN_NODE} ou mais novo: https://nodejs.org`);
}
const nodePath = process.execPath;
console.log(`${color.ok('✓')} Node ${process.versions.node} ${color.dim(nodePath)}`);

if (opts.claude && !isAbsolute(opts.claude)) fail('--claude precisa ser um caminho completo.');
const claudePath = await findClaude({ platform, home, override: opts.claude });
if (!claudePath) {
  fail(
    opts.claude ? `não existe nada em ${opts.claude}.` : 'o Claude Code não foi encontrado.',
    [
      'Instale o Claude Code e entre na sua conta (rode "claude" uma vez no terminal):',
      '  https://code.claude.com/docs/en/setup',
      'Se ele já está instalado, informe o caminho: node installer/install.js --claude /caminho/do/claude',
      '(descubra com "which claude" no macOS/Linux ou "where claude" no Windows).',
      'Sem o Claude Code, a extensão funciona normalmente e você pode exportar o dia em Markdown.'
    ].join('\n')
  );
}
const version = await claudeVersion(claudePath, platform);
if (!version) {
  fail(
    `o Claude Code em ${claudePath} não respondeu a "--version".`,
    'Confira se ele abre no terminal. Se houver mais de uma instalação, use --claude <caminho>.'
  );
}
console.log(`${color.ok('✓')} Claude Code ${version} ${color.dim(claudePath)}`);

const reportsDir = resolve(opts['reports-dir'] || DEFAULT_REPORTS_DIR);
try {
  await mkdir(reportsDir, { recursive: true });
} catch (err) {
  fail(`não foi possível criar a pasta de relatórios ${reportsDir}: ${err.message}`);
}
console.log(`${color.ok('✓')} Relatórios em ${reportsDir}`);

// 2 e 3. Cópia do host, configuração e script ----------------------------------

try {
  await mkdir(HOST_DIR, { recursive: true });
  for (const f of HOST_FILES) await copyFile(join(SOURCE_HOST_DIR, f), join(HOST_DIR, f));
  await writeFile(join(HOST_DIR, 'package.json'), JSON.stringify({ type: 'module', private: true }) + '\n');
} catch (err) {
  fail(`não foi possível copiar o host para ${HOST_DIR}: ${err.message}`);
}
console.log(`${color.ok('✓')} Host copiado para ${HOST_DIR}`);

const wrapperPath = WRAPPER_PATH(platform);
await writeFile(
  CONFIG_PATH,
  JSON.stringify({ version: 1, nodePath, claudePath, reportsDir, installedAt: new Date().toISOString() }, null, 2) + '\n'
);
await writeFile(wrapperPath, buildWrapper(platform, nodePath, HOST_SCRIPT));
if (platform !== 'win32') await chmod(wrapperPath, 0o755);

const manifest = JSON.stringify(buildHostManifest(wrapperPath, EXTENSION_ORIGIN), null, 2) + '\n';
const localManifestPath = join(HOST_DIR, hostManifestFileName);
await writeFile(localManifestPath, manifest);

// 4. Registro nos navegadores --------------------------------------------------

const targets = browserTargets(platform, home, process.env);
const registered = [];

if (platform === 'win32') {
  for (const t of targets) {
    const r = await reg(['add', t.key, '/ve', '/t', 'REG_SZ', '/d', localManifestPath, '/f']);
    if (r.ok) registered.push(t);
    else console.log(`${color.warn('!')} não foi possível registrar no ${t.name}: ${r.stderr.trim()}`);
  }
} else {
  // Registra nos navegadores que já têm pasta de perfil; o Chrome sempre.
  const chosen = targets.filter((t) => existsSync(t.profileDir));
  if (!chosen.some((t) => t.name === 'Google Chrome')) chosen.unshift(targets[0]);
  for (const t of chosen) {
    try {
      await mkdir(t.dir, { recursive: true });
      await writeFile(join(t.dir, hostManifestFileName), manifest);
      registered.push(t);
    } catch (err) {
      console.log(`${color.warn('!')} não foi possível registrar no ${t.name}: ${err.message}`);
    }
  }
}
if (!registered.length) fail('não foi possível registrar o host em nenhum navegador.');
for (const t of registered) {
  const note = t.unofficial ? color.dim(' (não documentado pelo Google; deve funcionar)') : '';
  console.log(`${color.ok('✓')} Registrado no ${t.name}${note}`);
}

// 5. Teste ---------------------------------------------------------------------

function pingWrapper() {
  return new Promise((resolvePing) => {
    const child =
      platform === 'win32'
        ? spawn(`"${wrapperPath}" ${EXTENSION_ORIGIN}`, { shell: true, windowsHide: true })
        : spawn(wrapperPath, [EXTENSION_ORIGIN]);
    let reply = null;
    let stderr = '';
    const timer = setTimeout(() => child.kill(), 15000);
    child.stdout.on('data', createDecoder((m) => (reply = m), () => {}));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (err) => (stderr += err.message));
    child.on('close', () => {
      clearTimeout(timer);
      resolvePing({ reply, stderr });
    });
    child.stdin.end(encodeMessage({ type: 'ping' }));
  });
}

const { reply, stderr } = await pingWrapper();
if (!reply?.ok || !reply.claudeConfigured) {
  fail('o host foi registrado, mas não respondeu ao teste.', stderr.trim() || JSON.stringify(reply));
}
console.log(`${color.ok('✓')} Teste do host: ok`);

console.log(`
${color.ok('Pronto.')} Próximos passos:
  1. Abra chrome://extensions, ligue o "Modo do desenvolvedor" e clique em
     "Carregar sem compactação", escolhendo a pasta:
       ${join(REPO_DIR, 'extension')}
  2. Confira se o ID da extensão é ${EXTENSION_ID}.
  3. Se o Chrome estava aberto, recarregue a extensão.

O host se chama ${HOST_NAME}. Se atualizar este projeto, o Node ou o Claude Code,
rode o instalador de novo. Para remover: node installer/uninstall.js`);
