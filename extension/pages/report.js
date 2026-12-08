import '../sites/selectors.js';
import { applyI18n, t, typeLabel } from '../lib/i18n.js';
import { listByDay, listDays } from '../lib/db.js';
import { dayKey } from '../lib/records.js';
import { buildReportInput, exportDayMarkdown, resolveReportLanguage, timeOf } from '../lib/report.js';
import { getSettings, updateSettings } from '../lib/settings.js';
import { renderMarkdown } from '../lib/markdown.js';
import { pingHost, generateReport } from '../lib/native.js';
import { getReport, saveReport } from '../lib/reports-store.js';
import { getDayTime } from '../lib/time-store.js';
import { rankSites, formatDuration } from '../lib/timetrack.js';

const $ = (id) => document.getElementById(id);
const siteLabels = Object.fromEntries(
  [...globalThis.PT_SITES.search, ...globalThis.PT_SITES.videos, ...globalThis.PT_SITES.prompts].map((s) => [s.id, s.label])
);
let language = resolveReportLanguage('auto', chrome.i18n.getUILanguage());

let rows = [];
let timeSites = [];
const includedTime = () => ($('include-time').checked ? timeSites : []);
const excluded = new Set();
let hostOk = false;
let busy = false;

const selectedRows = () => rows.filter((r) => !excluded.has(r.id));
const currentDay = () => $('day').value;

// ---------- host ----------

async function checkHost() {
  const res = await pingHost();
  const el = $('host-status');
  hostOk = res.ok && res.claudeConfigured;
  if (hostOk) el.textContent = t('hostReady', [res.reportsDir]);
  else if (res.ok) el.textContent = t('hostNoClaude');
  else if (res.error === 'not_installed') el.textContent = t('hostNotInstalled');
  else el.textContent = t('hostError', [res.detail || res.error]);
  updateGenerateButton();
}

// ---------- dias e registros ----------

async function loadDays() {
  const today = dayKey(Date.now());
  const days = await listDays();
  if (!days.includes(today)) days.unshift(today);
  const wanted = new URLSearchParams(location.search).get('day');
  $('day').replaceChildren(
    ...days.map((d) => {
      const opt = document.createElement('option');
      opt.value = d;
      opt.textContent = d === today ? `${d} (${t('today')})` : d;
      return opt;
    })
  );
  $('day').value = days.includes(wanted) ? wanted : today;
}

function renderReview() {
  $('review-list').replaceChildren(
    ...rows.map((r) => {
      const li = document.createElement('li');
      li.classList.toggle('excluded', excluded.has(r.id));
      const label = document.createElement('label');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = !excluded.has(r.id);
      box.addEventListener('change', () => {
        box.checked ? excluded.delete(r.id) : excluded.add(r.id);
        li.classList.toggle('excluded', !box.checked);
        updateSelection();
      });
      const time = document.createElement('span');
      time.className = 'muted';
      time.textContent = timeOf(r.timestamp);
      const site = document.createElement('span');
      site.className = 'muted';
      site.textContent = `${typeLabel(r.type)} · ${siteLabels[r.site] ?? r.site}`;
      const text = document.createElement('span');
      text.className = 'text';
      text.textContent = r.count > 1 ? `${r.text}  (×${r.count})` : r.text;
      label.append(box, time, site, text);
      li.append(label);
      return li;
    })
  );
  $('review-empty').hidden = rows.length > 0;
  updateSelection();
}

function updateSelection() {
  const selected = selectedRows();
  $('selected-count').textContent = t('selectedCount', [String(selected.length), String(rows.length)]);
  $('consent-text').textContent = t(includedTime().length ? 'consentLabelTime' : 'consentLabel', [String(selected.length)]);
  $('exact-input').textContent = hasSomething()
    ? buildReportInput({ day: currentDay(), language, records: selected, siteLabels, timeSites: includedTime() })
    : '';
  // Mudou o que será enviado: pede a confirmação de novo.
  $('consent').checked = false;
  updateGenerateButton();
}

const hasSomething = () => selectedRows().length > 0 || includedTime().length > 0;

