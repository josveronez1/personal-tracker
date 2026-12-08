// Chamada ao Claude Code em modo não interativo.

import { spawn } from 'node:child_process';

// Argumentos verificados na ajuda do Claude Code (claude --help, v2.1.x):
//   -p / --print               responde e sai
//   --no-session-persistence   não grava a sessão em disco
//   --tools ""                 nenhuma ferramenta (não lê arquivos, não roda comandos)
//   --strict-mcp-config        ignora servidores MCP configurados pelo usuário
//   --setting-sources ""       não carrega settings de usuário/projeto (nem hooks)
//   --system-prompt-file       instruções do relatório
// O login usado é o do próprio usuário (OAuth do Claude Code); --bare não é usado
// porque ele desliga o login OAuth.
export function buildClaudeArgs(systemPromptPath) {
  return [
    '-p',
    '--no-session-persistence',
    '--tools', '',
    '--strict-mcp-config',
    '--setting-sources', '',
    '--system-prompt-file', systemPromptPath,
    '--output-format', 'text'
  ];
}

// No Windows, um claude.cmd (instalação via npm) só roda pelo cmd.exe.
export function needsShell(claudePath, platform = process.platform) {
  return platform === 'win32' && /\.(cmd|bat)$/i.test(claudePath);
}

export function quoteForCmd(arg) {
  if (arg === '') return '""';
  if (/^[A-Za-z0-9_\-./:\\=]+$/.test(arg)) return arg;
  return `"${String(arg).replace(/"/g, '""')}"`;
}

// Executa o claude passando `input` pela entrada padrão.
// Resolve com { stdout, stderr, code }; rejeita em timeout ou se não iniciar.
export function runClaude({ claudePath, systemPromptPath, input, cwd, timeoutMs, signal }) {
  return new Promise((resolve, reject) => {
    const args = buildClaudeArgs(systemPromptPath);
    const shell = needsShell(claudePath);
    const child = shell
      ? spawn([claudePath, ...args].map(quoteForCmd).join(' '), { cwd, shell: true, windowsHide: true })
      : spawn(claudePath, args, { cwd, windowsHide: true });

    let stdout = '';
    let stderr = '';
    let finished = false;
    child.stdout.setEncoding('utf8').on('data', (d) => (stdout += d));
    child.stderr.setEncoding('utf8').on('data', (d) => (stderr += d));

    const finish = (fn, value) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      fn(value);
    };

    const timer = setTimeout(() => {
      child.kill();
      finish(reject, Object.assign(new Error('timeout'), { code: 'timeout' }));
    }, timeoutMs);

    signal?.addEventListener('abort', () => {
      child.kill();
      finish(reject, Object.assign(new Error('cancelado'), { code: 'cancelled' }));
    });

    child.on('error', (err) => finish(reject, Object.assign(err, { code: 'claude_spawn_failed' })));
    child.on('close', (code) => finish(resolve, { stdout, stderr, code }));

    child.stdin.on('error', () => {}); // processo pode sair antes de ler tudo
    child.stdin.end(input, 'utf8');
  });
}
