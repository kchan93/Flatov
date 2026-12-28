import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPTS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SIM_ROOT = path.resolve(SCRIPTS_DIR, '..');
const DEFAULT_TESTS_DIR = path.join(SIM_ROOT, 'tests');
const LOADER_URL = pathToFileURL(path.join(SCRIPTS_DIR, 'node-ts-loader.mjs')).href;

function collectTestFiles(dir) {
  if (!fs.existsSync(dir)) {
    return [];
  }
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTestFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.test.ts')) {
      files.push(full);
    }
  }
  return files.sort();
}

function resolveCliFiles(args) {
  return args.map((arg) => {
    const fromCwd = path.resolve(process.cwd(), arg);
    if (fs.existsSync(fromCwd)) {
      return fromCwd;
    }
    const fromSim = path.resolve(SIM_ROOT, arg);
    if (fs.existsSync(fromSim)) {
      return fromSim;
    }
    return fromCwd;
  });
}

const cliArgs = process.argv.slice(2);
const testFiles = cliArgs.length > 0 ? resolveCliFiles(cliArgs) : collectTestFiles(DEFAULT_TESTS_DIR);

if (testFiles.length === 0) {
  console.error('No .test.ts files found to execute.');
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  ['--experimental-strip-types', '--import', LOADER_URL, '--test', ...testFiles],
  { stdio: 'inherit' }
);

if (result.error) {
  console.error(result.error);
  process.exit(1);
}
process.exit(result.status ?? 1);
