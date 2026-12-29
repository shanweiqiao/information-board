import { personalValue, savePersonal } from './personal.mjs';
import { draftPrefix } from './personal-state.mjs';
export type Credit = {
  choreographer?: string;
  song?: { title: string; artist?: string };
  description?: { zh: string; en?: string };
};

export type Credits = Record<string, Credit>;

export function readVideoDraft(id: string): Credit | null {
  return personalValue(draftPrefix + id) ?? null;
}

export function writeVideoDraft(id: string, credit: Credit | null) {
  if (!savePersonal(draftPrefix + id, credit)) throw new Error('Draft write failed');
}
