// Content script do Google e do YouTube.
// Avisa o service worker quando a URL muda para uma página de resultados
// (o termo é extraído da URL no service worker) ou, no YouTube, para a página
// de um vídeo. Do vídeo, além da URL, só o título da aba é enviado. Nada mais
// da página é lido.

(() => {
  const RESULT_PATHS = ['/search', '/results'];
  const TITLE_WAIT_MS = 8000;
  const TITLE_POLL_MS = 400;
  let lastHref = null;
  let titleTimer = null;

  function send(message) {
    try {
      // chrome.runtime fica indisponível se a extensão for recarregada com a aba aberta.
      if (!chrome.runtime?.id) return;
      chrome.runtime.sendMessage(message).catch(() => {});
    } catch {
      /* extensão recarregada: ignora */
    }
  }

  const isVideoPage = () =>
    location.pathname === '/watch' || location.pathname.startsWith('/shorts/');

  // O YouTube troca de vídeo sem recarregar a página e só depois atualiza o
  // título da aba. Espera o título mudar (ou o tempo acabar) antes de enviar.
  function reportVideo(href, titleBefore) {
    clearInterval(titleTimer);
    const started = Date.now();
    const check = () => {
      if (location.href !== href) return clearInterval(titleTimer);
      const title = document.title;
      const ready = title && title !== 'YouTube' && title !== titleBefore;
      if (ready || Date.now() - started > TITLE_WAIT_MS) {
        clearInterval(titleTimer);
        send({ kind: 'video', url: href, title });
      }
    };
    titleTimer = setInterval(check, TITLE_POLL_MS);
    check();
  }

  function report(event) {
    const href = location.href;
    if (href === lastHref) return;
    const firstLoad = lastHref === null;
    lastHref = href;
    if (RESULT_PATHS.includes(location.pathname)) {
      send({ kind: 'search-nav', url: href });
    } else if (location.hostname.endsWith('youtube.com') && isVideoPage()) {
      // No primeiro carregamento o título já é o do vídeo; depois de uma
      // navegação interna, ainda é o do vídeo anterior.
      reportVideo(href, firstLoad ? null : document.title);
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
