export const daySeconds = 86400;

export function deadlinePeriod(seconds: number) {
  if (seconds <= 0) return 'past';
  if (seconds <= 7 * daySeconds) return 'week';
  if (seconds <= 30 * daySeconds) return 'month';
  return 'later';
}

export function submissionStage(kind: string, comment: string) {
  if (kind === 'abstract') return 'abstract';
  if (/\bcommitment\b/i.test(comment)) return 'commitment';
  if (/\bARR\b/i.test(comment)) return 'arr';
  return 'paper';
}
