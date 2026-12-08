// Funções puras da contagem de tempo por site. Sem APIs do Chrome, para testar no Node.
//
// Conta o tempo em que uma aba normal está ativa numa janela do navegador em
// foco, com a pessoa usando o computador (ou com a aba tocando áudio, para
// não parar no meio de um vídeo). O tempo é somado por domínio e por dia.

import { dayKey, isIgnored } from './records.js';

// Sem mexer no computador por este tempo, a contagem para (e os segundos de
// espera não entram). Abas tocando áudio continuam contando.
export const IDLE_SECONDS = 120;

// Uma passagem por um site só conta como "entrada" se durar pelo menos isso
// (trocar rápido de aba não infla o número de voltas).
export const MIN_ENTRY_MS = 3000;

// Sessões maiores que isso entre dois eventos são tratadas como perdidas
// (ex.: computador dormiu sem avisar): só o limite é contado.
export const MAX_SESSION_MS = 15 * 60 * 1000;

const LOCAL_HOST_RE = /^(localhost|127(\.\d+){3}|\[::1\]|0\.0\.0\.0)$|\.(localhost|local|internal|test)$/;

// Domínio usado na contagem de tempo, ou null se a página não conta.
// Diferente das visitas, aqui buscas, vídeos e conversas com IAs contam:
// o que interessa é onde o tempo foi gasto.
export function timeSiteFor(href, settings) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase();
  if (!host.includes('.') || LOCAL_HOST_RE.test(host) || /^\d+(\.\d+){3}$/.test(host)) return null;
  if (settings && isIgnored({ text: '', host }, settings)) return null;
  return host.replace(/^www\./, '');
}

// Divide o intervalo [start, end) pelos dias locais em que ele cai.
export function splitByDay(start, end) {
  const parts = [];
  let from = start;
  while (from < end) {
    const d = new Date(from);
    const nextMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
    const to = Math.min(end, nextMidnight);
    parts.push({ day: dayKey(from), ms: to - from });
    from = to;
  }
  return parts;
}

// Soma `ms` ao site no total do dia (objeto { site: { ms, entries, first, last } }).
// Devolve um objeto novo.
export function addToDay(dayTotals, site, ms, { entry = false, at } = {}) {
  const prev = dayTotals[site] ?? { ms: 0, entries: 0, first: at, last: at };
  return {
    ...dayTotals,
    [site]: {
      ms: prev.ms + ms,
      entries: prev.entries + (entry ? 1 : 0),
      first: Math.min(prev.first ?? at, at),
      last: Math.max(prev.last ?? at, at)
    }
  };
}

// Fecha uma sessão: quanto tempo somar e se conta como uma nova entrada.
//   session: { site, start, entered } (entered: a entrada já foi contada)
//   end: fim da sessão (ms)
// Devolve { parts: [{ day, ms }], entry }.
export function closeSession(session, end) {
  if (!session) return { parts: [], entry: false };
  const stop = Math.min(end, session.start + MAX_SESSION_MS);
  if (stop <= session.start) return { parts: [], entry: false };
  const parts = splitByDay(session.start, stop);
  const total = (session.carried ?? 0) + (stop - session.start);
  return { parts, entry: !session.entered && total >= MIN_ENTRY_MS };
}

// Ordena os sites de um dia por tempo, do maior para o menor.
export function rankSites(dayTotals) {
  return Object.entries(dayTotals ?? {})
    .map(([site, v]) => ({ site, ...v }))
    .sort((a, b) => b.ms - a.ms);
}

// "2 h 05 min", "12 min", "< 1 min".
export function formatDuration(ms) {
  const min = Math.floor(ms / 60000);
  if (min < 1) return '< 1 min';
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}
