// Caminhos e utilidades compartilhados pelo instalador e pelo desinstalador.

import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appDataDir } from './paths.js';

export const REPO_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SOURCE_HOST_DIR = join(REPO_DIR, 'host');

// Destino da instalação (cópia do host + config + script + manifest).
export const INSTALL_DIR = appDataDir(process.platform, homedir(), process.env);
export const HOST_DIR = join(INSTALL_DIR, 'host');
export const HOST_SCRIPT = join(HOST_DIR, 'host.js');
export const CONFIG_PATH = join(HOST_DIR, 'config.json');
export const WRAPPER_PATH = (platform) => join(HOST_DIR, platform === 'win32' ? 'run-host.bat' : 'run-host.sh');

export const color = {
  ok: (s) => `\x1b[32m${s}\x1b[0m`,
  warn: (s) => `\x1b[33m${s}\x1b[0m`,
  err: (s) => `\x1b[31m${s}\x1b[0m`,
  dim: (s) => `\x1b[2m${s}\x1b[0m`
};

export function reg(args) {
  return new Promise((resolve) => {
    execFile('reg', args, { windowsHide: true }, (err, stdout, stderr) =>
      resolve({ ok: !err, stdout: String(stdout), stderr: String(stderr) })
    );
  });
}

export function fail(message, hint) {
  console.error(`\n${color.err('Erro:')} ${message}`);
  if (hint) console.error(hint);
  process.exit(1);
}
