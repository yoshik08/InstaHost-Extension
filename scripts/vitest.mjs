// Starts Vitest with every path spelled with an upper-case Windows drive
// letter. Git Bash and VS Code can report the working directory as
// "c:\InstaHost"; if any path Vitest receives uses that spelling while another
// uses "C:", Vite loads modules twice and every suite fails with "Vitest failed
// to find the runner". That covers the working directory, the Vitest CLI path
// (resolved from this script's own location) and npm's path variables.
// See TESTING.md.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const upperDrive = (path) => path.replace(/^[a-z]:/, (drive) => drive.toUpperCase());

const cwd = upperDrive(process.cwd());
const vitestDir = upperDrive(dirname(fileURLToPath(import.meta.resolve('vitest/package.json'))));
const env = { ...process.env };
for (const key of ['INIT_CWD', 'npm_package_json', 'npm_config_local_prefix', 'PWD']) {
  if (env[key]) env[key] = upperDrive(env[key]);
}
const result = spawnSync(process.execPath, [join(vitestDir, 'vitest.mjs'), ...process.argv.slice(2)], {
  cwd,
  env,
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
