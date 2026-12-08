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
  parseVideoUrl,
  cleanVideoTitle,
  cleanVisitUrl,
  visitTitle,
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

  for (const host of SITES.videos.flatMap((s) => s.hosts)) {
    assert.ok(search.matches.includes(`https://${host}/*`), `falta ${host} (vídeos)`);
  }

  assert.equal(manifest.incognito, 'not_allowed');
  // Sites visitados: a permissão "tabs" é opcional, pedida só quando o usuário liga a opção.
  assert.ok(!manifest.permissions.includes('tabs'));
  assert.deepEqual(manifest.optional_permissions, ['tabs']);
  assert.ok(!manifest.host_permissions, 'sem permissões de host');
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

// ---------- vídeos ----------

test('vídeo: URL limpa só com o ID, de /watch e /shorts', () => {
  const yt = SITES.videos;
  assert.deepEqual(parseVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123&t=42s', yt), {
    site: 'youtube',
    host: 'www.youtube.com',
    id: 'dQw4w9WgXcQ',
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
  });
  assert.equal(parseVideoUrl('https://m.youtube.com/watch?v=dQw4w9WgXcQ', yt).url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(parseVideoUrl('https://www.youtube.com/shorts/abcDEF12345', yt).url, 'https://www.youtube.com/shorts/abcDEF12345');
  assert.equal(parseVideoUrl('https://www.youtube.com/watch?v=curto', yt), null);
  assert.equal(parseVideoUrl('https://www.youtube.com/results?search_query=x', yt), null);
  assert.equal(parseVideoUrl('https://www.youtube.com/', yt), null);
  assert.equal(parseVideoUrl('http://www.youtube.com/watch?v=dQw4w9WgXcQ', yt), null);
  assert.equal(parseVideoUrl('https://evil.com/watch?v=dQw4w9WgXcQ', yt), null);
});

test('vídeo: título sem o sufixo do YouTube e sem contador de notificações', () => {
  const yt = SITES.videos[0];
  assert.equal(cleanVideoTitle('(3) Como funciona o TCP - YouTube', yt), 'Como funciona o TCP');
  assert.equal(cleanVideoTitle('Aula 1 - Cálculo - YouTube', yt), 'Aula 1 - Cálculo');
  assert.equal(cleanVideoTitle('YouTube', yt), '');
  assert.equal(cleanVideoTitle('', yt), '');
});

test('vídeo: mesmo vídeo com título diferente é o mesmo registro; IDs diferenciam maiúsculas', () => {
  const base = { type: 'video', site: 'youtube', host: 'www.youtube.com', timestamp: ts };
  const a = buildRecord({ ...base, text: 'Título A', url: 'https://www.youtube.com/watch?v=abcDEF12345' }, noSettings);
  const b = buildRecord({ ...base, text: 'Título B', url: 'https://www.youtube.com/watch?v=abcDEF12345' }, noSettings);
  const c = buildRecord({ ...base, text: 'Título A', url: 'https://www.youtube.com/watch?v=ABCDEF12345' }, noSettings);
  assert.equal(a.dedupeKey, b.dedupeKey);
  assert.notEqual(a.dedupeKey, c.dedupeKey);
  assert.equal(a.url, 'https://www.youtube.com/watch?v=abcDEF12345');
});

// ---------- sites visitados ----------

test('visita: guarda só domínio e caminho, sem query nem fragmento', () => {
  assert.deepEqual(cleanVisitUrl('https://www.example.com/blog/post-1?utm_source=x&token=abc#comentarios', SITES), {
    site: 'example.com',
    host: 'www.example.com',
    url: 'www.example.com/blog/post-1'
  });
  assert.equal(cleanVisitUrl('https://developer.mozilla.org/', SITES).url, 'developer.mozilla.org');
  assert.equal(cleanVisitUrl('http://site-antigo.com.br/pagina', SITES).url, 'site-antigo.com.br/pagina');
});

test('visita: trechos com cara de token no caminho são trocados', () => {
  const r = cleanVisitUrl('https://app.example.com/reset-password/9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c', SITES);
  assert.equal(r.url, 'app.example.com/reset-password/…');
  const doc = cleanVisitUrl('https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit', SITES);
  assert.equal(doc.url, 'docs.google.com/document/d/…/edit');
  // palavras comuns, mesmo longas, ficam
  assert.equal(cleanVisitUrl('https://pt.wikipedia.org/wiki/Desenvolvimento_sustent%C3%A1vel', SITES).url,
    'pt.wikipedia.org/wiki/Desenvolvimento_sustent%C3%A1vel');
});

test('visita: o que não vira registro', () => {
  const none = [
    'chrome://settings',
    'chrome-extension://abc/pages/report.html',
    'file:///Users/eu/doc.pdf',
    'about:blank',
    'http://localhost:3000/app',
    'http://127.0.0.1:8080/',
    'https://192.168.0.10/admin',
    'https://minha-maquina.local/',
    'https://usuario:senha@example.com/',
    // já captados de outro jeito
    'https://www.google.com/search?q=teste',
    'https://www.youtube.com/results?search_query=teste',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://claude.ai/chat/123',
    'https://chatgpt.com/c/abc',
    'https://gemini.google.com/app'
  ];
  for (const href of none) assert.equal(cleanVisitUrl(href, SITES), null, href);
  assert.ok(cleanVisitUrl('https://www.youtube.com/@canal', SITES), 'outras páginas do YouTube são visitas');
});

test('visita: título da página, com o endereço como reserva', () => {
  assert.equal(visitTitle('(2) Caixa de entrada', 'mail.example.com'), 'Caixa de entrada');
  assert.equal(visitTitle('', 'example.com/x'), 'example.com/x');
  assert.equal(visitTitle('https://example.com/x', 'example.com/x'), 'example.com/x');
});

test('visita: sites e termos ignorados valem também para o endereço', () => {
  const base = { type: 'visit', site: 'meubanco.com.br', host: 'www.meubanco.com.br', text: 'Extrato', url: 'www.meubanco.com.br/extrato', timestamp: ts };
  assert.equal(buildRecord(base, { ...noSettings, ignoredSites: ['meubanco.com.br'] }), null);
  assert.equal(buildRecord(base, { ...noSettings, ignoredTerms: ['extrato'] }), null);
  assert.equal(buildRecord({ ...base, text: 'Página' }, { ...noSettings, ignoredTerms: ['meubanco'] }), null);
  assert.ok(buildRecord(base, noSettings));
});

test('visita: dados sensíveis no endereço são mascarados', () => {
  const r = buildRecord(
    { type: 'visit', site: 'example.com', host: 'example.com', text: 'Perfil', url: 'example.com/u/fulano@gmail.com', timestamp: ts },
    noSettings
  );
  assert.ok(!r.url.includes('fulano@gmail.com'));
  assert.ok(r.url.includes('[EMAIL]'));
});
