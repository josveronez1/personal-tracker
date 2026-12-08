// Valores compartilhados entre o host, o instalador e os testes.

// Nome do host de Native Messaging (minúsculas, números, "_" e ".").
export const HOST_NAME = 'com.personal_tracker.host';

// ID fixo da extensão, derivado do campo "key" do manifest.json
// (há um teste que confere os dois).
export const EXTENSION_ID = 'mpjgcoffgobbhjejfmhhodhibopoclom';
export const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}/`;

// Limites do Native Messaging: host -> Chrome até 1 MB; Chrome -> host até 64 MiB.
export const MAX_OUTGOING_BYTES = 1024 * 1024;
export const MAX_INCOMING_BYTES = 64 * 1024 * 1024;

// Limites próprios.
export const MAX_INPUT_CHARS = 2_000_000; // texto enviado ao Claude
export const MAX_REPORT_CHARS = 400_000; // relatório devolvido à extensão
export const CLAUDE_TIMEOUT_MS = 10 * 60 * 1000;

export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
