export type Credit = {
  choreographer?: string;
  song?: { title: string; artist?: string };
  description?: { zh: string; en?: string };
};

export type Credits = Record<string, Credit>;

const draftPrefix = 'information-board:video-credit-draft:';

export function readVideoDraft(id: string): Credit | null {
  try {
    return JSON.parse(localStorage.getItem(draftPrefix + id) ?? 'null');
  } catch {
    return null;
  }
}

export function writeVideoDraft(id: string, credit: Credit | null) {
  if (credit) localStorage.setItem(draftPrefix + id, JSON.stringify(credit));
  else localStorage.removeItem(draftPrefix + id);
}
