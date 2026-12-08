// Mascaramento de dados sensíveis. Roda ANTES de qualquer gravação.
//
// Regra geral: na dúvida, mascarar. Um falso positivo apaga um pedaço de texto
// inofensivo; um falso negativo grava um segredo.

export const LABELS = Object.freeze({
  privateKey: '[CHAVE_PRIVADA]',
  apiKey: '[CHAVE_API]',
  token: '[TOKEN]',
  password: '[SENHA]',
  credentials: '[CREDENCIAIS]',
  email: '[EMAIL]',
  cpf: '[CPF]',
  cnpj: '[CNPJ]',
  card: '[CARTAO]'
});

// ---------- validadores ----------

export function isValidCpf(value) {
  const d = String(value).replace(/\D/g, '');
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const calc = (len) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(d[9]) && calc(10) === Number(d[10]);
}

// Aceita o CNPJ numérico e o alfanumérico (em vigor desde julho de 2026):
// cada caractere vale (código ASCII - 48) e os dígitos verificadores são numéricos.
export function isValidCnpj(value) {
  const c = String(value).toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (c.length !== 14 || !/^[0-9A-Z]{12}\d{2}$/.test(c)) return false;
  if (/^(\d)\1{13}$/.test(c)) return false;
  const val = (ch) => ch.charCodeAt(0) - 48;
  const dv = (len) => {
    const weights = len === 12
      ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
      : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < len; i++) sum += val(c[i]) * weights[i];
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === Number(c[12]) && dv(13) === Number(c[13]);
}

export function passesLuhn(value) {
  const d = String(value).replace(/\D/g, '');
  if (d.length < 13 || d.length > 19 || /^(\d)\1+$/.test(d)) return false;
  let sum = 0;
  let double = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = Number(d[i]);
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

// ---------- padrões ----------

const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g;

const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g;

const API_KEYS = [
  /\bsk-ant-[A-Za-z0-9_-]{10,}/g, // Anthropic
  /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/g, // OpenAI
  /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{10,}/g, // Stripe
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g, // GitHub
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bglpat-[A-Za-z0-9_-]{20,}/g, // GitLab
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, // AWS
  /\bAIza[0-9A-Za-z_-]{35}/g, // Google
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, // Slack
  /\bhf_[A-Za-z0-9]{30,}/g, // Hugging Face
  /\bnpm_[A-Za-z0-9]{36}\b/g // npm
];

const AUTH_HEADER = /\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{8,}/gi;

// scheme://usuario:senha@host
const URL_CREDENTIALS = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi;

// "senha: xyz", "password=xyz", "minha senha é xyz", "?token=xyz"
const PASSWORD_NAMES = 'password|passwd|passphrase|pwd|senha|pass';
const SECRET_NAMES =
  'access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|api[_-]?key|apikey|' +
  'client[_-]?secret|secret[_-]?key|private[_-]?key|secret|segredo|token|chave|auth';
const KV = new RegExp(
  `\\b(${PASSWORD_NAMES}|${SECRET_NAMES})` + // nome
  `(\\s*[:=]\\s*|\\s+(?:é|eh|is|=)\\s+)` + // separador
  // valor entre aspas (pode ter espaços) ou sem aspas; não remascara rótulos
  `(?:(["'\`])(?!\\[)([^"'\`\\n]+)\\3|(?!\\[)([^\\s"'\`,;&]+))`,
  'gi'
);
const PASSWORD_NAME_RE = new RegExp(`^(?:${PASSWORD_NAMES})$`, 'i');

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

// CNPJ formatado (numérico ou alfanumérico) e CNPJ só com dígitos
const CNPJ_FORMATTED = /\b[0-9A-Z]{2}\.[0-9A-Z]{3}\.[0-9A-Z]{3}\/[0-9A-Z]{4}-\d{2}\b/gi;
const CNPJ_PLAIN = /\b[0-9A-Z]{12}\d{2}\b/gi;

const CPF_FORMATTED = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|\b\d{9}-\d{2}\b/g;
const CPF_PLAIN = /\b\d{11}\b/g;

const CARD = /\b\d(?:[ -]?\d){12,18}\b/g;

// Sequência longa misturando letras e números: provável token/hash.
const GENERIC_TOKEN = /\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}\b/g;

// ---------- função principal ----------

export function mask(input) {
  if (typeof input !== 'string' || input === '') return '';
  let t = input;

  t = t.replace(PRIVATE_KEY, LABELS.privateKey);
  t = t.replace(JWT, LABELS.token);
  for (const re of API_KEYS) t = t.replace(re, LABELS.apiKey);
  t = t.replace(AUTH_HEADER, (_m, scheme) => `${scheme} ${LABELS.token}`);
  t = t.replace(URL_CREDENTIALS, (_m, scheme) => `${scheme}${LABELS.credentials}@`);
  t = t.replace(KV, (match, name, sep, quotedMark, quotedValue, bareValue) => {
    const quote = quotedMark ?? '';
    const value = quotedValue ?? bareValue;
    const isPassword = PASSWORD_NAME_RE.test(name);
    // Para nomes genéricos (token, chave, auth...) só mascara valores com cara de segredo,
    // para não apagar frases como "token: o que é?".
    if (!isPassword && !(value.length >= 16 || (value.length >= 6 && /\d/.test(value)))) {
      return match;
    }
    return `${name}${sep}${quote}${isPassword ? LABELS.password : LABELS.token}${quote}`;
  });
  t = t.replace(EMAIL, LABELS.email);
  t = t.replace(CNPJ_FORMATTED, LABELS.cnpj);
  t = t.replace(CNPJ_PLAIN, (m) => (isValidCnpj(m) ? LABELS.cnpj : m));
  t = t.replace(CPF_FORMATTED, LABELS.cpf);
  t = t.replace(CPF_PLAIN, (m) => (isValidCpf(m) ? LABELS.cpf : m));
  t = t.replace(CARD, (m) => (passesLuhn(m) ? LABELS.card : m));
  t = t.replace(GENERIC_TOKEN, LABELS.token);

  return t;
}
