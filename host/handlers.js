// Tratamento das mensagens recebidas da extensão. Separado de host.js para
// poder ser testado sem o Chrome.

import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runClaude } from './claude.js';
import { CLAUDE_TIMEOUT_MS, DAY_RE, MAX_INPUT_CHARS, MAX_REPORT_CHARS } from './constants.js';

const HOST_DIR = dirname(fileURLToPath(import.meta.url));
export const SYSTEM_PROMPT_PATH = join(HOST_DIR, 'system-prompt.md');
export const DEFAULT_REPORTS_DIR = join(homedir(), 'PersonalTracker', 'relatorios');

export async function loadConfig(configPath = process.env.PERSONAL_TRACKER_CONFIG || join(HOST_DIR, 'config.json')) {
  let raw = {};
  try {
    raw = JSON.parse(await readFile(configPath, 'utf8'));
  } catch {
    /* sem config: o instalador ainda não rodou */
  }
  return {
    claudePath: typeof raw.claudePath === 'string' ? raw.claudePath : null,
    reportsDir: typeof raw.reportsDir === 'string' && raw.reportsDir ? raw.reportsDir : DEFAULT_REPORTS_DIR,
    version: raw.version ?? null
  };
}

const fail = (error, detail) => ({ type: 'result', ok: false, error, ...(detail ? { detail } : {}) });

// Mensagens de erro do claude ficam no fim do stderr; o aviso de login não é erro.
function summarizeStderr(stderr) {
  return String(stderr || '').trim().split('\n').slice(-6).join('\n').slice(-800);
}

export async function handlePing(config) {
  return {
    type: 'pong',
    ok: true,
    reportsDir: config.reportsDir,
    claudeConfigured: Boolean(config.claudePath && existsSync(config.claudePath))
  };
}

// Gera o relatório. `input` é exatamente o texto que o usuário revisou na extensão.
export async function handleGenerate(message, config, { onStatus = () => {}, signal, timeoutMs = CLAUDE_TIMEOUT_MS } = {}) {
  const { day, input } = message;
  if (typeof day !== 'string' || !DAY_RE.test(day)) return fail('bad_request', 'dia inválido');
  if (typeof input !== 'string' || !input.trim()) return fail('bad_request', 'nada para enviar');
  if (input.length > MAX_INPUT_CHARS) return fail('input_too_large');
  if (!config.claudePath || !existsSync(config.claudePath)) return fail('claude_not_found', config.claudePath ?? '');

  // Roda numa pasta vazia: nenhum CLAUDE.md ou configuração de projeto é carregado.
  const cwd = await mkdtemp(join(tmpdir(), 'personal-tracker-'));
  let result;
  try {
    onStatus('running');
    result = await runClaude({
      claudePath: config.claudePath,
      systemPromptPath: SYSTEM_PROMPT_PATH,
      input,
      cwd,
      timeoutMs,
      signal
    });
  } catch (err) {
    return fail(err.code === 'timeout' ? 'timeout' : err.code || 'claude_spawn_failed', err.message);
  } finally {
    rm(cwd, { recursive: true, force: true }).catch(() => {});
  }

  if (result.code !== 0) return fail('claude_failed', summarizeStderr(result.stderr));
  let markdown = result.stdout.trim();
  if (!markdown) return fail('empty_output', summarizeStderr(result.stderr));

  const truncated = markdown.length > MAX_REPORT_CHARS;
  if (truncated) markdown = markdown.slice(0, MAX_REPORT_CHARS);

  onStatus('saving');
  const path = join(config.reportsDir, `${day}.md`);
  try {
    await mkdir(config.reportsDir, { recursive: true });
    await writeFile(path, markdown + '\n', 'utf8');
  } catch (err) {
    // O relatório ainda é devolvido para a extensão mostrar.
    return { type: 'result', ok: true, markdown, path: null, saveError: err.message, truncated };
  }
  return { type: 'result', ok: true, markdown, path, truncated };
}
