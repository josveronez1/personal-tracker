// Localiza o executável do Claude Code e confere se ele responde.

import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

function run(cmd, args, { timeout = 20000, shell = false } = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, shell, windowsHide: true }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || ''), error: err });
    });
  });
}

// Lugares comuns de instalação, usados se `which`/`where` não acharem.
export function commonClaudePaths(platform, home, env = {}) {
  if (platform === 'win32') {
    const appData = env.APPDATA || join(home, 'AppData', 'Roaming');
    const local = env.LOCALAPPDATA || join(home, 'AppData', 'Local');
    return [
      join(home, '.local', 'bin', 'claude.exe'),
      join(local, 'Programs', 'claude', 'claude.exe'),
      join(appData, 'npm', 'claude.cmd')
    ];
  }
  return [
    join(home, '.local', 'bin', 'claude'),
    join(home, '.claude', 'local', 'claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude',
    '/usr/bin/claude',
    join(home, '.npm-global', 'bin', 'claude'),
    join(home, '.bun', 'bin', 'claude')
  ];
}

// No Windows, `where` pode listar claude, claude.cmd e claude.exe; o .exe é o
// mais fácil de executar sem shell.
export function pickWindowsCandidate(lines) {
  const found = lines.map((l) => l.trim()).filter(Boolean);
  return (
    found.find((p) => /\.exe$/i.test(p)) ||
    found.find((p) => /\.cmd$/i.test(p)) ||
    found.find((p) => /\.bat$/i.test(p)) ||
    null
  );
}

export async function findClaude({ platform = process.platform, home, env = process.env, override } = {}) {
  if (override) return existsSync(override) ? override : null;

  if (platform === 'win32') {
    const r = await run('where', ['claude']);
    const pick = r.ok ? pickWindowsCandidate(r.stdout.split(/\r?\n/)) : null;
    if (pick && existsSync(pick)) return pick;
  } else {
    // shell de login para enxergar o PATH configurado no perfil do usuário
    const shellPath = env.SHELL || '/bin/sh';
    const r = await run(shellPath, ['-lc', 'command -v claude']);
    const pick = r.ok ? r.stdout.trim().split('\n').pop() : '';
    if (pick && pick.startsWith('/') && existsSync(pick)) return pick;
  }

  return commonClaudePaths(platform, home, env).find((p) => existsSync(p)) || null;
}

export async function claudeVersion(claudePath, platform = process.platform) {
  const shell = platform === 'win32' && /\.(cmd|bat)$/i.test(claudePath);
  const r = shell ? await run(`"${claudePath}" --version`, [], { shell: true }) : await run(claudePath, ['--version']);
  return r.ok ? r.stdout.trim().split('\n')[0] : null;
}
