import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IGNORE_DIRS = new Set(['node_modules', '.git', '.playwright-cli', 'dist']);

const errors = [];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const files = walk(ROOT);

// 1. Check JavaScript / ESM syntax
for (const file of files) {
  if (!/\.(js|mjs)$/.test(file)) continue;
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    errors.push(`JS syntax error in ${path.relative(ROOT, file)}: ${err.stderr?.toString() || err.message}`);
  }
}

// 2. Check JSON & Web Manifest files
for (const file of files) {
  if (!/\.(json|webmanifest)$/.test(file)) continue;
  try {
    JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    errors.push(`Invalid JSON in ${path.relative(ROOT, file)}: ${err.message}`);
  }
}

// 3. Check CSS brace balance
for (const file of files) {
  if (!file.endsWith('.css')) continue;
  const text = fs
    .readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '');
  let depth = 0;
  for (const ch of text) {
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    if (depth < 0) break;
  }
  if (depth !== 0) {
    errors.push(`Unbalanced CSS braces in ${path.relative(ROOT, file)} (depth=${depth})`);
  }
}

// 4. Verify local script/stylesheet references in HTML files
for (const file of files) {
  if (!file.endsWith('.html')) continue;
  const html = fs.readFileSync(file, 'utf8');
  const hasBaseRoot = /<base\s+href=["']\/["']/i.test(html);
  const refs = [...html.matchAll(/<(?:script[^>]+src|link[^>]+href)=["']([^"']+)["']/gi)].map(m => m[1]);
  for (const ref of refs) {
    if (/^(?:https?:|data:|#|mailto:|javascript:)/i.test(ref)) continue;
    const clean = ref.split(/[?#]/)[0];
    if (!clean) continue;
    const resolved =
      clean.startsWith('/') || hasBaseRoot
        ? path.resolve(ROOT, clean.replace(/^\/+/, ''))
        : path.resolve(path.dirname(file), clean);
    if (!fs.existsSync(resolved)) {
      errors.push(`Missing asset referenced in ${path.relative(ROOT, file)}: ${ref}`);
    }
  }
}

if (errors.length) {
  console.error('Verification failed:\n' + errors.map(e => ' - ' + e).join('\n'));
  process.exit(1);
}

console.log(`Verification passed: checked ${files.length} project files with 0 errors.`);
