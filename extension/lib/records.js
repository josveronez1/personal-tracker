// Funções puras para montar registros: normalização, chave de duplicidade,
// filtros de ignorados e leitura das URLs (pesquisas, vídeos e sites visitados).
// Sem dependência de APIs do Chrome, para poder testar no Node.

import { mask } from './mask.js';

export const MAX_TEXT_LENGTH = 8000;
export const TYPES = Object.freeze({ search: 'search', prompt: 'prompt', video: 'video', visit: 'visit' });

// Mesma entrada repetida em menos tempo que isso não aumenta o contador
// (ex.: recarregar a página de resultados).
export const REPEAT_WINDOW_MS = 60_000;

export function normalizeText(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

// Comparação sem diferenciar maiúsculas nem acentos.
export function foldText(text) {
  return normalizeText(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

// Data local no formato AAAA-MM-DD.
export function dayKey(timestamp) {
  const d = new Date(timestamp);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Vídeos e visitas são o mesmo registro quando a URL é a mesma, mesmo que o
// título mude (ex.: contador de notificações no título da aba).
export function dedupeKey({ type, site, day, text, url }) {
  return `${type}|${site}|${day}|${url ?? foldText(text)}`;
}

export function normalizeSiteEntry(entry) {
  return String(entry ?? '')
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/^www\./, '');
}

export function isIgnored({ text, host, url }, settings) {
  const h = normalizeSiteEntry(host);
  for (const raw of settings.ignoredSites ?? []) {
    const s = normalizeSiteEntry(raw);
    if (s && (h === s || h.endsWith(`.${s}`))) return true;
  }
  const folded = foldText(text);
  const foldedUrl = url ? foldText(url) : '';
  for (const raw of settings.ignoredTerms ?? []) {
    const term = foldText(raw);
    if (term && (folded.includes(term) || foldedUrl.includes(term))) return true;
  }
  return false;
}

// Lê o termo de pesquisa de uma URL, conforme a configuração de sites.
export function parseSearchUrl(href, searchSites) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  for (const site of searchSites) {
    if (!site.hosts.includes(url.hostname) || url.pathname !== site.path) continue;
    const term = normalizeText(url.searchParams.get(site.param));
    if (!term) return null;
    return { site: site.id, host: url.hostname, text: term };
  }
  return null;
}

// ---------- vídeos ----------

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

// Reconhece a página de um vídeo (/watch?v=ID ou /shorts/ID) e devolve uma URL
// limpa, só com o ID do vídeo (sem playlist, tempo, origem do clique etc.).
export function parseVideoUrl(href, videoSites) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  const site = videoSites.find((s) => s.hosts.includes(url.hostname));
  if (!site) return null;
  let id = null;
  let clean = null;
  if (url.pathname === '/watch') {
    id = url.searchParams.get('v');
    clean = `https://www.youtube.com/watch?v=${id}`;
  } else {
    const m = url.pathname.match(/^\/shorts\/([^/]+)\/?$/);
    if (m) {
      id = m[1];
      clean = `https://www.youtube.com/shorts/${id}`;
    }
  }
  if (!id || !VIDEO_ID_RE.test(id)) return null;
  return { site: site.id, host: url.hostname, id, url: clean };
}

// Título do vídeo a partir do título da aba: tira o " - YouTube" do fim e o
// "(3) " de notificações do começo. Título genérico vira vazio.
export function cleanVideoTitle(title, site) {
  let t = normalizeText(title).replace(/^\(\d+\+?\)\s*/, '');
  for (const suffix of site?.titleSuffixes ?? []) {
    if (t.endsWith(suffix)) t = t.slice(0, -suffix.length).trim();
  }
  if (!t || (site?.genericTitles ?? []).includes(t)) return '';
  return t;
}

// ---------- sites visitados ----------

const LOCAL_HOST_RE = /^(localhost|127(\.\d+){3}|\[::1\]|0\.0\.0\.0)$|\.(localhost|local|internal|test)$/;

// Trecho de caminho com cara de identificador ou token (longo, misturando
// letras e números): é trocado por "…" para não gravar códigos de convite,
// links de redefinir senha etc. O título da página continua dizendo o que é.
function looksLikeId(segment) {
  return segment.length >= 20 && /\d/.test(segment) && /[A-Za-z]/.test(segment);
}

// Limpa a URL de uma página visitada. Guarda só domínio e caminho: query string
// e #fragmento são descartados, porque é ali que costumam vir tokens e dados
// pessoais. Retorna null para o que não deve virar registro.
//   sites: PT_SITES (pesquisas, vídeos e IAs já são captados de outro jeito)
export function cleanVisitUrl(href, sites) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (!host.includes('.') || LOCAL_HOST_RE.test(host) || /^\d+(\.\d+){3}$/.test(host)) return null;

  if (sites) {
    if (parseSearchUrl(href, sites.search)) return null;
    if (sites.search.some((s) => s.hosts.includes(host) && url.pathname === s.path)) return null;
    if (parseVideoUrl(href, sites.videos ?? [])) return null;
    if (sites.prompts.some((s) => s.hosts.includes(host))) return null;
  }

  let path = url.pathname
    .split('/')
    .map((seg) => {
      let decoded = seg;
      try {
        decoded = decodeURIComponent(seg);
      } catch {
        /* mantém como veio */
      }
      return looksLikeId(decoded) ? '…' : seg;
    })
    .join('/');
  if (path.length > 300) path = `${path.slice(0, 300)}…`;
  if (path === '/') path = '';
  const site = host.replace(/^www\./, '');
  return { site, host, url: `${host}${path}` };
}

// Título da página visitada. Sem título, usa o endereço limpo.
export function visitTitle(title, cleanUrl) {
  const t = normalizeText(title).replace(/^\(\d+\+?\)\s*/, '');
  if (!t || t === cleanUrl || /^https?:\/\//.test(t)) return cleanUrl;
  return t;
}

// Monta o registro a gravar. O texto é mascarado aqui, antes de qualquer gravação.
// Retorna null se não houver o que gravar.
export function buildRecord({ type, site, host, text, url, timestamp }, settings) {
  if (!Object.values(TYPES).includes(type)) return null;
  // Corta com folga antes de mascarar (evita processar textos enormes) e
  // de novo depois, para que nenhum segredo fique pela metade sem máscara.
  const clean = normalizeText(String(text ?? '').slice(0, MAX_TEXT_LENGTH * 2));
  if (!clean) return null;
  if (settings.paused) return null;
  if (isIgnored({ text: clean, host, url }, settings)) return null;

  const masked = mask(clean).slice(0, MAX_TEXT_LENGTH);
  const maskedUrl = url ? mask(String(url).slice(0, 1000)) : undefined;
  const day = dayKey(timestamp);
  return {
    type,
    site,
    text: masked,
    ...(maskedUrl ? { url: maskedUrl } : {}),
    day,
    timestamp,
    lastSeen: timestamp,
    count: 1,
    dedupeKey: dedupeKey({ type, site, day, text: masked, url: maskedUrl })
  };
}
