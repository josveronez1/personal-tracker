import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  timeSiteFor,
  splitByDay,
  addToDay,
  closeSession,
  rankSites,
  formatDuration,
  MIN_ENTRY_MS,
  MAX_SESSION_MS
} from '../extension/lib/timetrack.js';
import { buildReportInput, exportDayMarkdown } from '../extension/lib/report.js';

const noSettings = { paused: false, ignoredTerms: [], ignoredSites: [] };
const at = (d, h, m = 0, s = 0) => new Date(2026, 11, d, h, m, s).getTime();

test('tempo: domínio sem www; buscas, vídeos e IAs contam', () => {
  assert.equal(timeSiteFor('https://www.github.com/a/b?x=1', noSettings), 'github.com');
  assert.equal(timeSiteFor('https://www.youtube.com/watch?v=abcDEF12345', noSettings), 'youtube.com');
  assert.equal(timeSiteFor('https://claude.ai/chat/1', noSettings), 'claude.ai');
  assert.equal(timeSiteFor('https://www.google.com/search?q=x', noSettings), 'google.com');
});

test('tempo: o que não conta', () => {
  for (const href of ['chrome://newtab', 'chrome-extension://x/a.html', 'file:///a', 'http://localhost:3000',
    'http://127.0.0.1/', 'https://10.0.0.1/', 'https://pc.local/', 'not a url']) {
    assert.equal(timeSiteFor(href, noSettings), null, href);
  }
  assert.equal(timeSiteFor('https://app.meubanco.com.br/', { ...noSettings, ignoredSites: ['meubanco.com.br'] }), null);
});

test('tempo: intervalo dividido na meia-noite', () => {
  assert.deepEqual(splitByDay(at(7, 23, 50), at(8, 0, 20)), [
    { day: '2026-12-07', ms: 10 * 60000 },
    { day: '2026-12-08', ms: 20 * 60000 }
  ]);
  assert.deepEqual(splitByDay(at(7, 10), at(7, 10, 5)), [{ day: '2026-12-07', ms: 5 * 60000 }]);
  assert.deepEqual(splitByDay(at(7, 10), at(7, 10)), []);
});

test('tempo: soma por site, com entradas, primeira e última', () => {
  let day = {};
  day = addToDay(day, 'github.com', 60000, { entry: true, at: at(7, 9) });
  day = addToDay(day, 'github.com', 30000, { entry: false, at: at(7, 9, 1) });
  day = addToDay(day, 'x.com', 10000, { entry: true, at: at(7, 8) });
  day = addToDay(day, 'github.com', 5000, { entry: true, at: at(7, 15) });
  assert.deepEqual(day['github.com'], { ms: 95000, entries: 2, first: at(7, 9), last: at(7, 15) });
  assert.deepEqual(rankSites(day).map((r) => r.site), ['github.com', 'x.com']);
});

test('tempo: troca rápida de aba não conta como entrada', () => {
  const s = { site: 'a.com', start: at(7, 9), entered: false, carried: 0 };
  assert.equal(closeSession(s, s.start + MIN_ENTRY_MS - 1).entry, false);
  assert.equal(closeSession(s, s.start + MIN_ENTRY_MS).entry, true);
  // já contada num pedaço anterior (gravação por minuto): não conta de novo
  assert.equal(closeSession({ ...s, entered: true }, s.start + 60000).entry, false);
  // pedaços curtos que somam o mínimo contam
  assert.equal(closeSession({ ...s, carried: 2000 }, s.start + 1500).entry, true);
});

test('tempo: sessão perdida (computador dormiu) conta no máximo o limite', () => {
  const s = { site: 'a.com', start: at(7, 9), entered: true, carried: 0 };
  const { parts } = closeSession(s, at(7, 13));
  assert.equal(parts.reduce((n, p) => n + p.ms, 0), MAX_SESSION_MS);
  assert.deepEqual(closeSession(s, s.start - 5).parts, []);
  assert.deepEqual(closeSession(null, at(7, 9)), { parts: [], entry: false });
});

test('tempo: formato', () => {
  assert.equal(formatDuration(30000), '< 1 min');
  assert.equal(formatDuration(12 * 60000 + 59000), '12 min');
  assert.equal(formatDuration(125 * 60000), '2 h 05 min');
});

test('relatório: tempo por site no envelope, pequenos somados em "outros"', () => {
  const timeSites = [
    { site: 'github.com', ms: 130 * 60000, entries: 9, first: at(7, 9), last: at(7, 18, 30) },
    { site: 'x.com', ms: 40 * 60000, entries: 14, first: at(7, 10), last: at(7, 22) },
    { site: 'a.com', ms: 30000, entries: 1, first: at(7, 11), last: at(7, 11) },
    { site: 'b.com', ms: 45000, entries: 2, first: at(7, 12), last: at(7, 12) }
  ];
  const input = buildReportInput({ day: '2026-12-07', language: 'pt', records: [], timeSites });
  const lines = input.split('\n');
  assert.ok(lines.includes('Tempo com o navegador em uso: 171 min'));
  const body = lines.slice(lines.indexOf('<registros>') + 1, lines.indexOf('</registros>')).map((l) => JSON.parse(l));
  assert.deepEqual(body, [
    { tipo: 'tempo no site', site: 'github.com', minutos: 130, entradas: 9, primeira: '09:00', ultima: '18:30' },
    { tipo: 'tempo no site', site: 'x.com', minutos: 40, entradas: 14, primeira: '10:00', ultima: '22:00' },
    { tipo: 'tempo no site', site: 'outros', sites: 2, minutos: 1 }
  ]);
  const none = buildReportInput({ day: 'd', language: 'l', records: [] });
  assert.ok(!none.includes('Tempo com o navegador'));
});

test('exportação: seção de tempo por site', () => {
  const md = exportDayMarkdown({
    day: 'd', records: [], formatTime: formatDuration,
    timeSites: [{ site: 'github.com', ms: 125 * 60000, entries: 3 }]
  });
  assert.ok(md.includes('## Tempo por site'));
  assert.ok(md.includes('- github.com: 2 h 05 min (3 entradas)'));
});
