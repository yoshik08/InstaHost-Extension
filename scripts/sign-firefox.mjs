// Submits the Firefox package to addons.mozilla.org (AMO) with web-ext sign.
//
// Usage (after `npm run package`):
//   set WEB_EXT_API_KEY and WEB_EXT_API_SECRET (AMO → Developer Hub → Manage API Keys), then
//   npm run sign:firefox                 listed: goes to review and onto the public AMO page
//   npm run sign:firefox -- --unlisted   unlisted: a signed .xpi only you can install
//
// AMO accepts each version number once across both channels, so an unlisted
// 0.1.0 means the public listing must start at 0.1.1.
// Listed uploads return once AMO accepts the upload (review takes days); the
// signed file is then downloaded from the Developer Hub.
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const unlisted = process.argv.includes('--unlisted');
const source = join(ROOT, '.output', 'firefox-mv3');
const sources = join(ROOT, '.output', `instahost-${version}-sources.zip`);

const missing = [];
if (!process.env.WEB_EXT_API_KEY) missing.push('WEB_EXT_API_KEY');
if (!process.env.WEB_EXT_API_SECRET) missing.push('WEB_EXT_API_SECRET');
if (missing.length) {
  console.error(`Set ${missing.join(' and ')} first (AMO → Developer Hub → Manage API Keys). They are read from the environment only and never written to disk.`);
  process.exit(1);
}
for (const path of [join(source, 'manifest.json'), sources]) {
  if (!existsSync(path)) {
    console.error(`Missing ${path}. Run \`npm run package\` first.`);
    process.exit(1);
  }
}
const manifest = JSON.parse(readFileSync(join(source, 'manifest.json'), 'utf8'));
if (manifest.version !== version) {
  console.error(`.output/firefox-mv3 is version ${manifest.version}, package.json is ${version}. Run \`npm run package\` again.`);
  process.exit(1);
}

const args = [
  'web-ext', 'sign',
  '--source-dir', source,
  '--artifacts-dir', join(ROOT, '.output', 'signed'),
  '--channel', unlisted ? 'unlisted' : 'listed',
  '--upload-source-code', sources,
  '--amo-metadata', join(ROOT, 'docs', 'store', 'amo-metadata.json'),
];
// Listed versions wait for a human review; don't block on it.
if (!unlisted) args.push('--approval-timeout', '0');

console.log(`Submitting InstaHost ${version} to AMO (${unlisted ? 'unlisted' : 'listed'})…`);
// Windows runs npx through the shell, which splits unquoted arguments at spaces (a checkout under
// "C:\Users\First Last\…"): quote each one there.
const windows = process.platform === 'win32';
const quoted = windows ? args.map((arg) => (/[\s"]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg)) : args;
const result = spawnSync('npx', quoted, { cwd: ROOT, stdio: 'inherit', shell: windows });
process.exit(result.status ?? 1);