function updateGenerateButton() {
  $('generate').disabled = busy || !hostOk || !$('consent').checked || !hasSomething();
}

function renderTimeReview() {
  $('time-review').hidden = timeSites.length === 0;
  const total = timeSites.reduce((n, r) => n + r.ms, 0);
  $('include-time-text').textContent = t('includeTime', [String(timeSites.length), formatDuration(total)]);
  $('time-preview').textContent = timeSites
    .slice(0, 8)
    .map((r) => `${r.site} ${formatDuration(r.ms)}`)
    .join(' · ');
}

async function showSavedReport() {
  const report = await getReport(currentDay());
  $('saved-report').hidden = !report;
  if (!report) return;
  $('report-body').replaceChildren(renderMarkdown(report.markdown));
  const when = new Date(report.generatedAt).toLocaleString();
  $('saved-meta').textContent = report.path ? t('savedAt', [when, report.path]) : t('generatedAt', [when]);
}

async function loadDay() {
  rows = await listByDay(currentDay());
  timeSites = rankSites(await getDayTime(currentDay()));
  excluded.clear();
  renderTimeReview();
  renderReview();
  await showSavedReport();
  const url = new URL(location.href);
  url.searchParams.set('day', currentDay());
  history.replaceState(null, '', url);
}

// ---------- ações ----------

async function generate() {
  const selected = selectedRows();
  if (!hasSomething() || busy) return;
  const day = currentDay();
  const input = buildReportInput({ day, language, records: selected, siteLabels, timeSites: includedTime() });
  busy = true;
  updateGenerateButton();
  const status = $('gen-status');
  status.className = '';
  status.textContent = t('statusStarting');

  const res = await generateReport({ day, input }, (stage) => {
    status.textContent = stage === 'saving' ? t('statusSaving') : t('statusRunning');
  });

  busy = false;
  if (res.ok) {
    await saveReport(day, { markdown: res.markdown, path: res.path, generatedAt: Date.now() });
    status.textContent = res.path ? t('statusDone') : t('statusDoneNotSaved', [res.saveError ?? '']);
    $('consent').checked = false;
    await showSavedReport();
    $('saved-report').scrollIntoView({ behavior: 'smooth' });
  } else {
    status.className = 'error';
    const key = `error_${res.error}`;
    const msg = chrome.i18n.getMessage(key) || t('error_generic', [res.error]);
    status.textContent = res.detail ? `${msg} (${res.detail})` : msg;
  }
  updateGenerateButton();
}

function exportMarkdown() {
  const md = exportDayMarkdown({
    day: currentDay(),
    records: selectedRows(),
    siteLabels,
    timeSites: includedTime(),
    formatTime: formatDuration,
    labels: {
      title: t('exportTitle'),
      searches: t('exportSearches'),
      prompts: t('exportPrompts'),
      videos: t('exportVideos'),
      visits: t('exportVisits'),
      time: t('timeTitle'),
      entries: t('entriesWord'),
      none: t('exportNone'),
      note: t('exportNote')
    }
  });
  const url = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `personal-tracker-${currentDay()}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('day').addEventListener('change', loadDay);
$('select-all').addEventListener('click', () => { excluded.clear(); renderReview(); });
$('select-none').addEventListener('click', () => { rows.forEach((r) => excluded.add(r.id)); renderReview(); });
$('consent').addEventListener('change', updateGenerateButton);
$('include-time').addEventListener('change', updateSelection);
$('generate').addEventListener('click', generate);
$('export').addEventListener('click', exportMarkdown);
$('report-language').addEventListener('change', async () => {
  const reportLanguage = $('report-language').value;
  await updateSettings({ reportLanguage });
  language = resolveReportLanguage(reportLanguage, chrome.i18n.getUILanguage());
  updateSelection(); // atualiza o texto exato e pede a confirmação de novo
});

applyI18n();
{
  const { reportLanguage } = await getSettings();
  $('report-language').value = reportLanguage;
  language = resolveReportLanguage(reportLanguage, chrome.i18n.getUILanguage());
}
await loadDays();
await loadDay();
await checkHost();
