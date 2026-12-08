// Service worker: único ponto que grava registros.
// Os content scripts só avisam "naveguei para esta URL" ou "enviei este texto";
// aqui o remetente é validado, o texto é mascarado e só então é gravado.

import './sites/selectors.js';
import { buildRecord, dayKey, parseSearchUrl, TYPES } from './lib/records.js';
import { getSettings } from './lib/settings.js';
import { upsertRecord, deleteOlderThan, listByDay } from './lib/db.js';
import { deleteReportsBefore } from './lib/reports-store.js';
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

const HANDLERS = {
  'search-nav': { valid: (m) => typeof m.url === 'string', run: handleSearchNav },
  prompt: { valid: (m) => typeof m.text === 'string', run: handlePrompt }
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

// ---------- retenção ----------

async function purgeOld() {
  const { retentionDays } = await getSettings();
  const cutoff = Date.now() - retentionDays * DAY_MS;
  const removed = await deleteOlderThan(cutoff);
  await deleteReportsBefore(dayKey(cutoff));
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
});

async function ensureAlarms() {
  const existing = await chrome.alarms.get(RETENTION_ALARM);
  if (!existing) chrome.alarms.create(RETENTION_ALARM, { periodInMinutes: 360, delayInMinutes: 1 });
  await scheduleReminder();
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === RETENTION_ALARM) purgeOld().catch(console.error);
  if (alarm.name === REMINDER_ALARM) fireReminder().catch(console.error);
});

chrome.runtime.onInstalled.addListener(() => {
  ensureAlarms();
  purgeOld().catch(console.error);
});

chrome.runtime.onStartup.addListener(() => {
  ensureAlarms();
  purgeOld().catch(console.error);
});
