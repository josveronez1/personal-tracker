// Tempo por site, guardado em chrome.storage.local com uma chave por dia:
//   "time:AAAA-MM-DD" -> { "github.com": { ms, entries, first, last }, ... }

const PREFIX = 'time:';
const keyOf = (day) => `${PREFIX}${day}`;

export async function getDayTime(day) {
  const key = keyOf(day);
  const stored = await chrome.storage.local.get(key);
  return stored[key] ?? {};
}

export async function setDayTime(day, totals) {
  await chrome.storage.local.set({ [keyOf(day)]: totals });
}

export async function listTimeDays() {
  const all = await chrome.storage.local.get(null);
  return Object.keys(all)
    .filter((k) => k.startsWith(PREFIX))
    .map((k) => k.slice(PREFIX.length))
    .sort()
    .reverse();
}

export async function deleteDayTime(day) {
  await chrome.storage.local.remove(keyOf(day));
}

export async function deleteSiteTime(day, site) {
  const totals = await getDayTime(day);
  delete totals[site];
  await setDayTime(day, totals);
}

export async function deleteAllTime() {
  const days = await listTimeDays();
  if (days.length) await chrome.storage.local.remove(days.map(keyOf));
}

// Apaga dias anteriores a `day` (AAAA-MM-DD).
export async function deleteTimeBefore(day) {
  const old = (await listTimeDays()).filter((d) => d < day);
  if (old.length) await chrome.storage.local.remove(old.map(keyOf));
}
