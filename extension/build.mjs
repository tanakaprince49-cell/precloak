/**
 * Extension build: bundles the content script, service worker, and both UI
 * pages, copies static assets, verifies that every file the manifest references
 * actually exists, and produces a store-ready zip.
 *
 *   node extension/build.mjs
 */

import * as esbuild from 'esbuild';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const extDir = path.join(root, 'extension');
const outDir = path.join(root, 'dist', 'extension');
const distDir = path.join(root, 'dist');

const manifest = JSON.parse(await fs.readFile(path.join(extDir, 'manifest.json'), 'utf8'));
const version = manifest.version;

await fs.rm(outDir, { recursive: true, force: true });
await fs.mkdir(outDir, { recursive: true });

const common = {
  bundle: true,
  target: ['chrome114'],
  logLevel: 'info',
  legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"' },
};

// Content scripts cannot be ES modules in MV3, so they ship as an IIFE.
await esbuild.build({
  ...common,
  entryPoints: { content: path.join(extDir, 'src', 'content.ts') },
  format: 'iife',
  outdir: outDir,
});

// Service worker and pages are ES modules.
await esbuild.build({
  ...common,
  entryPoints: {
    background: path.join(extDir, 'src', 'background.ts'),
    popup: path.join(extDir, 'src', 'popup.ts'),
    options: path.join(extDir, 'src', 'options.ts'),
  },
  format: 'esm',
  outdir: outDir,
});

const staticFiles = [
  ['src/popup.html', 'popup.html'],
  ['src/options.html', 'options.html'],
  ['src/popup.css', 'popup.css'],
  ['src/options.css', 'options.css'],
  ['src/content.css', 'content.css'],
  ['src/ui/theme.css', 'theme.css'],
];

for (const [from, to] of staticFiles) {
  await fs.copyFile(path.join(extDir, from), path.join(outDir, to));
}

await fs.cp(path.join(extDir, 'icons'), path.join(outDir, 'icons'), { recursive: true });
await fs.copyFile(path.join(extDir, 'manifest.json'), path.join(outDir, 'manifest.json'));

// Fail the build rather than shipping a manifest that points at missing files.
const referenced = new Set([
  manifest.background.service_worker,
  manifest.action.default_popup,
  path.basename(manifest.options_page),
  ...(manifest.content_scripts?.[0]?.js ?? []),
  ...(manifest.content_scripts?.[0]?.css ?? []),
  ...Object.values(manifest.icons ?? {}).map((icon) => icon.replace(/^icons\//, 'icons/')),
]);
const missing = [];
for (const file of referenced) {
  if (!file) continue;
  try {
    await fs.access(path.join(outDir, file));
  } catch {
    missing.push(file);
  }
}
if (missing.length > 0) {
  throw new Error(`Manifest references missing files: ${missing.join(', ')}`);
}

const zipPath = path.join(distDir, `precloak-extension-${version}.zip`);
try {
  await fs.rm(zipPath, { force: true });
  execFileSync('zip', ['-r', '-X', '-q', zipPath, '.', '-x', '*.map', '-x', '.DS_Store'], { cwd: outDir });
  const stat = await fs.stat(zipPath);
  console.log(`\n✓ extension built → ${path.relative(root, outDir)}`);
  console.log(`✓ store zip       → ${path.relative(root, zipPath)} (${(stat.size / 1024).toFixed(1)} KB)`);
} catch (error) {
  console.log(`\n✓ extension built → ${path.relative(root, outDir)}`);
  console.log(`! zip step skipped (${error instanceof Error ? error.message : 'zip unavailable'})`);
}
