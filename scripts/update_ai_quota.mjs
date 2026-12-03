import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { refreshQuota, seedQuota } from '../site/public/live/quota-sources.mjs';

const output = fileURLToPath(new URL('../data/ai-quota.json', import.meta.url));
const previous = await readFile(output, 'utf8').then(JSON.parse).catch((error) => {
  if (error.code !== 'ENOENT') throw error;
  return { codex: [], claude: [] };
});
const quota = Object.fromEntries(await Promise.all(['codex', 'claude'].map(async (provider) => {
  const cached = previous[provider].length ? previous[provider] : await seedQuota(provider);
  const records = await refreshQuota(provider, cached);
  console.log(`${provider}: ${records.length} verified items`);
  return [provider, records];
})));
if (!quota.codex.length && !quota.claude.length) throw new Error('No verified quota notices');
await writeFile(`${output}.tmp`, `${JSON.stringify(quota, null, 2)}\n`);
await rename(`${output}.tmp`, output);

if (process.env.GITHUB_ACTIONS === 'true') {
  const run = promisify(execFile);
  const force = process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' ? ['--force'] : [];
  const tasks = [
    { script: './update_reader.py', options: ['--ci'], label: 'Reading sources' },
    { script: './update_models.py', options: [], label: 'Free model directory', snapshots: ['data/models.json'] },
    { script: './update_ai_briefing.py', options: [], label: 'AI briefing sources', snapshots: ['data/ai-briefing.json'] },
    { script: './update_paper_index.mjs', options: [], label: 'Paper citation index', command: process.execPath, snapshots: ['data/reader-paper-index.json'] },
    { script: './update_overseas_briefs.py', options: [], label: 'Reading summaries', snapshots: ['data/reader-overseas-briefs.json', 'data/reader-technical-briefs.json', 'data/reader-paper-abstracts.json'] },
  ];
  const results = await Promise.allSettled(tasks.map(({ script, options, command = 'python3' }) => (
    run(command, [fileURLToPath(new URL(script, import.meta.url)), ...options,
      ...(script === './update_overseas_briefs.py' ? [] : force)], { timeout: 150_000 })
  )));
  const snapshots = [];
  for (const [index, result] of results.entries()) {
    const { label, snapshots: outputs = [] } = tasks[index];
    if (result.status === 'fulfilled') {
      if (result.value.stdout.trim()) console.log(result.value.stdout.trim());
      snapshots.push(...outputs);
    } else {
      console.warn(`${label} will be retried on the next scheduled run.`, result.reason.stderr || result.reason.message);
    }
  }
  if (snapshots.length) await run('git', ['add', '--', ...snapshots]);
}
