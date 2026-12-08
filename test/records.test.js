import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import '../extension/sites/selectors.js';
import {
  normalizeText,
  foldText,
  dayKey,
  dedupeKey,
  normalizeSiteEntry,
  isIgnored,
  parseSearchUrl,
  buildRecord,
  MAX_TEXT_LENGTH
} from '../extension/lib/records.js';

const SITES = globalThis.PT_SITES;
const noSettings = { paused: false, ignoredTerms: [], ignoredSites: [] };
const ts = new Date(2026, 11, 7, 14, 30).getTime();

test('normalização de texto', () => {
  assert.equal(normalizeText('  a   b\n\tc  '), 'a b c');
  assert.equal(normalizeText(null), '');
  assert.equal(foldText('  Ação  RÁPIDA '), 'acao rapida');
});

test('dia local', () => {
  assert.equal(dayKey(ts), '2026-12-07');
  assert.equal(dayKey(new Date(2026, 0, 5, 0, 1).getTime()), '2026-01-05');
});

test('chave de duplicidade ignora maiúsculas, acentos e espaços', () => {
  const a = dedupeKey({ type: 'search', site: 'google', day: '2026-12-07', text: 'Pão  de Queijo' });
  const b = dedupeKey({ type: 'search', site: 'google', day: '2026-12-07', text: 'pao de queijo' });
  const c = dedupeKey({ type: 'search', site: 'youtube', day: '2026-12-07', text: 'pao de queijo' });
  const d = dedupeKey({ type: 'search', site: 'google', day: '2026-12-08', text: 'pao de queijo' });
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.notEqual(a, d);
});

test('sites ignorados', () => {
  assert.equal(normalizeSiteEntry('https://www.YouTube.com/watch?v=1'), 'youtube.com');
  const settings = { ...noSettings, ignoredSites: ['youtube.com'] };
  assert.ok(isIgnored({ text: 'x', host: 'www.youtube.com' }, settings));
  assert.ok(isIgnored({ text: 'x', host: 'm.youtube.com' }, settings));
  assert.ok(!isIgnored({ text: 'x', host: 'www.google.com' }, settings));
  assert.ok(!isIgnored({ text: 'x', host: 'notyoutube.com' }, settings));
});

test('termos ignorados (sem diferenciar acento e maiúscula)', () => {
  const settings = { ...noSettings, ignoredTerms: ['médico'] };
  assert.ok(isIgnored({ text: 'Medico perto de mim', host: 'www.google.com' }, settings));
  assert.ok(!isIgnored({ text: 'receita de bolo', host: 'www.google.com' }, settings));
});

test('termo de pesquisa a partir da URL', () => {
  assert.deepEqual(parseSearchUrl('https://www.google.com/search?q=pão+de+queijo&sca=1', SITES.search), {
    site: 'google',
    host: 'www.google.com',
    text: 'pão de queijo'
  });
  assert.deepEqual(parseSearchUrl('https://www.google.com.br/search?q=%20tabela%20fipe%20', SITES.search), {
    site: 'google',
    host: 'www.google.com.br',
    text: 'tabela fipe'
  });
  assert.deepEqual(parseSearchUrl('https://www.youtube.com/results?search_query=lofi+beats', SITES.search), {
    site: 'youtube',
    host: 'www.youtube.com',
    text: 'lofi beats'
  });
  assert.equal(parseSearchUrl('https://www.youtube.com/watch?v=abc', SITES.search), null);
  assert.equal(parseSearchUrl('https://www.google.com/search?q=', SITES.search), null);
  assert.equal(parseSearchUrl('https://www.google.com/maps?q=x', SITES.search), null);
  assert.equal(parseSearchUrl('http://www.google.com/search?q=x', SITES.search), null);
  assert.equal(parseSearchUrl('https://evil.com/search?q=x', SITES.search), null);
  assert.equal(parseSearchUrl('não é url', SITES.search), null);
});

