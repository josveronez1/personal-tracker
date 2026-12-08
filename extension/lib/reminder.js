// Cálculo do próximo horário do lembrete (puro, testável).

export const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

// Próxima ocorrência de "HH:MM" no horário local, estritamente depois de `now`.
export function nextReminderTime(now, hhmm) {
  const m = TIME_RE.exec(hhmm);
  if (!m) return null;
  const next = new Date(now);
  next.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (next.getTime() <= now) next.setDate(next.getDate() + 1);
  return next.getTime();
}
