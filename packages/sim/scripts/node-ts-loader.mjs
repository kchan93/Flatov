import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPTS_DIR = path.dirname(fileURLToPath(import.meta.url));
const VITEST_SHIM_URL = pathToFileURL(path.join(SCRIPTS_DIR, 'vitest-shim.mjs')).href;
const SIM_ENTRY_URL = pathToFileURL(path.resolve(SCRIPTS_DIR, '../src/index.ts')).href;

const CANDIDATE_SUFFIXES = ['.ts', '.tsx', '/index.ts', '/index.tsx', '.mjs', '.js'];

function hasKnownExtension(specifier) {
  return /\.(ts|tsx|mts|cts|js|mjs|cjs|json)$/.test(specifier);
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'vitest') {
      return { url: VITEST_SHIM_URL, shortCircuit: true };
    }
    if (specifier === '@flatov/sim') {
      return { url: SIM_ENTRY_URL, shortCircuit: true };
    }
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !hasKnownExtension(specifier) &&
      context.parentURL?.startsWith('file:')
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const cleanSpec = specifier.replace(/\/+$/, '');
      for (const suffix of CANDIDATE_SUFFIXES) {
        const candidatePath = path.resolve(parentDir, cleanSpec + suffix);
        if (fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()) {
          return { url: pathToFileURL(candidatePath).href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});
