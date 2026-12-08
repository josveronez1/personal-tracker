import { applyI18n, t } from '../lib/i18n.js';
import { getSettings, updateSettings } from '../lib/settings.js';
import { listByDay } from '../lib/db.js';
import { dayKey, normalizeText, normalizeSiteEntry } from '../lib/records.js';
import { getDayTime } from '../lib/time-store.js';
import { rankSites, formatDuration } from '../lib/timetrack.js';

const $ = (id) => document.getElementById(id);

function renderChips(listEl, items, onRemove) {
  listEl.replaceChildren(
    ...items.map((item) => {
      const li = document.createElement('li');
      const span = document.createElement('span');
      span.textContent = item;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = '×';
      btn.setAttribute('aria-label', t('removeItem', [item]));
      btn.addEventListener('click', () => onRemove(item));
      li.append(span, btn);
      return li;
    })
  );
}

async function render() {
  const settings = await getSettings();

  const status = $('status');
  status.textContent = settings.paused ? t('statusPaused') : t('statusActive');
  status.className = `badge ${settings.paused ? 'off' : 'on'}`;
  $('toggle-pause').textContent = settings.paused ? t('resume') : t('pause');

  const today = await listByDay(dayKey(Date.now()));
  for (const type of ['search', 'prompt', 'video', 'visit']) {
    $(`count-${type}`).textContent = today.filter((r) => r.type === type).length;
  }

  // Onde o tempo foi gasto hoje (só com "Sites visitados" ligado).
  const top = rankSites(await getDayTime(dayKey(Date.now()))).slice(0, 3);
  $('top-time').hidden = top.length === 0;
  $('top-time').replaceChildren(
    ...top.map((r) => {
      const li = document.createElement('li');
      const span = document.createElement('span');
      span.textContent = formatDuration(r.ms);
      li.append(r.site, span);
      return li;
    })
  );

  renderChips($('list-terms'), settings.ignoredTerms, async (item) => {
    await updateSettings({ ignoredTerms: settings.ignoredTerms.filter((x) => x !== item) });
    render();
  });
  renderChips($('list-sites'), settings.ignoredSites, async (item) => {
    await updateSettings({ ignoredSites: settings.ignoredSites.filter((x) => x !== item) });
    render();
  });
}

$('toggle-pause').addEventListener('click', async () => {
  const { paused } = await getSettings();
  await updateSettings({ paused: !paused });
  render();
});

$('form-term').addEventListener('submit', async (e) => {
  e.preventDefault();
  const value = normalizeText($('input-term').value);
  if (!value) return;
  const { ignoredTerms } = await getSettings();
  if (!ignoredTerms.includes(value)) await updateSettings({ ignoredTerms: [...ignoredTerms, value] });
  $('input-term').value = '';
  render();
});

$('form-site').addEventListener('submit', async (e) => {
  e.preventDefault();
  const value = normalizeSiteEntry($('input-site').value);
  if (!value) return;
  const { ignoredSites } = await getSettings();
  if (!ignoredSites.includes(value)) await updateSettings({ ignoredSites: [...ignoredSites, value] });
  $('input-site').value = '';
  render();
});

$('open-records').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('pages/records.html') });
});
$('open-report').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('pages/report.html') });
});
$('open-options').addEventListener('click', () => chrome.runtime.openOptionsPage());

applyI18n();
render();
