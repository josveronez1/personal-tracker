// Content script das páginas de pesquisa (Google e YouTube).
// Não lê nada da página: só avisa o service worker quando a URL muda para
// uma página de resultados. O termo é extraído da URL no service worker.

(() => {
  const RESULT_PATHS = ['/search', '/results'];
  let lastHref = null;

  function report() {
    const href = location.href;
    if (href === lastHref) return;
    lastHref = href;
    if (!RESULT_PATHS.includes(location.pathname)) return;
    try {
      // chrome.runtime fica indisponível se a extensão for recarregada com a aba aberta.
      if (!chrome.runtime?.id) return;
      chrome.runtime.sendMessage({ kind: 'search-nav', url: href }).catch(() => {});
    } catch {
      /* extensão recarregada: ignora */
    }
  }

  report();

  // O YouTube troca de página sem recarregar.
  document.addEventListener('yt-navigate-finish', report);
  window.addEventListener('popstate', report);
  if (window.navigation?.addEventListener) {
    window.navigation.addEventListener('navigatesuccess', report);
  }
})();
