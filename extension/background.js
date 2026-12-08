// Service worker: único ponto que grava registros.
// Os content scripts só avisam "naveguei para esta URL" ou "enviei este texto";
// aqui o remetente é validado, o texto é mascarado e só então é gravado.

import './sites/selectors.js';
import {
  buildRecord,
  cleanVideoTitle,
  cleanVisitUrl,
  dayKey,
  parseSearchUrl,
  parseVideoUrl,
  visitTitle,
  TYPES
} from './lib/records.js';
import { getSettings } from './lib/settings.js';
import { upsertRecord, deleteOlderThan, listByDay } from './lib/db.js';
import { deleteReportsBefore } from './lib/reports-store.js';
import { addToDay, closeSession, IDLE_SECONDS, timeSiteFor } from './lib/timetrack.js';
import { deleteTimeBefore, getDayTime, setDayTime } from './lib/time-store.js';
import { nextReminderTime } from './lib/reminder.js';

const SITES = globalThis.PT_SITES;
const RETENTION_ALARM = 'pt-retention';
const REMINDER_ALARM = 'pt-reminder';
const REMINDER_NOTIFICATION = 'pt-reminder';
const DAY_MS = 24 * 60 * 60 * 1000;

// Aceita mensagens apenas de content scripts desta extensão, no frame
// principal de uma aba normal (nunca anônima).
function senderHost(sender) {
  if (sender.id !== chrome.runtime.id) return null;
  if (!sender.tab || sender.tab.incognito || sender.frameId !== 0) return null;
  try {
    const url = new URL(sender.url);
    return url.protocol === 'https:' ? url.hostname : null;
  } catch {
    return null;
  }
}

async function handleSearchNav(message, host) {
  const parsed = parseSearchUrl(message.url, SITES.search);
  // A URL informada precisa ser do mesmo host da aba que enviou.
  if (!parsed || parsed.host !== host) return { saved: false };
  const settings = await getSettings();
  const record = buildRecord(
    { type: TYPES.search, site: parsed.site, host, text: parsed.text, timestamp: Date.now() },
    settings
  );
  if (!record) return { saved: false };
  return { saved: true, result: await upsertRecord(record) };
}

async function handlePrompt(message, host) {
  // O site vem do host da aba que enviou, nunca da mensagem.
  const site = SITES.prompts.find((s) => s.hosts.includes(host));
  if (!site) return { saved: false };
  const settings = await getSettings();
  const record = buildRecord(
    { type: TYPES.prompt, site: site.id, host, text: message.text, timestamp: Date.now() },
    settings
  );
  if (!record) return { saved: false };
  return { saved: true, result: await upsertRecord(record) };
}

async function handleVideo(message, host) {
  const parsed = parseVideoUrl(message.url, SITES.videos);
  if (!parsed || parsed.host !== host) return { saved: false };
  const settings = await getSettings();
  if (!settings.trackVideos) return { saved: false };
  const site = SITES.videos.find((s) => s.id === parsed.site);
  // Sem título (a página não terminou de carregar), guarda o link do vídeo.
  const title = cleanVideoTitle(message.title, site) || parsed.url;
  const record = buildRecord(
    { type: TYPES.video, site: parsed.site, host, text: title, url: parsed.url, timestamp: Date.now() },
    settings
  );
  if (!record) return { saved: false };
  return { saved: true, result: await upsertRecord(record) };
}

const HANDLERS = {
  'search-nav': { valid: (m) => typeof m.url === 'string', run: handleSearchNav },
  prompt: { valid: (m) => typeof m.text === 'string', run: handlePrompt },
  video: {
    valid: (m) => typeof m.url === 'string' && typeof m.title === 'string',
    run: handleVideo
  }
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const host = senderHost(sender);
  if (!host || typeof message !== 'object' || message === null) return false;
  const handler = HANDLERS[message.kind];
  if (!handler || !handler.valid(message)) return false;

  handler
    .run(message, host)
    .then(sendResponse)
    .catch((err) => {
      console.error('[personal-tracker] falha ao gravar', err);
      sendResponse({ saved: false });
    });
  return true; // resposta assíncrona
});

// ---------- sites visitados ----------
// Só funciona com a opção ligada e a permissão "tabs" concedida (pedida na
// tela de Opções). Sem a permissão, o Chrome não informa URL nem título.
// Abas anônimas nunca chegam aqui com dados: a extensão não roda nelas, e
// ainda assim elas são descartadas abaixo.

