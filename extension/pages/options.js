import { applyI18n, t } from '../lib/i18n.js';
import { getSettings, updateSettings, clampRetention } from '../lib/settings.js';
import { deleteOlderThan } from '../lib/db.js';
import { TIME_RE } from '../lib/reminder.js';

const $ = (id) => document.getElementById(id);

async function load() {
  const settings = await getSettings();
  $('retention').value = settings.retentionDays;
  $('reminder-enabled').checked = settings.reminderEnabled;
  $('reminder-time').value = settings.reminderTime;
  $('report-language').value = settings.reportLanguage;
}

$('form-options').addEventListener('submit', async (e) => {
  e.preventDefault();
  const retentionDays = clampRetention($('retention').value);
  const time = $('reminder-time').value;
  await updateSettings({
    retentionDays,
    reminderEnabled: $('reminder-enabled').checked,
    reportLanguage: $('report-language').value,
    ...(TIME_RE.test(time) ? { reminderTime: time } : {})
  });
  await deleteOlderThan(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  $('retention').value = retentionDays;
  $('saved').textContent = t('saved');
  setTimeout(() => ($('saved').textContent = ''), 2000);
});

applyI18n();
load();
