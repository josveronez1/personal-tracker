// Traduz os elementos marcados com data-i18n, data-i18n-placeholder e data-i18n-title.

export function t(key, substitutions) {
  return chrome.i18n.getMessage(key, substitutions) || key;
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