const VISIT_SETTLE_MS = 1500;
const visitTimers = new Map(); // aba -> timer
const lastVisit = new Map(); // aba -> última URL limpa gravada

async function recordVisit(tabId) {
  visitTimers.delete(tabId);
  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    return; // aba fechada
  }
  if (!tab || tab.incognito || tab.status !== 'complete' || !tab.url) return;
  const clean = cleanVisitUrl(tab.url, SITES);
  if (!clean) return;
  if (lastVisit.get(tabId) === clean.url) return;
  const settings = await getSettings();
  if (!settings.trackVisits) return;
  lastVisit.set(tabId, clean.url);
  const record = buildRecord(
    {
      type: TYPES.visit,
      site: clean.site,
      host: clean.host,
      text: visitTitle(tab.title, clean.url),
      url: clean.url,
      timestamp: Date.now()
    },
    settings
  );
  if (record) await upsertRecord(record);
}

// Espera a aba assentar (fim do carregamento e título atualizado; em sites
// que trocam de página sem recarregar, o título muda depois da URL).
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (tab.incognito || !tab.url) return;
  if (!change.url && !change.title && change.status !== 'complete') return;
  clearTimeout(visitTimers.get(tabId));
  visitTimers.set(
    tabId,
    setTimeout(() => recordVisit(tabId).catch(console.error), VISIT_SETTLE_MS)
  );
});

chrome.tabs.onRemoved.addListener((tabId) => {
  clearTimeout(visitTimers.get(tabId));
  visitTimers.delete(tabId);
  lastVisit.delete(tabId);
});

// Se a permissão for retirada (ex.: em chrome://extensions), desliga a opção.
chrome.permissions.onRemoved.addListener(async (perms) => {
  if (perms.permissions?.includes('tabs')) {
    const stored = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ settings: { ...(stored.settings ?? {}), trackVisits: false } });
  }
});

// ---------- tempo por site ----------
// Conta o tempo da aba ativa na janela em foco, enquanto a pessoa usa o
// computador (ou a aba toca áudio). Faz parte da opção "Sites visitados" e
// usa a mesma permissão. A sessão atual fica em chrome.storage.session, porque
// o service worker pode ser encerrado a qualquer momento; um alarme por minuto
// grava o que já passou, para que fechar o navegador perca no máximo um minuto.

const TIME_ALARM = 'pt-time';
const SESSION_KEY = 'timeSession';
let timeQueue = Promise.resolve();

chrome.idle.setDetectionInterval(IDLE_SECONDS);

// Os eventos chegam em rajadas; processa um de cada vez.
function queueTime(task) {
  timeQueue = timeQueue.then(task).catch((err) => console.error('[personal-tracker] tempo', err));
  return timeQueue;
}

async function saveTime(session, end) {
  const { parts, entry } = closeSession(session, end);
  let first = true;
  for (const { day, ms } of parts) {
    const totals = await getDayTime(day);
    await setDayTime(day, addToDay(totals, session.site, ms, { entry: entry && first, at: end }));
    first = false;
  }
  return entry;
}

