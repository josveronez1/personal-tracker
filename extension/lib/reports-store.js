// Cópia dos relatórios gerados, para mostrar na extensão.
// O arquivo .md fica na pasta de relatórios do usuário (fora do navegador).

const KEY = 'reports';

export async function getReport(day) {
  const { [KEY]: all = {} } = await chrome.storage.local.get(KEY);
  return all[day] ?? null;
}

export async function saveReport(day, report) {
  const { [KEY]: all = {} } = await chrome.storage.local.get(KEY);
  all[day] = report;
  await chrome.storage.local.set({ [KEY]: all });
}

// Apaga cópias de dias anteriores a `day` (AAAA-MM-DD).
export async function deleteReportsBefore(day) {
  const { [KEY]: all = {} } = await chrome.storage.local.get(KEY);
  const kept = Object.fromEntries(Object.entries(all).filter(([d]) => d >= day));
  if (Object.keys(kept).length !== Object.keys(all).length) await chrome.storage.local.set({ [KEY]: kept });
}

export async function deleteReport(day) {
  const { [KEY]: all = {} } = await chrome.storage.local.get(KEY);
  delete all[day];
  await chrome.storage.local.set({ [KEY]: all });
}
