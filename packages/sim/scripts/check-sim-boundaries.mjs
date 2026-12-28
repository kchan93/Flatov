import fs from 'node:fs';
import module from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPTS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SIM_SRC_DIR = path.resolve(SCRIPTS_DIR, '../src');

const FORBIDDEN_IDENTIFIERS = [
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'requestAnimationFrame',
  'HTMLElement',
  'HTMLCanvasElement',
  'CanvasRenderingContext2D',
  'WebGLRenderingContext',
  'process',
  'Buffer',
  'React',
  'PIXI',
];

const FORBIDDEN_SPECIFIER_RE = /^(?:node:|react(?:\/|$|-)|pixi\.js(?:\/|$)|@flatov\/web(?:\/|$))/i;

function collectTsFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      files.push(full);
    }
  }
  return files.sort();
}

/**
 * Splits source into code tokens outside comments/strings and string literals with line numbers.
 */
function scanSource(source) {
  const codeSegments = [];
  const strings = [];
  let line = 1;
  let i = 0;

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === '\n') {
      line++;
      codeSegments.push({ text: '\n', line });
      i++;
      continue;
    }

    // Line comment
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') {
        i++;
      }
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') {
          line++;
        }
        i++;
      }
      i += 2;
      continue;
    }

    // String literals (single or double quotes)
    if (ch === "'" || ch === '"') {
      const quote = ch;
      const startLine = line;
      let literal = '';
      i++;
      while (i < source.length && source[i] !== quote) {
        if (source[i] === '\\' && i + 1 < source.length) {
          literal += source[i] + source[i + 1];
          if (source[i + 1] === '\n') {
            line++;
          }
          i += 2;
          continue;
        }
        if (source[i] === '\n') {
          line++;
        }
        literal += source[i];
        i++;
      }
      i++;
      strings.push({ value: literal, line: startLine });
      codeSegments.push({ text: '""', line: startLine });
      continue;
    }

    // Template literal content (skip static parts, preserve line numbers)
    if (ch === '`') {
      const startLine = line;
      i++;
      while (i < source.length && source[i] !== '`') {
        if (source[i] === '\\' && i + 1 < source.length) {
          if (source[i + 1] === '\n') {
            line++;
          }
          i += 2;
          continue;
        }
        if (source[i] === '\n') {
          line++;
        }
        i++;
      }
      i++;
      codeSegments.push({ text: '``', line: startLine });
      continue;
    }

    const start = i;
    const startLine = line;
    while (
      i < source.length &&
      source[i] !== '\n' &&
      source[i] !== "'" &&
      source[i] !== '"' &&
      source[i] !== '`' &&
      !(source[i] === '/' && (source[i + 1] === '/' || source[i + 1] === '*'))
    ) {
      i++;
    }
    codeSegments.push({ text: source.slice(start, i), line: startLine });
  }

  return { code: codeSegments.map((s) => s.text).join(''), strings };
}

function findLineViolations(filePath, source) {
  const issues = [];
  const { code } = scanSource(source);
  const codeLines = code.split('\n');

  for (let idx = 0; idx < codeLines.length; idx++) {
    const lineNo = idx + 1;
    const lineText = codeLines[idx] ?? '';

    for (const forbidden of ['Math.random', 'Date.now', 'performance.now']) {
      if (lineText.includes(forbidden)) {
        issues.push(`${filePath}:${lineNo}: forbidden nondeterministic call \`${forbidden}\``);
      }
    }

    for (const ident of FORBIDDEN_IDENTIFIERS) {
      const re = new RegExp(`(?<!\\.)\\b${ident}\\b`);
      if (re.test(lineText)) {
        issues.push(`${filePath}:${lineNo}: forbidden DOM/Node/UI identifier \`${ident}\``);
      }
    }

    if (/\bglobalThis\.(window|document|navigator|localStorage|sessionStorage)\b/.test(lineText)) {
      issues.push(`${filePath}:${lineNo}: forbidden globalThis DOM access`);
    }
  }

  // Check import / export / require module specifiers directly in comment-stripped source.
  const specRe = /\b(?:from|import|require)\s*(?:\(\s*)?['"]([^'"]+)['"]/g;
  const originalLines = source.split('\n');
  for (let idx = 0; idx < originalLines.length; idx++) {
    const raw = originalLines[idx] ?? '';
    const trimmed = raw.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) {
      continue;
    }
    let match;
    while ((match = specRe.exec(raw)) !== null) {
      const specifier = match[1] ?? '';
      if (FORBIDDEN_SPECIFIER_RE.test(specifier)) {
        issues.push(`${filePath}:${idx + 1}: forbidden external import \`${specifier}\``);
      }
    }
  }

  return issues;
}

const files = collectTsFiles(SIM_SRC_DIR);
const allIssues = [];

for (const file of files) {
  const rel = path.relative(path.resolve(SIM_SRC_DIR, '..'), file);
  const source = fs.readFileSync(file, 'utf8');

  allIssues.push(...findLineViolations(rel, source));

  try {
    module.stripTypeScriptTypes(source, { mode: 'strip' });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    allIssues.push(`${rel}: stripTypeScriptTypes failed: ${msg}`);
  }
}

if (allIssues.length > 0) {
  console.error('Sim boundary check FAILED:');
  for (const issue of allIssues) {
    console.error(`  - ${issue}`);
  }
  process.exit(1);
}

console.log(`Sim boundary check PASSED (${files.length} files clean; strip-types verified).`);
