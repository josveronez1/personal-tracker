// Funções puras para montar registros: normalização, chave de duplicidade,
// filtros de ignorados e leitura do termo de pesquisa na URL.
// Sem dependência de APIs do Chrome, para poder testar no Node.

import { mask } from './mask.js';

export const MAX_TEXT_LENGTH = 8000;
export const TYPES = Object.freeze({ search: 'search', prompt: 'prompt' });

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

export function dedupeKey({ type, site, day, text }) {
  return `${type}|${site}|${day}|${foldText(text)}`;
}

export function normalizeSiteEntry(entry) {
  return String(entry ?? '')
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/^www\./, '');
}

export function isIgnored({ text, host }, settings) {
  const h = normalizeSiteEntry(host);
  for (const raw of settings.ignoredSites ?? []) {
    const s = normalizeSiteEntry(raw);
    if (s && (h === s || h.endsWith(`.${s}`))) return true;
  }
  const folded = foldText(text);
  for (const raw of settings.ignoredTerms ?? []) {
    const term = foldText(raw);
    if (term && folded.includes(term)) return true;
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

// Monta o registro a gravar. O texto é mascarado aqui, antes de qualquer gravação.
// Retorna null se não houver o que gravar.
export function buildRecord({ type, site, host, text, timestamp }, settings) {
  if (!Object.values(TYPES).includes(type)) return null;
  // Corta com folga antes de mascarar (evita processar textos enormes) e
  // de novo depois, para que nenhum segredo fique pela metade sem máscara.
  const clean = normalizeText(String(text ?? '').slice(0, MAX_TEXT_LENGTH * 2));
  if (!clean) return null;
  if (settings.paused) return null;
  if (isIgnored({ text: clean, host }, settings)) return null;

  const masked = mask(clean).slice(0, MAX_TEXT_LENGTH);
  const day = dayKey(timestamp);
  return {
    type,
    site,
    text: masked,
    day,
    timestamp,
    lastSeen: timestamp,
    count: 1,
    dedupeKey: dedupeKey({ type, site, day, text: masked })
  };
}