// Onde a atenção está agora: domínio da aba ativa na janela em foco, ou null.
async function currentTimeSite() {
  const settings = await getSettings();
  if (settings.paused || !settings.trackVisits) return null;
  if (!(await chrome.permissions.contains({ permissions: ['tabs'] }))) return null;
  let win;
  try {
    win = await chrome.windows.getLastFocused();
  } catch {
    return null;
  }
  if (!win?.focused || win.incognito || win.type !== 'normal') return null;
  const [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
  if (!tab?.url || tab.incognito) return null;
  const state = await chrome.idle.queryState(IDLE_SECONDS);
  if (state === 'locked' || (state === 'idle' && !tab.audible)) return null;
  return timeSiteFor(tab.url, settings);
}

// Fecha a sessão atual se a atenção mudou e abre a próxima.
//   endAt: fim da sessão atual (ex.: quando a inatividade começou)
function updateTime(endAt) {
  return queueTime(async () => {
    const now = Date.now();
    const { [SESSION_KEY]: session } = await chrome.storage.session.get(SESSION_KEY);
    const site = await currentTimeSite();
    if (session && session.site === site) return;
    if (session) await saveTime(session, Math.max(session.start, endAt ?? now));
    if (site) {
      await chrome.storage.session.set({ [SESSION_KEY]: { site, start: now, entered: false, carried: 0 } });
      const alarm = await chrome.alarms.get(TIME_ALARM);
      if (!alarm) chrome.alarms.create(TIME_ALARM, { periodInMinutes: 1 });
    } else {
      await chrome.storage.session.remove(SESSION_KEY);
      await chrome.alarms.clear(TIME_ALARM);
    }
  });
}

// Grava o tempo já passado sem encerrar a sessão, e confere se ela ainda vale.
function flushTime() {
  return queueTime(async () => {
    const now = Date.now();
    const { [SESSION_KEY]: session } = await chrome.storage.session.get(SESSION_KEY);
    if (!session) return chrome.alarms.clear(TIME_ALARM);
    const entered = (await saveTime(session, now)) || session.entered;
    const carried = (session.carried ?? 0) + (now - session.start);
    await chrome.storage.session.set({ [SESSION_KEY]: { ...session, start: now, entered, carried } });
  }).then(() => updateTime());
}

chrome.tabs.onActivated.addListener(() => updateTime());
chrome.windows.onFocusChanged.addListener(() => updateTime());
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (tab.active && (change.url || 'audible' in change)) updateTime();
});
chrome.idle.onStateChanged.addListener((state) => {
  // Ao ficar inativo, os segundos de espera até o aviso não contam.
  updateTime(state === 'idle' ? Date.now() - IDLE_SECONDS * 1000 : undefined);
});

// ---------- retenção ----------

async function purgeOld() {
  const { retentionDays } = await getSettings();
  const cutoff = Date.now() - retentionDays * DAY_MS;
  const removed = await deleteOlderThan(cutoff);
  await deleteReportsBefore(dayKey(cutoff));
  await deleteTimeBefore(dayKey(cutoff));
  if (removed) console.info(`[personal-tracker] ${removed} registro(s) antigo(s) apagado(s)`);
}

// ---------- lembrete diário ----------

// Agenda só a próxima ocorrência (e reagenda ao disparar), para seguir o
// horário local mesmo com horário de verão.
async function scheduleReminder() {
  await chrome.alarms.clear(REMINDER_ALARM);
  const { reminderEnabled, reminderTime } = await getSettings();
  if (!reminderEnabled) return;
  const when = nextReminderTime(Date.now(), reminderTime);
  if (when) chrome.alarms.create(REMINDER_ALARM, { when });
}

async function fireReminder() {
  const today = await listByDay(dayKey(Date.now()));
  if (today.length) {
    chrome.notifications.create(REMINDER_NOTIFICATION, {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title: chrome.i18n.getMessage('notifTitle'),
      message: chrome.i18n.getMessage('notifBody', [String(today.length)])
    });
  }
  await scheduleReminder();
}

chrome.notifications.onClicked.addListener((id) => {
  if (id !== REMINDER_NOTIFICATION) return;
  chrome.notifications.clear(id);
  chrome.tabs.create({ url: chrome.runtime.getURL('pages/report.html') });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.settings) return;
  const before = changes.settings.oldValue ?? {};
  const after = changes.settings.newValue ?? {};
  if (before.reminderEnabled !== after.reminderEnabled || before.reminderTime !== after.reminderTime) {
    scheduleReminder().catch(console.error);
  }
  if (before.paused !== after.paused || before.trackVisits !== after.trackVisits ||
      String(before.ignoredSites) !== String(after.ignoredSites)) {
    updateTime();
  }
});

async function ensureAlarms() {
  const existing = await chrome.alarms.get(RETENTION_ALARM);
  if (!existing) chrome.alarms.create(RETENTION_ALARM, { periodInMinutes: 360, delayInMinutes: 1 });
  await scheduleReminder();
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === RETENTION_ALARM) purgeOld().catch(console.error);
  if (alarm.name === REMINDER_ALARM) fireReminder().catch(console.error);
  if (alarm.name === TIME_ALARM) flushTime();
});

chrome.runtime.onInstalled.addListener(() => {
  ensureAlarms();
  updateTime();
  purgeOld().catch(console.error);
});

chrome.runtime.onStartup.addListener(() => {
  ensureAlarms();
  updateTime();
  purgeOld().catch(console.error);
});
