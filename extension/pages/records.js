import '../sites/selectors.js';
import { applyI18n, t, typeLabel } from '../lib/i18n.js';
import { listByDay, listDays, deleteRecord, deleteDay, deleteAll } from '../lib/db.js';
import { dayKey, foldText } from '../lib/records.js';
import { getDayTime, listTimeDays, deleteDayTime, deleteSiteTime, deleteAllTime } from '../lib/time-store.js';
import { rankSites, formatDuration } from '../lib/timetrack.js';

const $ = (id) => document.getElementById(id);
const siteLabels = Object.fromEntries(
  [...globalThis.PT_SITES.search, ...globalThis.PT_SITES.videos, ...globalThis.PT_SITES.prompts].map((s) => [s.id, s.label])
);
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

let currentRows = [];

async function loadDays() {
  const today = dayKey(Date.now());
  const days = [...new Set([...(await listDays()), ...(await listTimeDays())])].sort().reverse();
  if (!days.includes(today)) days.unshift(today);
  const select = $('filter-day');
  const previous = select.value || today;
  select.replaceChildren(
    ...days.map((d) => {
      const opt = document.createElement('option');
      opt.value = d;
      opt.textContent = d === today ? `${d} (${t('today')})` : d;
      return opt;
    })
  );
  select.value = days.includes(previous) ? previous : today;
}

function renderRows() {
  const type = $('filter-type').value;
  const query = foldText($('filter-text').value);
  const rows = currentRows.filter(
    (r) => (!type || r.type === type) && (!query || foldText(`${r.text} ${r.url ?? ''}`).includes(query))
  );

  $('rows').replaceChildren(
    ...rows.map((r) => {
      const tr = document.createElement('tr');
      const cell = (cls, text) => {
        const td = document.createElement('td');
        td.className = cls;
        td.textContent = text;
        return td;
      };
      const typeCell = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = 'type';
      badge.textContent = typeLabel(r.type);
      typeCell.append(badge);

      const actions = document.createElement('td');
      const del = document.createElement('button');
      del.className = 'icon danger';
      del.textContent = t('delete');
      del.setAttribute('aria-label', t('deleteRecord'));
      del.addEventListener('click', async () => {
        await deleteRecord(r.id);
        await refresh();
      });
      actions.append(del);

      const textCell = cell('text', '');
      if (r.url) {
        // Vídeos e sites: o título leva ao endereço gravado (só https).
        const a = document.createElement('a');
        a.href = r.url.startsWith('https://') ? r.url : `https://${r.url}`;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = r.text;
        a.title = r.url;
        textCell.append(a);
      } else {
        textCell.textContent = r.text;
      }

      tr.append(
        cell('time', timeFormat.format(r.timestamp)),
        typeCell,
        cell('site', siteLabels[r.site] ?? r.site),
        textCell,
        cell('count', r.count > 1 ? `×${r.count}` : ''),
        actions
      );
      return tr;
    })
  );

  $('empty').hidden = rows.length > 0;
  $('summary').textContent = t('recordsSummary', [String(rows.length), String(currentRows.length)]);
}

async function renderTime() {
  const day = $('filter-day').value;
  const ranked = rankSites(await getDayTime(day));
  $('time-card').hidden = ranked.length === 0;
  const total = ranked.reduce((n, r) => n + r.ms, 0);
  const top = ranked[0]?.ms || 1;
  $('time-summary').textContent = t('timeSummary', [formatDuration(total), String(ranked.length)]);
  $('time-rows').replaceChildren(
    ...ranked.map((r) => {
      const tr = document.createElement('tr');
      const td = (text) => {
        const el = document.createElement('td');
        el.textContent = text;
        return el;
      };
      const siteCell = td(r.site);
      const bar = document.createElement('span');
      bar.className = 'bar';
      bar.style.width = `${Math.max(2, Math.round((r.ms / top) * 100))}%`;
      siteCell.append(bar);
      const actions = document.createElement('td');
      const del = document.createElement('button');
      del.className = 'icon danger';
      del.textContent = t('delete');
      del.setAttribute('aria-label', t('deleteSiteTime', [r.site]));
      del.addEventListener('click', async () => {
        await deleteSiteTime(day, r.site);
        await renderTime();
      });
      actions.append(del);
      const firstLast = r.first ? `${timeFormat.format(r.first)}–${timeFormat.format(r.last)}` : '';
      tr.append(siteCell, td(formatDuration(r.ms)), td(String(r.entries)), td(firstLast), actions);
      return tr;
    })
  );
}

async function refresh() {
  await loadDays();
  currentRows = await listByDay($('filter-day').value);
  renderRows();
  await renderTime();
}

$('filter-day').addEventListener('change', refresh);
$('filter-type').addEventListener('change', renderRows);
$('filter-text').addEventListener('input', renderRows);

$('delete-day').addEventListener('click', async () => {
  const day = $('filter-day').value;
  if (!confirm(t('confirmDeleteDay', [day]))) return;
  await deleteDay(day);
  await deleteDayTime(day);
  await refresh();
});

$('delete-all').addEventListener('click', async () => {
  if (!confirm(t('confirmDeleteAll'))) return;
  await deleteAll();
  await deleteAllTime();
  await refresh();
});

applyI18n();
refresh();
