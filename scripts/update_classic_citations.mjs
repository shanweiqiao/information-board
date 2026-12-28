// Keep the existing reading notes and refresh only the chosen record for each paper.
import { readFile, writeFile, rename } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const normalize = text => text?.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export async function refreshClassics(snapshot, fetcher = fetch, now = new Date()) {
  const papers = [];
  for (let i = 0; i < snapshot.papers.length; i += 80) {
    const batch = snapshot.papers.slice(i, i + 80);
    const url = new URL('https://api.openalex.org/works');
    url.search = new URLSearchParams({
      filter: 'openalex_id:' + batch.map(paper => paper.id).join('|'),
      select: 'id,title,cited_by_count', per_page: '100',
    });
    const response = await fetcher(url, {signal: AbortSignal.timeout(15_000)});
    if (!response.ok) throw new Error('OpenAlex HTTP ' + response.status);
    const records = new Map((await response.json()).results.map(row => [row.id, row]));
    for (const paper of batch) {
      const work = records.get('https://openalex.org/' + paper.id);
      if (!work || normalize(work.title) !== normalize(paper.title) ||
          !Number.isSafeInteger(work.cited_by_count) || work.cited_by_count <= 0) {
        throw new Error('Missing or mismatched record ' + paper.id);
      }
      papers.push({ ...paper, citations: work.cited_by_count });
    }
  }
  return { ...snapshot, checkedAt: now.toISOString().slice(0, 10), papers };
}

async function main() {
  const path = new URL('../data/reader-classics.json', import.meta.url);
  const tmp = new URL('../data/reader-classics.json.tmp', import.meta.url);
  const snapshot = JSON.parse(await readFile(path, 'utf8'));
  if (!process.argv.includes('--force') && Date.now() - Date.parse(snapshot.checkedAt) < 7 * 86_400_000) return;
  const fresh = await refreshClassics(snapshot);
  await writeFile(tmp, JSON.stringify(fresh, null, 2) + '\n');
  await rename(tmp, path);
  console.log(fresh.papers.length + ' verified OpenAlex records on ' + fresh.checkedAt);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
