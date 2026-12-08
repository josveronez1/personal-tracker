// Traduz os elementos marcados com data-i18n, data-i18n-placeholder e data-i18n-title.

export function t(key, substitutions) {
  return chrome.i18n.getMessage(key, substitutions) || key;
}

const TYPE_KEYS = { search: 'typeSearch', prompt: 'typePrompt', video: 'typeVideo', visit: 'typeVisit' };

// Nome do tipo de registro no idioma da interface.
export function typeLabel(type) {
  return TYPE_KEYS[type] ? t(TYPE_KEYS[type]) : type;
}

export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
  });
  const lang = chrome.i18n.getUILanguage();
  document.documentElement.lang = lang.startsWith('pt') ? 'pt-BR' : 'en';
}
