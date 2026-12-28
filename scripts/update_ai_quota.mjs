import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { refreshQuota, seedQuota, quotaProviders } from '../site/src/live/quota-sources.mjs';
import { refreshOffers } from './claude-promotions.mjs';

const output = fileURLToPath(new URL('../data/ai-quota.json', import.meta.url));
const previous = await readFile(output, 'utf8').then(JSON.parse).catch((error) => {
  if (error.code !== 'ENOENT') throw error;
  return {};
});
const quota = Object.fromEntries(await Promise.all(quotaProviders.map(async (provider) => {
  const cached = previous[provider]?.length ? previous[provider] : await seedQuota(provider);
  const posts = await refreshQuota(provider, cached);
  const records = provider === 'claude' ? await refreshOffers(posts) : posts;
  console.log(`${provider}: ${records.length} verified items`);
  return [provider, records];
})));
if (!quotaProviders.some((provider) => quota[provider].length)) throw new Error('No verified quota notices');
await writeFile(`${output}.tmp`, `${JSON.stringify(quota, null, 2)}\n`);
await rename(`${output}.tmp`, output);

if (process.env.GITHUB_ACTIONS === 'true' && !process.argv.includes('--quota-only')) {
  const run = promisify(execFile);
  const force = process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' ? ['--force'] : [];
  const tasks = [
    { script: './update_library.py', label: 'Public bookshelf', snapshot: 'data/library.json' },
    { script: './update_academic_events.py', label: 'Academic events', snapshot: 'data/academic-events.json' },
    { script: './update_models.py', label: 'Free model directory', snapshot: 'data/models.json' },
    { script: './update_ai_briefing.py', label: 'AI briefing sources', snapshot: 'data/ai-briefing.json' },
  ];
  const results = await Promise.allSettled(tasks.map(({ script }) =>
    run('python3', [fileURLToPath(new URL(script, import.meta.url)), ...force], { timeout: 150_000 })));
  const snapshots = [];
  for (const [index, result] of results.entries()) {
    const { label, snapshot } = tasks[index];
    if (result.status === 'fulfilled') {
      if (result.value.stdout.trim()) console.log(result.value.stdout.trim());
      snapshots.push(snapshot);
    } else {
      console.warn(`${label} will be retried on the next scheduled run.`, result.reason.stderr || result.reason.message);
    }
  }
  if (snapshots.length) await run('git', ['add', '--', ...snapshots]);
}
