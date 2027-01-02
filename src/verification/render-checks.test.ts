import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import {
  dirname,
  join
} from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it
} from 'vitest';

import type { RenderViolation } from './render-checks.ts';

import {
  ANSWER_SPACE_DIMENSION_SIZES,
  answersFromValueIndices,
  describeCase,
  makeAnswers
} from '../answers/answer-space.ts';
import { buildCoveringArray } from './covering-array.ts';
import {
  checkRenderedProject,
  renderAndCheck
} from './render-checks.ts';

describe('checkRenderedProject', () => {
  let targetDirectory: string;

  beforeEach(() => {
    targetDirectory = mkdtempSync(join(tmpdir(), 'cop-render-check-'));
  });

  afterEach(() => {
    rmSync(targetDirectory, { force: true, recursive: true });
  });

  function put(relativePath: string, content: string): void {
    const full = join(targetDirectory, relativePath);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }

  function kindsFor(relativePath: string): string[] {
    return checkRenderedProject(targetDirectory, makeAnswers())
      .filter((violation) => violation.subject === relativePath)
      .map((violation) => violation.kind);
  }

  function detailFor(relativePath: string): string {
    return checkRenderedProject(targetDirectory, makeAnswers()).find((violation: RenderViolation) => violation.subject === relativePath)?.detail ?? '';
  }

  describe('.env.example', () => {
    const OBSIDIAN_CONFIG_FOLDER_LINES = '# The vault folder. Optional.\n# OBSIDIAN_CONFIG_FOLDER=path/to/vault/.obsidian\n';

    function detailsFor(preset: string): string[] {
      return checkRenderedProject(targetDirectory, makeAnswers({ preset }))
        .filter((violation) => violation.kind === 'env-example')
        .map((violation) => violation.detail);
    }

    it('fails a project without one', () => {
      expect(detailsFor('standalone')).toEqual([expect.stringContaining('Not emitted')]);
    });

    it('passes one that names every key under a comment, and skips what the scripts set themselves', () => {
      put('.gitignore', '.env\n');
      put('.env.example', OBSIDIAN_CONFIG_FOLDER_LINES);
      put('scripts/build.ts', 'const folder = process.env[\'OBSIDIAN_CONFIG_FOLDER\'];\nconst dist = process.env[\'DIST_FOLDER\'];\n');
      expect(detailsFor('standalone')).toEqual([]);
    });

    it('fails a key a script reads, in either form, that it does not name', () => {
      put('.gitignore', '.env\n');
      put('.env.example', OBSIDIAN_CONFIG_FOLDER_LINES);
      put('scripts/build.ts', 'const first = process.env[\'FIRST_KEY\'];\nconst second = process.env.SECOND_KEY;\n');
      expect(detailsFor('standalone')).toEqual([expect.stringContaining('FIRST_KEY'), expect.stringContaining('SECOND_KEY')]);
    });

    it('fails the keys the toolkits read when it does not name them', () => {
      put('.gitignore', '.env\n');
      put('.env.example', '');
      put('scripts/nano-staged-config.ts', 'export const config = getNanoStagedConfig();\n');
      expect(detailsFor('all-in-one')).toEqual([expect.stringContaining('OBSIDIAN_CONFIG_FOLDER'), expect.stringContaining('NANO_STAGED')]);
    });

    it('fails a key that is set, or that has no comment of its own', () => {
      put('.gitignore', '.env\n');
      put('.env.example', `${OBSIDIAN_CONFIG_FOLDER_LINES}# NANO_STAGED=0\n\n# Set.\nREAL_VALUE=1\n`);
      expect(detailsFor('standalone')).toEqual([expect.stringContaining('NANO_STAGED has no comment'), expect.stringContaining('Sets REAL_VALUE')]);
    });

    it('fails a .gitignore that lets .env in, or keeps the example out', () => {
      put('.env.example', OBSIDIAN_CONFIG_FOLDER_LINES);
      expect(detailsFor('standalone')).toEqual([expect.stringContaining('does not cover')]);
      put('.gitignore', '.env*\n');
      expect(detailsFor('standalone')).toEqual([expect.stringContaining('no clone has it')]);
    });
  });

  // The assertion the whole tier exists for: an unresolved partial renders as `''` rather than failing,
  // And an empty `.ts` compiles, an empty config reads as "no configuration", and every existence check
  // On it passes.
  it('flags an emitted file that is empty', () => {
    put('src/plugin.ts', '');
    expect(kindsFor('src/plugin.ts')).toContain('empty-file');
  });

  it('flags a file that is only whitespace', () => {
    put('src/plugin.ts', '\n\n   \n');
    expect(kindsFor('src/plugin.ts')).toContain('empty-file');
  });

  it('accepts a .gitkeep, which exists to be empty', () => {
    put('src/wasm/.gitkeep', '');
    expect(kindsFor('src/wasm/.gitkeep')).toEqual([]);
  });

  it('flags an unrendered EJS tag', () => {
    put('README.md', '# <%= pluginName %>\n');
    expect(kindsFor('README.md')).toContain('unrendered-ejs');
  });

  it('flags an object interpolated where a value was meant', () => {
    put('README.md', '# [object Object]\n');
    expect(kindsFor('README.md')).toContain('placeholder-leaked');
  });

  it('flags JSON that does not parse', () => {
    put('manifest.json', '{ "id": "x",, }');
    expect(kindsFor('manifest.json')).toContain('invalid-json');
  });

  it('accepts JSON that parses', () => {
    put('manifest.json', '{ "id": "x" }');
    expect(kindsFor('manifest.json')).toEqual([]);
  });

  // The shape that shipped: two frameworks' `compiler-options` partials each writing `"jsx"`. Valid
  // JSON, `JSON.parse` keeps the last one without a word, and the project does not compile.
  it('flags a JSON key set twice in the same object', () => {
    put('tsconfig.json', '{ "compilerOptions": { "jsx": "preserve", "jsxImportSource": "solid-js", "jsx": "react-jsx" } }');
    expect(kindsFor('tsconfig.json')).toContain('duplicate-json-key');
    expect(detailFor('tsconfig.json')).toContain('"jsx"');
  });

  it('accepts the same key in two different objects', () => {
    put('tsconfig.json', '{ "compilerOptions": { "jsx": "react-jsx" }, "ts-node": { "jsx": "react-jsx" } }');
    expect(kindsFor('tsconfig.json')).toEqual([]);
  });

  // Workflow steps are concatenated from partials, so a partial indented one level off produces YAML
  // That is still text but no longer the document anyone intended.
  it('flags YAML that does not parse', () => {
    put('.github/workflows/ci.yml', 'on:\n  push:\n   branches: [main]\n  bad\n    worse: 1\n');
    expect(kindsFor('.github/workflows/ci.yml')).toContain('invalid-yaml');
  });

  it('accepts YAML that parses', () => {
    put('.github/workflows/ci.yml', 'on:\n  push:\n    branches: [main]\n');
    expect(kindsFor('.github/workflows/ci.yml')).toEqual([]);
  });

  // Obsidian's parser runs with `breaks: true`, so a wrapped paragraph renders as flowing prose on
  // GitHub and as ragged line breaks in the community-plugin page and inside the demo vault. Nothing
  // Else in a generated project catches it: MD013 is off, dprint excludes markdown, and the demo-vault
  // Coverage suite checks the H1, the link style and reachability rather than the prose form.
  it('flags a hard-wrapped paragraph', () => {
    put('README.md', '# Plugin\n\nThe documentation is a demo vault. Every feature has a note that explains what it does\nand why you would want it.\n');
    expect(kindsFor('README.md')).toContain('hard-wrapped-markdown');
  });

  it('flags a hard-wrapped list item', () => {
    put('README.md', '# Plugin\n\n- `textSetting`\n  - free text, shown in the settings tab. The scaffolded sample setting; nothing\n    reads it yet.\n');
    expect(kindsFor('README.md')).toContain('hard-wrapped-markdown');
  });

  // The two shapes a naive check breaks on: each item and each quoted line already IS one source line,
  // Which is exactly what the rule asks for.
  it('accepts consecutive list items and consecutive blockquote lines', () => {
    put('README.md', '# Plugin\n\n1. Running the command.\n2. Downloading the zip.\n3. Browsing the source.\n\n- one\n- two\n\n> first\n> second\n');
    expect(kindsFor('README.md')).toEqual([]);
  });

  // This is the defect a careless unwrapping sweep introduces: the `---` frontmatter inside a
  // `codescript-toolkit-button` block is fenced content, not two thematic breaks around a wrapped paragraph.
  it('accepts a fenced codescript-toolkit-button block, frontmatter and all', () => {
    put('demo-vault/00 Start.md', '# Start here\n\nOne line.\n\n```codescript-toolkit-button\n---\ncaption: Run the Sample command\n---\nrequire(\'/demoSetup.ts\').runSampleCommand(app);\n```\n\nAnother line.\n');
    expect(kindsFor('demo-vault/00 Start.md')).toEqual([]);
  });

  it('accepts a table, which keeps its own line structure', () => {
    put('README.md', '# Plugin\n\n| Note | What it covers |\n| --- | --- |\n| 01 | The commands. |\n');
    expect(kindsFor('README.md')).toEqual([]);
  });

  it('flags a relative link to a file the project does not contain', () => {
    put('README.md', '# Plugin\n\nSee [the guide](docs/guide.md).\n');
    expect(kindsFor('README.md')).toContain('dangling-relative-link');
  });

  // The shape that shipped: the generator emitted the demo vault's scratch note and its `.gitignore` ignored it,
  // So the render had the file and a fresh clone did not, and markdownlint's relative-links rule failed CI.
  it('flags a relative link to an emitted file that .gitignore keeps out of the repository', () => {
    put('demo-vault/.gitignore', '.obsidian/plugins/*\nMaterials/01 Sample commands/Scratch note.md\n');
    put('demo-vault/Materials/01 Sample commands/Scratch note.md', '# Scratch note\n');
    put('demo-vault/01 Sample commands.md', '# Sample commands\n\nOpens [Scratch note](<./Materials/01 Sample commands/Scratch note.md>) first.\n');
    expect(kindsFor('demo-vault/01 Sample commands.md')).toContain('dangling-relative-link');
  });

  it('accepts a link to a path a nested .gitignore re-includes', () => {
    put('.gitignore', 'docs/*.md\n');
    put('docs/.gitignore', '!kept.md\n');
    put('docs/kept.md', '# Kept\n');
    put('README.md', '# Plugin\n\nSee [kept](docs/kept.md).\n');
    expect(kindsFor('README.md')).toEqual([]);
  });

  it('flags a relative link that leaves the project', () => {
    put('README.md', '# Plugin\n\nSee [the workspace](../AGENTS.md).\n');
    expect(kindsFor('README.md')).toContain('dangling-relative-link');
  });

  it('accepts relative links to emitted files, URLs, headings and paths quoted as code', () => {
    put('demo-vault/Materials/note.md', '# Note\n');
    put('demo-vault/00 Start.md', '# Start here\n\nRead [the note](<Materials/note.md#Note>), [the site](https://example.com), [below](#start-here), and `[x](missing.md)`.\n\n```md\n[y](missing.md)\n```\n');
    expect(kindsFor('demo-vault/00 Start.md')).toEqual([]);
  });

  it('flags TypeScript that does not parse', () => {
    put('src/plugin.ts', 'export class Broken {\n  onload(): void {\n');
    expect(kindsFor('src/plugin.ts')).toContain('invalid-typescript');
  });

  it('accepts TypeScript that parses', () => {
    put('src/plugin.ts', 'export const value: number = 1;\n');
    expect(kindsFor('src/plugin.ts')).toEqual([]);
  });

  it('parses .tsx as TSX rather than as TypeScript generics', () => {
    put('src/view.tsx', 'export const view = (): unknown => <div>hello</div>;\n');
    expect(kindsFor('src/view.tsx')).toEqual([]);
  });

  // A partial does not know what it is rendered into. `await import(…)` parses fine and reads fine on
  // Its own, but the CLI-bundler build script drops the hot-reload partial inside a SYNCHRONOUS
  // Function -- TS1308, plus a hard `ParseError: Unexpected reserved word 'await'` from the bundler.
  it('flags await inside a synchronous function', () => {
    put('scripts/build.ts', 'export function reload(): void {\n  const { execSync } = await import(\'node:child_process\');\n  execSync(\'x\');\n}\n');
    expect(kindsFor('scripts/build.ts')).toContain('await-outside-async');
  });

  it('accepts await at the top level of a module', () => {
    put('scripts/build.ts', 'const { execSync } = await import(\'node:child_process\');\nexecSync(\'x\');\n');
    expect(kindsFor('scripts/build.ts')).toEqual([]);
  });

  it('accepts await inside an async function', () => {
    put('scripts/build.ts', 'export async function reload(): Promise<void> {\n  await Promise.resolve();\n}\n');
    expect(kindsFor('scripts/build.ts')).toEqual([]);
  });

  it('accepts await inside an async arrow function', () => {
    put('scripts/build.ts', 'export const reload = async (): Promise<void> => {\n  await Promise.resolve();\n};\n');
    expect(kindsFor('scripts/build.ts')).toEqual([]);
  });

  // The other half of the same trap: a wrapper rendering `if (prod) { <section> }` emits an EMPTY
  // `if (prod) { }` on every answer that contributes no partial, which the generated ESLint config
  // Rejects with `no-empty`.
  it('flags an empty block statement', () => {
    put('scripts/build.ts', 'const prod = true;\nif (prod) {\n}\n');
    expect(kindsFor('scripts/build.ts')).toContain('empty-block');
  });

  it('accepts an empty block that holds a comment, as no-empty does', () => {
    put('scripts/build.ts', 'try {\n  JSON.parse(\'{}\');\n} catch {\n  // Nothing to do.\n}\n');
    expect(kindsFor('scripts/build.ts')).toEqual([]);
  });

  it('accepts an empty function body, which no-empty also leaves alone', () => {
    put('scripts/build.ts', 'export function noop(): void {}\n');
    expect(kindsFor('scripts/build.ts')).toEqual([]);
  });

  // What a per-answer partial that is not actually per-answer looks like in the bytes. Five styling
  // Partials each emitted the same `MiniCssExtractPlugin` import, and three UI-framework partials the
  // Same babel import and `const`; a preset forcing a second answer in the same question rendered both
  // Copies, and the file failed to compile with TS2300 / TS2451.
  it('flags an identifier imported twice at the top level', () => {
    put('scripts/webpack.config.ts', 'import MiniCssExtractPlugin from \'mini-css-extract-plugin\';\nimport MiniCssExtractPlugin from \'mini-css-extract-plugin\';\n');
    expect(kindsFor('scripts/webpack.config.ts')).toContain('duplicate-declaration');
  });

  it('flags a top-level const declared twice', () => {
    put('scripts/rollup.config.ts', 'const babel = 1;\nconst babel = 2;\n');
    expect(kindsFor('scripts/rollup.config.ts')).toContain('duplicate-declaration');
  });

  it('accepts function overloads, which declare one name on purpose', () => {
    put('src/plugin.ts', 'export function pick(value: string): string;\nexport function pick(value: number): number;\nexport function pick(value: unknown): unknown {\n  return value;\n}\n');
    expect(kindsFor('src/plugin.ts')).toEqual([]);
  });

  it('accepts repeated module declarations, which merge by design', () => {
    put('src/styles/styles.d.ts', 'declare module \'*.css\';\ndeclare module \'*.scss\';\n');
    expect(kindsFor('src/styles/styles.d.ts')).toEqual([]);
  });

  // `obsidian` rather than a bundler plugin, because the fixture has to name a package the default
  // Answers actually declare -- otherwise `undeclared-dependency` fires and the assertion is about the
  // Wrong thing.
  it('accepts two imports of the same module under different names', () => {
    put('scripts/rollup.config.ts', 'import obsidianDefault from \'obsidian\';\nimport { Plugin } from \'obsidian\';\nvoid obsidianDefault;\nvoid Plugin;\n');
    expect(kindsFor('scripts/rollup.config.ts')).toEqual([]);
  });

  // Npm hoists a transitive peer into the root, so an undeclared package resolves exactly like a
  // Declared one and the project works by accident. pnpm's strict layout does not. That is how the
  // ESLint answer went its whole life without declaring `eslint`.
  it('flags a package that is imported but never declared', () => {
    put('scripts/lint.ts', 'import { chunk } from \'lodash\';\nvoid chunk;\n');
    expect(kindsFor('scripts/lint.ts')).toContain('undeclared-dependency');
  });

  it('accepts a subpath of a declared package', () => {
    put('src/plugin.ts', 'import { Plugin } from \'obsidian/some/subpath\';\nvoid Plugin;\n');
    expect(kindsFor('src/plugin.ts')).toEqual([]);
  });

  it('accepts node builtins, with and without the node: prefix', () => {
    put('scripts/build.ts', 'import { join } from \'node:path\';\nimport { EOL } from \'os\';\nvoid join;\nvoid EOL;\n');
    expect(kindsFor('scripts/build.ts')).toEqual([]);
  });

  it('flags a package.json script whose file was not emitted', () => {
    put('package.json', JSON.stringify({ scripts: { build: 'node scripts/build.ts' } }));
    expect(kindsFor('scripts/build.ts')).toContain('script-file-missing');
  });

  it('accepts a package.json script whose file was emitted', () => {
    put('package.json', JSON.stringify({ scripts: { build: 'node scripts/build.ts' } }));
    put('scripts/build.ts', 'export const build = 1;\n');
    expect(kindsFor('scripts/build.ts')).toEqual([]);
  });

  it('flags an emitted script that disagrees with the plan', () => {
    put('package.json', JSON.stringify({ scripts: { build: 'node scripts/wrong.ts' } }));
    expect(detailFor('package.json scripts.build')).toContain('node scripts/build.ts');
  });
});

