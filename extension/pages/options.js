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
  $('track-videos').checked = settings.trackVideos;
  // A opção só vale com a permissão concedida (ela pode ter sido retirada fora daqui).
  const hasTabs = await chrome.permissions.contains({ permissions: ['tabs'] });
  $('track-visits').checked = settings.trackVisits && hasTabs;
}

function flashSaved(id) {
  $(id).textContent = t('saved');
  setTimeout(() => ($(id).textContent = ''), 2000);
}

$('track-videos').addEventListener('change', async () => {
  await updateSettings({ trackVideos: $('track-videos').checked });
  flashSaved('capture-saved');
});

// Ligar pede a permissão "tabs" (o Chrome mostra o aviso de histórico de
// navegação); desligar devolve a permissão.
$('track-visits').addEventListener('change', async () => {
  const box = $('track-visits');
  if (box.checked) {
    let granted = false;
    try {
      granted = await chrome.permissions.request({ permissions: ['tabs'] });
    } catch (err) {
      console.error(err);
    }
    if (!granted) {
      box.checked = false;
      return;
    }
    await updateSettings({ trackVisits: true });
  } else {
    await updateSettings({ trackVisits: false });
    await chrome.permissions.remove({ permissions: ['tabs'] }).catch(() => {});
  }
  flashSaved('capture-saved');
});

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
