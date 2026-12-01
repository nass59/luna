// ADR 0001's rules as a test, so CI enforces them instead of memory.
// Cycles are caught by lint (import/no-cycle). The import direction can't be: oxlint
// 1.93 ignores no-restricted-imports options inside `overrides`, the only way to
// scope the rule to a folder. ponytail: move these checks back to lint once it does.
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';

const SRC = import.meta.dirname;

// Every .ts/.tsx file under src/<dir>, as paths relative to src. [] if the folder
// doesn't exist yet (components/ is created with its first component).
function filesIn(dir: string) {
  try {
    return readdirSync(join(SRC, dir), { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => join(dir, f));
  } catch {
    return [];
  }
}

// The module specifiers a file imports: `from '...'`, `import '...'`, `import('...')`.
function importsOf(file: string) {
  const code = readFileSync(join(SRC, file), 'utf8');

  return [...code.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
}

// "file -> specifier" for each import starting with one of the forbidden prefixes.
// Returned as strings so a failure prints exactly which line of the rule broke.
const violations = (files: string[], forbidden: string[]) =>
  files.flatMap((file) =>
    importsOf(file)
      .filter((spec) => forbidden.some((prefix) => spec?.startsWith(prefix)))
      .map((spec) => `${file} -> ${spec}`),
  );

describe('architecture (ADR 0001)', () => {
  it('modules never import routes', () => {
    expect(violations(filesIn('modules'), ['@/app/'])).toEqual([]);
  });

  it('shared components import neither routes nor modules', () => {
    expect(violations(filesIn('components'), ['@/app/', '@/modules/'])).toEqual([]);
  });

  it('has no barrel files', () => {
    const barrels = [...filesIn('modules'), ...filesIn('components')].filter((f) =>
      /^index\.tsx?$/.test(basename(f)),
    );

    expect(barrels).toEqual([]);
  });
});
