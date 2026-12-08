// Comunicação com o host de Native Messaging (instalado por installer/install.js).

export const HOST_NAME = 'com.personal_tracker.host';

// Erros conhecidos do Chrome quando o host não está registrado ou não abre.
function classifyChromeError(message = '') {
  if (/not found/i.test(message)) return 'not_installed';
  if (/forbidden/i.test(message)) return 'forbidden';
  if (/exited|failed to start/i.test(message)) return 'host_crashed';
  return 'native_error';
}

// Verifica se o host está instalado. Abre um processo, recebe a resposta e o processo encerra.
export async function pingHost() {
  try {
    const reply = await chrome.runtime.sendNativeMessage(HOST_NAME, { type: 'ping' });
    return reply?.ok ? { ok: true, ...reply } : { ok: false, error: 'bad_reply' };
  } catch (err) {
    return { ok: false, error: classifyChromeError(err?.message), detail: err?.message };
  }
}

// Gera o relatório. Usa uma conexão (port) para receber o andamento; se a
// página for fechada, a conexão cai e o host cancela o Claude e encerra.
export function generateReport({ day, input }, onStatus = () => {}) {
  return new Promise((resolve) => {
    let port;
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      try { port?.disconnect(); } catch { /* já desconectado */ }
      resolve(value);
    };
    try {
      port = chrome.runtime.connectNative(HOST_NAME);
    } catch (err) {
      done({ ok: false, error: classifyChromeError(err?.message), detail: err?.message });
      return;
    }
    port.onMessage.addListener((msg) => {
      if (msg?.type === 'status') onStatus(msg.stage);
      else if (msg?.type === 'result') done(msg);
    });
    port.onDisconnect.addListener(() => {
      const message = chrome.runtime.lastError?.message;
      done({ ok: false, error: message ? classifyChromeError(message) : 'host_closed', detail: message });
    });
    port.postMessage({ type: 'generate', day, input });
  });
}
