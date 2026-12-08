// Content script dos sites de IA.
//
// O que este script faz:
//   - Observa só dois gatilhos: Enter (sem Shift) dentro da caixa de mensagem
//     e clique no botão de enviar.
//   - Nesse momento lê o texto da caixa e confirma, logo depois, que a mensagem
//     foi mesmo enviada (a caixa esvaziou ou foi trocada).
//
// O que ele NÃO faz:
//   - Não escuta digitação (nenhum listener de input/keyup), não lê teclas fora
//     da caixa de mensagem e nunca lê as respostas da IA.
//
// Depende de globalThis.PT_SITES (sites/selectors.js, carregado antes).

(() => {
  const site = globalThis.PT_SITES?.prompts.find((s) => s.hosts.includes(location.hostname));
  if (!site) return;

  const COMPOSER = site.composer.join(', ');
  const SEND = site.sendButton.join(', ');
  const CONFIRM_DELAYS_MS = [250, 800, 1600];

  let pending = false;
  let lastReported = { text: '', at: 0 };

  function readText(el) {
    if (!el) return '';
    const raw = el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement ? el.value : el.innerText;
    return String(raw ?? '').trim();
  }

  function report(text) {
    // Evita registrar duas vezes o mesmo envio (Enter seguido de clique, por ex.).
    if (text === lastReported.text && Date.now() - lastReported.at < 3000) return;
    lastReported = { text, at: Date.now() };
    try {
      if (!chrome.runtime?.id) return;
      chrome.runtime.sendMessage({ kind: 'prompt', text }).catch(() => {});
    } catch {
      /* extensão recarregada: ignora */
    }
  }

  // Lê o texto agora (antes de o site limpar a caixa) e confirma o envio depois.
  function onSendIntent(composer) {
    const text = readText(composer);
    if (!text || pending) return;
    pending = true;

    let attempt = 0;
    const check = () => {
      const current = document.querySelector(COMPOSER);
      const sent = !current || !current.isConnected || readText(current) !== text;
      if (sent) {
        pending = false;
        report(text);
        return;
      }
      if (++attempt < CONFIRM_DELAYS_MS.length) {
        setTimeout(check, CONFIRM_DELAYS_MS[attempt] - CONFIRM_DELAYS_MS[attempt - 1]);
      } else {
        pending = false; // continuou igual: o site não enviou
      }
    };
    setTimeout(check, CONFIRM_DELAYS_MS[0]);
  }

  // Fase de captura: roda antes do site tratar o evento e limpar a caixa.
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.isComposing) return;
      const composer = e.target instanceof Element ? e.target.closest(COMPOSER) : null;
      if (composer) onSendIntent(composer);
    },
    true
  );

  document.addEventListener(
    'click',
    (e) => {
      const button = e.target instanceof Element ? e.target.closest(SEND) : null;
      if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true') return;
      onSendIntent(document.querySelector(COMPOSER));
    },
    true
  );
})();
