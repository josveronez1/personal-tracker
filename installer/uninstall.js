#!/usr/bin/env node
// Remove o registro do host de Native Messaging e os arquivos gerados pelo instalador.
// Não apaga relatórios nem os registros guardados na extensão.

import { existsSync } from 'node:fs';
import { readFile, rm, rmdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { HOST_NAME } from '../host/constants.js';
import { loadConfig } from '../host/handlers.js';
import { browserTargets, hostManifestFileName } from './paths.js';
import { CONFIG_PATH, HOST_DIR, INSTALL_DIR, color, reg } from './common.js';

const platform = process.platform;
const targets = browserTargets(platform, homedir(), process.env);
const { reportsDir } = await loadConfig(CONFIG_PATH);

console.log('Personal Tracker: removendo o conector com o Claude Code\n');

let removed = 0;
if (platform === 'win32') {
  for (const t of targets) {
    const r = await reg(['delete', t.key, '/f']);
    if (r.ok) {
      removed++;
      console.log(`${color.ok('✓')} Removido do ${t.name}`);
    }
  }
} else {
  for (const t of targets) {
    const file = join(t.dir, hostManifestFileName);
    if (!existsSync(file)) continue;
    // Só remove se o arquivo for mesmo deste host.
    try {
      const content = JSON.parse(await readFile(file, 'utf8'));
      if (content.name !== HOST_NAME) continue;
    } catch {
      continue;
    }
    await rm(file, { force: true });
    removed++;
    console.log(`${color.ok('✓')} Removido do ${t.name}`);
  }
}
if (!removed) console.log(color.dim('Nenhum registro encontrado nos navegadores.'));

// A pasta de instalação só tem o host copiado; relatórios ficam em outro lugar.
if (existsSync(HOST_DIR)) {
  await rm(HOST_DIR, { recursive: true, force: true });
  await rmdir(INSTALL_DIR).catch(() => {}); // só apaga se ficou vazia
  console.log(`${color.ok('✓')} Apagado ${HOST_DIR}`);
}

console.log(`
${color.ok('Pronto.')} O que continua no seu computador:
  - Relatórios já gerados: ${reportsDir}  (apague a pasta se quiser)
  - Registros da extensão: remova a extensão em chrome://extensions para apagá-los.`);
