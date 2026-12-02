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
  const reader = fileURLToPath(new URL('./update_reader.py', import.meta.url));
  const args = [reader, '--ci'];
  if (process.env.GITHUB_EVENT_NAME === 'workflow_dispatch') args.push('--force');
  try {
    const { stdout } = await promisify(execFile)('python3', args, { timeout: 150_000 });
    if (stdout.trim()) console.log(stdout.trim());
  } catch (error) {
    console.warn('Reading sources will be retried on the next scheduled run.', error.stderr || error.message);
  }
}
