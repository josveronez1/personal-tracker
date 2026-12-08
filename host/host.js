// Host de Native Messaging do Personal Tracker.
//
// O Chrome inicia este processo quando a extensão pede (ping ou gerar
// relatório). Ele trata UMA mensagem e encerra. Não abre porta nem fica rodando.
//
// stdout é reservado ao protocolo; qualquer log vai para stderr.

import { createDecoder, encodeMessage } from './protocol.js';
import { EXTENSION_ORIGIN } from './constants.js';
import { handleGenerate, handlePing, loadConfig } from './handlers.js';

const log = (...args) => console.error('[personal-tracker host]', ...args);

function send(obj) {
  return new Promise((resolve) => process.stdout.write(encodeMessage(obj), resolve));
}

async function main() {
  // O primeiro argumento é a origem de quem chamou.
  const origin = process.argv[2];
  if (origin !== EXTENSION_ORIGIN) {
    log('origem recusada:', origin);
    process.exit(1);
  }

  const config = await loadConfig();
  const abort = new AbortController();
  let handled = false;

  // Se a extensão fechar a conexão (página fechada), cancela e encerra.
  process.stdin.on('end', () => {
    abort.abort();
    if (!handled) process.exit(0);
  });

  const onMessage = async (message) => {
    if (handled) return;
    handled = true;
    try {
      let reply;
      if (message?.type === 'ping') {
        reply = await handlePing(config);
      } else if (message?.type === 'generate') {
        reply = await handleGenerate(message, config, {
          signal: abort.signal,
          onStatus: (stage) => send({ type: 'status', stage })
        });
      } else {
        reply = { type: 'result', ok: false, error: 'bad_request' };
      }
      if (!abort.signal.aborted) await send(reply);
    } catch (err) {
      log(err);
      await send({ type: 'result', ok: false, error: 'internal', detail: String(err?.message ?? err) });
    }
    process.exit(0);
  };

  process.stdin.on(
    'data',
    createDecoder(onMessage, (err) => {
      log('mensagem inválida:', err.message);
      process.exit(1);
    })
  );
}

main().catch((err) => {
  log(err);
  process.exit(1);
});