test('registro é mascarado antes de ser montado', () => {
  const r = buildRecord(
    { type: 'search', site: 'google', host: 'www.google.com', text: 'cpf 529.982.247-25', timestamp: ts },
    noSettings
  );
  assert.equal(r.text, 'cpf [CPF]');
  assert.equal(r.day, '2026-12-07');
  assert.equal(r.count, 1);
  assert.ok(!r.dedupeKey.includes('529'));
});

test('registro respeita pausa, ignorados, tipo e texto vazio', () => {
  const base = { type: 'search', site: 'google', host: 'www.google.com', text: 'teste', timestamp: ts };
  assert.equal(buildRecord(base, { ...noSettings, paused: true }), null);
  assert.equal(buildRecord(base, { ...noSettings, ignoredTerms: ['TESTE'] }), null);
  assert.equal(buildRecord(base, { ...noSettings, ignoredSites: ['google.com'] }), null);
  assert.equal(buildRecord({ ...base, type: 'outro' }, noSettings), null);
  assert.equal(buildRecord({ ...base, text: '   ' }, noSettings), null);
});

test('texto muito longo é cortado', () => {
  const r = buildRecord(
    { type: 'prompt', site: 'x', host: 'x.com', text: 'palavra '.repeat(5000), timestamp: ts },
    noSettings
  );
  assert.equal(r.text.length, MAX_TEXT_LENGTH);
});

test('manifest cobre todos os sites configurados, e só eles', async () => {
  const manifest = JSON.parse(await readFile(new URL('../extension/manifest.json', import.meta.url)));
  const scriptFor = (file) => manifest.content_scripts.find((cs) => cs.js.includes(file));

  const search = scriptFor('content/search.js');
  for (const host of SITES.search.flatMap((s) => s.hosts)) {
    assert.ok(search.matches.some((m) => m.startsWith(`https://${host}/`)), `falta ${host} (pesquisa)`);
  }

  const prompts = scriptFor('content/prompts.js');
  const promptHosts = SITES.prompts.flatMap((s) => s.hosts);
  for (const host of promptHosts) {
    assert.ok(prompts.matches.includes(`https://${host}/*`), `falta ${host} (prompts)`);
  }
  for (const m of prompts.matches) {
    assert.ok(promptHosts.includes(new URL(m.replace('*', '')).hostname), `padrão sem site configurado: ${m}`);
  }
  // selectors.js precisa ser carregado antes do script que o usa
  assert.deepEqual(prompts.js, ['sites/selectors.js', 'content/prompts.js']);

  assert.equal(manifest.incognito, 'not_allowed');
  assert.ok(!manifest.content_scripts.some((cs) => cs.all_frames), 'não injetar em iframes');
});

test('seletores de prompts estão completos e não dependem de aria-label', () => {
  for (const s of SITES.prompts) {
    assert.ok(s.id && s.label && s.hosts.length, `site incompleto: ${s.id}`);
    for (const sel of [...s.composer, ...s.sendButton]) {
      assert.ok(!/aria-label/.test(sel), `seletor dependente de idioma em ${s.id}: ${sel}`);
    }
    assert.ok(s.composer.length && s.sendButton.length, `faltam seletores em ${s.id}`);
  }
});

test('segredo no limite de corte não escapa da máscara', () => {
  const secret = 'sk-ant-api03-' + 'x9'.repeat(30);
  const text = 'a'.repeat(MAX_TEXT_LENGTH - 20) + ' ' + secret;
  const r = buildRecord({ type: 'prompt', site: 'x', host: 'x.com', text, timestamp: ts }, noSettings);
  assert.ok(!r.text.includes('x9x9x9'));
});

test('as duas traduções têm as mesmas chaves', async () => {
  const load = async (lang) =>
    Object.keys(JSON.parse(await readFile(new URL(`../extension/_locales/${lang}/messages.json`, import.meta.url))));
  assert.deepEqual((await load('pt_BR')).sort(), (await load('en')).sort());
});