describe('renderAndCheck', () => {
  let targetDirectory: string;

  beforeEach(() => {
    targetDirectory = mkdtempSync(join(tmpdir(), 'cop-render-'));
  });

  afterEach(() => {
    rmSync(targetDirectory, { force: true, recursive: true });
  });

  it('renders a real case cleanly', () => {
    expect(renderAndCheck(makeAnswers(), targetDirectory)).toEqual([]);
  });

  it('reports a render that throws instead of throwing', () => {
    const violations = renderAndCheck(makeAnswers({ preset: 'no-such-preset' }), targetDirectory);
    expect(violations.map((violation) => violation.kind)).toEqual(['render-threw']);
  });
});

/**
 * Every case of a strength-2 covering array, rendered to disk and checked.
 *
 * Supersedes the preset x uiFramework empty-file sweep this suite used to carry: that walked 21 hand-
 * listed combinations of two questions, where this covers every PAIR of answers across all 23 -- and
 * checks JSON, YAML and TypeScript validity on top of emptiness. Strength 3 and beyond belongs to
 * `npm run verify:rendering`, which shards it across processes; this is the part that is cheap enough
 * to run on every commit.
 */
describe('the answer space, rendered', () => {
  const SWEEP_STRENGTH = 2;
  const failures: string[] = [];
  let cases = 0;

  for (const valueIndices of buildCoveringArray({ dimensionSizes: ANSWER_SPACE_DIMENSION_SIZES, strength: SWEEP_STRENGTH })) {
    const answers = answersFromValueIndices(valueIndices);
    const targetDirectory = mkdtempSync(join(tmpdir(), 'cop-render-sweep-'));
    cases++;
    try {
      for (const violation of renderAndCheck(answers, targetDirectory)) {
        failures.push(`[${violation.kind}] ${violation.subject}: ${violation.detail}\n    case: ${describeCase(answers)}`);
      }
    } finally {
      rmSync(targetDirectory, { force: true, recursive: true });
    }
  }

  it('renders every case in the covering array without a violation', () => {
    expect(failures).toEqual([]);
  });

  it('actually rendered the covering array', () => {
    expect(cases).toBeGreaterThan(1);
  });
});
