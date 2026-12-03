import { readFile, writeFile, rename } from 'node:fs/promises';
import { findCitationPapers, getRecentAuthorWorks } from '../site/public/live/paper-index.mjs';

const readJson = (file) => readFile(file, 'utf8').then(JSON.parse);
const input = new URL('../data/reader-citation-topics.json', import.meta.url);
const output = new URL('../data/reader-paper-index.json', import.meta.url);
const temp = new URL('../data/reader-paper-index.json.tmp', import.meta.url);
const topics = await readJson(input);
const previous = await readJson(output).catch((error) => {
  if (error.code !== 'ENOENT') throw error;
  return {};
});
const index = previous.topics ?? previous;
const now = Date.now();
const checkedAt = new Date(now).toISOString().slice(0, 10);
const authorCutoff = new Date(now - 7 * 86_400_000).toISOString().slice(0, 10);
let changed = false;
for (const [topic, termGroups] of Object.entries(topics)) {
  if (index[topic]?.checkedAt === checkedAt && !process.argv.includes('--force')) continue;
  try {
    const papers = await findCitationPapers(termGroups, { now, signal: AbortSignal.timeout(13_000) });
    if (!papers.length && index[topic]?.papers.length) continue;
    index[topic] = { checkedAt, papers };
    changed = true;
    console.log(`${topic}: ${papers.length} citation candidates`);
  } catch (error) {
    console.warn(`${topic}: ${error.message}. Kept the last verified snapshot.`);
  }
}
const ids = [...new Set(Object.values(index).flatMap(({ papers }) => papers.flatMap(({ authors }) =>
  authors.map(({ id }) => id).filter(Boolean))))];
const authors = Object.fromEntries(Object.entries(previous.authors ?? {}).filter(([id]) => ids.includes(id)));
const pending = ids.filter((id) => !authors[id] || authors[id].checkedAt <= authorCutoff);
for (let start = 0; start < pending.length && Date.now() - now < 105_000; start += 3) {
  const checked = await Promise.allSettled(pending.slice(start, start + 3).map(async (id) => {
    const works = await getRecentAuthorWorks(id);
    authors[id] = { checkedAt, works };
    changed = true;
  }));
  if (checked.every((result) => result.status === 'rejected' && result.reason.message.includes('429'))) break;
  if (start + 3 < pending.length) await new Promise((resolve) => setTimeout(resolve, 350));
}
if (changed) {
  console.log(`${Object.keys(authors).length} linked first-author publication lists`);
  await writeFile(temp, `${JSON.stringify({ topics: index, authors }, null, 2)}\n`);
  await rename(temp, output);
}
