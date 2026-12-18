import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ignoredDirectories = new Set([
  '.git', '.workbuddy', '.playwright-mcp', '.agents', '.idea', '.vscode',
  'node_modules', 'artifacts', 'release', 'dist', 'dist-ssr', 'dist-electron',
  'dist-mobile', 'out', 'coverage', 'logs',
]);
const failures = [];
let checkedLinks = 0;

function markdownFiles(directory) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!ignoredDirectories.has(entry.name)) files.push(...markdownFiles(path.join(directory, entry.name)));
      continue;
    }
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      files.push(path.join(directory, entry.name));
    }
  }
  return files;
}

function withoutCodeFences(text) {
  let fence = null;
  return text.replace(/\r\n/g, '\n').split('\n').map((line) => {
    const match = line.match(/^\s{0,3}(```|~~~)/);
    if (match) {
      fence = fence === match[1] ? null : (fence ?? match[1]);
      return '';
    }
    return fence ? '' : line;
  }).join('\n');
}

function normalizeTarget(rawTarget) {
  let target = rawTarget.trim();
  if (target.startsWith('<')) {
    target = target.slice(1).split('>')[0];
  } else {
    target = target.split(/\s+/)[0];
  }
  target = target.replace(/\\([ _()#])/g, '$1');
  if (!target || target.startsWith('#') || target.startsWith('/') || target.startsWith('//')) return null;
  if (/^[A-Za-z][A-Za-z\d+.-]*:/.test(target)) return null;
  const filePart = target.split('#')[0].split('?')[0];
  if (!filePart) return null;
  try {
    return decodeURIComponent(filePart);
  } catch {
    return filePart;
  }
}

function inspect(filePath) {
  const original = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  const text = withoutCodeFences(original);
  const targets = new Set();
  const patterns = [
    /(?<!\\)\[[^\]\n]*\]\(([^)\n]+)\)/g,
    /^\s{0,3}\[[^\]]+\]:\s*(\S+)(?:\s|$)/gm,
    /\b(?:href|src|srcset)="([^"]+)"/g,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const target = normalizeTarget(match[1]);
      if (!target) continue;
      const key = `${match.index}:${target}`;
      if (targets.has(key)) continue;
      targets.add(key);
      checkedLinks += 1;
      const resolved = path.resolve(path.dirname(filePath), target);
      if (fs.existsSync(resolved)) continue;
      const relativeFile = path.relative(root, filePath).replace(/\\/g, '/');
      const line = text.slice(0, match.index).split('\n').length;
      failures.push(`${relativeFile}:${line} → ${target}`);
    }
  }
}

const files = markdownFiles(root).sort();
for (const file of files) inspect(file);

if (failures.length > 0) {
  console.error(`markdown links: FAIL（${failures.length} 条死链）`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`markdown links: PASS（${files.length} 份 Markdown / ${checkedLinks} 条相对链接 / 0 死链）`);
