// Starts Vitest from a working directory whose Windows drive letter is upper
// case. With "c:\InstaHost", Vite loads modules under two path spellings and
// every suite fails with "Vitest failed to find the runner". See TESTING.md.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cwd = process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase());
const vitestDir = dirname(fileURLToPath(import.meta.resolve('vitest/package.json')));
const result = spawnSync(process.execPath, [join(vitestDir, 'vitest.mjs'), ...process.argv.slice(2)], {
  cwd,
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
