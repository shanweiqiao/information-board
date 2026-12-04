export type Credit = {
  choreographer?: string;
  song?: { title: string; artist?: string };
  description?: { zh: string; en?: string };
};

export type Credits = Record<string, Credit>;

const endpoint = 'https://api.github.com/repos/shanweiqiao/information-board/contents/site/src/data/hobby-video-credits.json';

export async function saveVideoCredit(id: string, before: Credit | undefined, edit: Credit, token: string) {
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
  };
  const request: RequestInit = { headers, credentials: 'omit', cache: 'no-store', redirect: 'error' };
  const same = (left?: Credit, right?: Credit) => JSON.stringify(left) === JSON.stringify(right);

  for (let attempt = 0; attempt < 2; attempt++) {
    const source = await fetch(`${endpoint}?ref=main`, { ...request, signal: AbortSignal.timeout(12000) });
    if ([401, 403, 404].includes(source.status)) return 'permission';
    if (!source.ok) return 'error';
    const file = await source.json();
    if (!file.sha || file.encoding !== 'base64' || typeof file.content !== 'string') return 'error';

    const bytes = Uint8Array.from(atob(file.content), (byte) => byte.charCodeAt(0));
    const credits: Credits = JSON.parse(new TextDecoder().decode(bytes));
    if (same(credits[id], edit)) return 'unchanged';
    if (!same(credits[id], before)) return 'conflict';

    const updated = JSON.stringify({ ...credits, [id]: edit }, null, 2) + '\n';
    const content = btoa(Array.from(new TextEncoder().encode(updated), (byte) => String.fromCharCode(byte)).join(''));
    const saved = await fetch(endpoint, {
      ...request, method: 'PUT', signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ branch: 'main', sha: file.sha, message: `Update video credits for ${id}`, content }),
    });
    if (saved.ok) return 'saved';
    if ([401, 403, 404].includes(saved.status)) return 'permission';
    if (saved.status !== 409) return 'error';
  }
  return 'conflict';
}
