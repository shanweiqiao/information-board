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

export interface ConferenceDeadline {
  conference: string;
  year: number;
  rank: string | null;
  kind: string;
  comment: string;
  cutoff: string;
  pairedCutoff?: string;
  url: string;
  source: string;
}

export function submissionRound(entry: ConferenceDeadline) {
  if (!entry.pairedCutoff) return entry;
  return JSON.stringify([
    entry.source, entry.conference, entry.year, entry.url, entry.comment,
    entry.kind === 'abstract' ? entry.cutoff : entry.pairedCutoff,
    entry.kind === 'paper' ? entry.cutoff : entry.pairedCutoff,
  ]);
}

export function roundCutoff(cutoffs: number[], now: number) {
  return cutoffs.find((cutoff) => cutoff > now) ?? cutoffs[cutoffs.length - 1];
}
