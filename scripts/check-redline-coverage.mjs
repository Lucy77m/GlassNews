import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baselineArg = process.argv.find((arg) => arg.startsWith('--baseline='));
const baseline = baselineArg?.slice('--baseline='.length) ?? '51229c8';
const failures = [];

function readText(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n');
}

function readBaselineAgents() {
  try {
    return execFileSync('git', ['-C', root, 'show', `${baseline}:AGENTS.md`], {
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
    }).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  } catch (error) {
    throw new Error(`无法读取迁移基线 ${baseline}:AGENTS.md：${error.message}`);
  }
}

function sourceEntries(text) {
  const lines = text.split('\n');
  const entries = [];
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index];
    const match = raw.match(/^(?:1[1-9]|20)\. \*\*(?:Stage )?R(1[4-9]|2[0-3])(?:\s|红线|范围)/);
    const isBullet = /^    - \*\*/.test(raw);
    if (!match && !isBullet) continue;
    if (!match && entries.length === 0) continue;
    entries.push({
      stage: match ? `R${match[1]}` : entries.at(-1).stage,
      raw,
      line: index + 1,
    });
  }
  return entries;
}

function splitSentences(text) {
  const sentences = [];
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== '。') continue;
    sentences.push(text.slice(start, index + 1));
    start = index + 1;
  }
  if (start < text.length) sentences.push(text.slice(start));
  return sentences.filter(Boolean);
}

function expectedCoverage(entries) {
  const lineCounters = new Map();
  const rows = [];
  for (const entry of entries) {
    const lineNumber = (lineCounters.get(entry.stage) ?? 0) + 1;
    lineCounters.set(entry.stage, lineNumber);
    const anchor = `${entry.stage.toLowerCase()}-${String(lineNumber).padStart(2, '0')}`;
    const sentences = splitSentences(entry.raw.trim());
    sentences.forEach((sentence, sentenceIndex) => {
      rows.push({
        id: `${entry.stage}-${String(lineNumber).padStart(2, '0')}.${String(sentenceIndex + 1).padStart(2, '0')}`,
        source: `AGENTS.md:${entry.line}`,
        sentence,
        target: `${entry.stage.toLowerCase()}.md#${anchor}`,
        anchor,
      });
    });
  }
  return rows;
}

function splitTableRow(line) {
  const cells = [];
  let current = '';
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '|' && line[index - 1] !== '\\') {
      cells.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  if (cells[0] === '') cells.shift();
  if (cells.at(-1) === '') cells.pop();
  return cells;
}

function readCoverage() {
  const rows = [];
  for (const line of readText('docs/redlines/COVERAGE.md').split('\n')) {
    if (!/^\| R(?:1[4-9]|2[0-3])-/.test(line)) continue;
    const cells = splitTableRow(line);
    if (cells.length !== 4) {
      failures.push(`COVERAGE.md 行列数无效：${line.slice(0, 100)}`);
      continue;
    }
    const target = cells[3].match(/\]\(([^)]+)\)/)?.[1];
    rows.push({
      id: cells[0],
      source: cells[1],
      sentence: cells[2].replace(/\\\|/g, '|').replace(/\\\[/g, '['),
      target,
    });
  }
  return rows;
}

function compareCoverage(expected, actual) {
  if (expected.length !== actual.length) {
    failures.push(`覆盖句数不一致：基线 ${expected.length}，COVERAGE.md ${actual.length}`);
  }
  const actualById = new Map(actual.map((row) => [row.id, row]));
  for (const expectedRow of expected) {
    const actualRow = actualById.get(expectedRow.id);
    if (!actualRow) {
      failures.push(`COVERAGE.md 缺少 ${expectedRow.id}`);
      continue;
    }
    for (const key of ['source', 'sentence', 'target']) {
      if (actualRow[key] !== expectedRow[key]) {
        failures.push(`${expectedRow.id} 的 ${key} 不一致`);
      }
    }
  }
  for (const row of actual) {
    if (!expected.some((candidate) => candidate.id === row.id)) {
      failures.push(`COVERAGE.md 含多余覆盖项 ${row.id}`);
    }
  }
}

const baselineEntries = sourceEntries(readBaselineAgents());
const expectedRows = expectedCoverage(baselineEntries);
const coverageRows = readCoverage();
compareCoverage(expectedRows, coverageRows);

const stages = [...new Set(baselineEntries.map((entry) => entry.stage))];
if (stages.length !== 10) failures.push(`基线阶段数应为 10，实际 ${stages.length}`);

for (const stage of stages) {
  const relativePath = `docs/redlines/${stage.toLowerCase()}.md`;
  if (!fs.existsSync(path.join(root, relativePath))) {
    failures.push(`缺少 ${relativePath}`);
    continue;
  }
  const text = readText(relativePath);
  const actualEntries = sourceEntries(text);
  const expectedEntries = baselineEntries.filter((entry) => entry.stage === stage);
  if (actualEntries.length !== expectedEntries.length) {
    failures.push(`${relativePath} 条目数 ${actualEntries.length}，应为 ${expectedEntries.length}`);
  }
  const length = Math.max(actualEntries.length, expectedEntries.length);
  for (let index = 0; index < length; index += 1) {
    if (actualEntries[index]?.raw !== expectedEntries[index]?.raw) {
      failures.push(`${relativePath} 第 ${index + 1} 个原始条目未逐字保留`);
    }
  }
  for (const row of expectedRows.filter((candidate) => candidate.id.startsWith(`${stage}-`))) {
    if (!text.includes(`<a id="${row.anchor}"></a>`)) {
      failures.push(`${relativePath} 缺少锚点 ${row.anchor}`);
    }
  }
}

const currentAgents = readText('AGENTS.md');
if (sourceEntries(currentAgents).length !== 0) {
  failures.push('AGENTS.md 仍含 R14–R23 原始详情，索引重组不完整');
}
if (!currentAgents.includes('](docs/redlines/COVERAGE.md)')) {
  failures.push('AGENTS.md 缺少 COVERAGE.md 链接');
}
for (const stage of stages) {
  const link = `](docs/redlines/${stage.toLowerCase()}.md)`;
  if (!currentAgents.includes(link)) failures.push(`AGENTS.md 红线索引缺少 ${stage} 详情链接`);
}

if (failures.length > 0) {
  console.error(`redline coverage: FAIL (${failures.length} 项)`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`redline coverage: PASS（${stages.length} 阶段 / ${baselineEntries.length} 原始条目 / ${expectedRows.length} 句；基线 ${baseline}）`);
