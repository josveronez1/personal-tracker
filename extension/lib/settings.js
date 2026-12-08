// Configurações do usuário, guardadas em chrome.storage.local (só neste navegador).

export const DEFAULT_SETTINGS = Object.freeze({
  paused: false,
  ignoredTerms: [],
  ignoredSites: [],
  retentionDays: 30,
  reminderEnabled: true,
  reminderTime: '21:00',
  reportLanguage: 'auto', // 'auto' (idioma do navegador), 'pt-BR' ou 'en'
  trackVideos: true, // vídeos abertos no YouTube
  trackVisits: false // páginas visitadas em qualquer site (exige a permissão "tabs")
});

export const RETENTION_MIN = 1;
export const RETENTION_MAX = 3650;

export async function getSettings() {
  const stored = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(stored.settings ?? {}) };
}

export async function updateSettings(patch) {
  const next = { ...(await getSettings()), ...patch };
  await chrome.storage.local.set({ settings: next });
  return next;
}

export function clampRetention(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return DEFAULT_SETTINGS.retentionDays;
  return Math.min(RETENTION_MAX, Math.max(RETENTION_MIN, n));
}
