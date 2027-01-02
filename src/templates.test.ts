import { obsidianMarkdownlintCli2Config } from '@mnaoumov/obsidian-dev-toolkit/linters/markdownlint-cli2-config';
import { TOOL_NAME_AS_CODE_RULE_NAME } from '@mnaoumov/obsidian-dev-toolkit/linters/markdownlint-rules/tool-name-as-code';
import { lint as lintMarkdown } from 'markdownlint/sync';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import {
  basename,
  join
} from 'node:path';
import process from 'node:process';
import { runInNewContext } from 'node:vm';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it
} from 'vitest';
import { parse as parseYaml } from 'yaml';

import type {
  Answers,
  GeneratorConfig
} from './answers/answers.ts';
import type { ProjectFormatter } from './project-formatter.ts';

import {
  ANSWER_SPACE,
  makeAnswers as makeSpaceAnswers
} from './answers/answer-space.ts';
import { DENIED_INSTALL_SCRIPTS } from './features/preset/dependency-check.ts';
import { PRESET_OPTIONS } from './features/preset/index.ts';
import { Dependency } from './template-builder.ts';
import {
  buildTemplate,
  copyTemplates,
  getScriptDirectory,
  getToolkitWorkflowRef,
  isPartialTemplatePath,
  recordHashesOnDisk,
  sortImportStatements
} from './templates.ts';
import { PLUGIN_SHAPED_ANSWERS } from './verification/plugin-drift-checks.ts';
import {
  ADVISORY_OVERRIDES,
  buildPinnedVersionsJson,
  buildPnpmOverrides,
  PEER_OVERRIDES,
  PINNED_VERSIONS,
  REGRESSION_OVERRIDES,
  UNPATCHED_ADVISORIES
} from './versions.ts';

describe('buildTemplate', () => {
  const CURRENT_YEAR = 2026;

  function makeAnswers(overrides: Partial<Answers> = {}): Answers {
    return {
      apiSubset: 'official',
      authorGitHubName: 'user',
      authorName: 'User',
      bundler: 'esbuild',
      commitLinting: 'conventional-commits',
      coverageBadge: 'none',
      currentYear: CURRENT_YEAR,
      defaultBranch: 'main',
      e2eTestRunner: 'none',
      editorExtensions: 'none',
      formatter: 'prettier',
      fundingPlatform: 'custom',
      fundingUrl: '',
      fundingUsername: 'user',
      gitHubActions: 'ci-and-release',
      gitHubIssueTemplates: 'bug-and-feature',
      hotReload: 'obsidian-cli',
      internationalization: 'none',
      linter: 'eslint',
      markdownLinter: 'markdownlint',
      obsidianConfigFolder: '',
      packageManager: 'npm',
      platformSupport: 'desktop-and-mobile',
      pluginDescription: 'A test plugin.',
      pluginId: 'test',
      pluginName: 'Test',
      preset: 'all-in-one',
      spellChecker: 'cspell',
      styling: 'none',
      testRunner: 'none',
      uiFramework: 'none',
      wasmSupport: 'none',
      ...overrides
    };
  }

  describe('base configuration', () => {
    it('always includes base scripts', () => {
      const builder = buildTemplate(makeAnswers());
      const scripts = builder.scripts;
      expect(scripts['dev']).toBe('node scripts/dev.ts');
      expect(scripts['build']).toBe('node scripts/build.ts');
      expect(scripts['release']).toBe('node scripts/version.ts');
      expect(scripts['version']).toBeUndefined();
    });

    it('always includes base dependencies', () => {
      const builder = buildTemplate(makeAnswers());
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('typescript');
      expect(dependencyNames).not.toContain('jiti');
      expect(dependencyNames).toContain('obsidian');
      expect(dependencyNames).toContain('tslib');
      expect(dependencyNames).toContain('@types/node');
    });

    it('always includes base template files', () => {
      const builder = buildTemplate(makeAnswers());
      const files = [...builder.templateFiles];
      expect(files).toContain('package.json');
      expect(files).toContain('manifest.json');
      expect(files).toContain('README.md');
      expect(files).toContain('tsconfig.json');
      expect(files).toContain('scripts/build.ts');
      expect(files).toContain('scripts/dev.ts');
      expect(files).toContain('scripts/version.ts');
      expect(files).toContain('src/main.ts');
      expect(files).toContain('src/plugin.ts');
    });

    it('includes common partial', () => {
      const builder = buildTemplate(makeAnswers());
      expect(builder.partials.has('common')).toBe(true);
    });
  });

  describe('no .ejs in registered files', () => {
    it('never registers files with .ejs extension', () => {
      const presets: Partial<Answers>[] = [
        { formatter: 'none', linter: 'none', markdownLinter: 'none', preset: 'standalone', spellChecker: 'none' },
        { preset: 'all-in-one' },
        { linter: 'none', markdownLinter: 'none', preset: 'demo', spellChecker: 'none', testRunner: 'vitest', uiFramework: 'none' },
        {
          apiSubset: 'with-unofficial',
          bundler: 'vite',
          e2eTestRunner: 'wdio-obsidian',
          editorExtensions: 'codemirror',
          styling: 'scss',
          testRunner: 'vitest',
          uiFramework: 'svelte'
        },
        {
          bundler: 'webpack',
          styling: 'scss',
          uiFramework: 'vue'
        }
      ];

      for (const overrides of presets) {
        const builder = buildTemplate(makeAnswers(overrides));
        for (const file of builder.templateFiles) {
          expect(file, `File "${file}" should not end with .ejs`).not.toMatch(/\.ejs$/);
        }
      }
    });
  });

  describe('fundingUrl partial', () => {
    it('adds has-funding partial when fundingUrl is set', () => {
      const builder = buildTemplate(makeAnswers({ fundingUrl: 'https://example.com' }));
      expect(builder.partials.has('has-funding')).toBe(true);
    });

    it('does not add has-funding partial when fundingUrl is empty', () => {
      const builder = buildTemplate(makeAnswers({ fundingUrl: '' }));
      expect(builder.partials.has('has-funding')).toBe(false);
    });
  });

  describe('eslint feature', () => {
    it('adds eslint scripts and files', () => {
      const builder = buildTemplate(makeAnswers({ linter: 'eslint' }));
      expect(builder.scripts['lint']).toBe('node scripts/lint.ts');
      expect(builder.scripts['lint:fix']).toBe('node scripts/lint-fix.ts');
      expect([...builder.templateFiles]).toContain('eslint.config.mts');
      expect([...builder.templateFiles]).toContain('scripts/lint.ts');
      expect([...builder.templateFiles]).toContain('scripts/lint-fix.ts');
    });

    it('adds eslint dependencies', () => {
      const builder = buildTemplate(makeAnswers({ linter: 'eslint', preset: 'standalone' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('eslint');
      expect(dependencyNames).toContain('@eslint/js');
      expect(dependencyNames).toContain('typescript-eslint');
    });

    // The toolkit presets get the shared config, which brings its own plugins, so the three
    // Packages only the inlined config imported would be declared and imported by nothing. `eslint` stays
    // Because the binary runs, and `typescript-eslint` because the `typescript` pin's `check` command
    // Reads its `package.json` for the peer range -- `checkRequires` silently downgrades that pin to a
    // Manual one the moment the package leaves the project.
    it('declares only the eslint packages a framework preset actually uses', () => {
      const builder = buildTemplate(makeAnswers({ linter: 'eslint', preset: 'all-in-one' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('eslint');
      expect(dependencyNames).toContain('typescript-eslint');
      expect(dependencyNames).not.toContain('@eslint/js');
      expect(dependencyNames).not.toContain('globals');
      expect(dependencyNames).not.toContain('eslint-plugin-obsidianmd');
    });

    it('emits the shared-config wrapper on a framework preset and not on standalone', () => {
      expect([...buildTemplate(makeAnswers({ linter: 'eslint', preset: 'all-in-one' })).templateFiles]).toContain('scripts/eslint-config.ts');
      expect([...buildTemplate(makeAnswers({ linter: 'eslint', preset: 'demo' })).templateFiles]).toContain('scripts/eslint-config.ts');
      expect([...buildTemplate(makeAnswers({ linter: 'eslint', preset: 'standalone' })).templateFiles]).not.toContain('scripts/eslint-config.ts');
    });

    it('adds biome scripts and files', () => {
      const builder = buildTemplate(makeAnswers({ linter: 'biome' }));
      expect(builder.scripts['lint']).toBe('node scripts/lint.ts');
      expect(builder.scripts['lint:fix']).toBe('node scripts/lint-fix.ts');
      expect([...builder.templateFiles]).toContain('biome.jsonc');
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('@biomejs/biome');
    });

    it('does not add lint scripts when linter is none', () => {
      const builder = buildTemplate(makeAnswers({ linter: 'none' }));
      expect(builder.scripts['lint']).toBeUndefined();
      expect(builder.scripts['lint:fix']).toBeUndefined();
    });
  });

  describe('formatter feature', () => {
    it('adds prettier scripts and files', () => {
      const builder = buildTemplate(makeAnswers({ formatter: 'prettier' }));
      expect(builder.scripts['format']).toBe('node scripts/format.ts');
      expect(builder.scripts['format:check']).toBe('node scripts/format-check.ts');
      expect([...builder.templateFiles]).toContain('scripts/format.ts');
      expect([...builder.templateFiles]).toContain('scripts/format-check.ts');
    });

    it('adds dprint scripts and files', () => {
      const builder = buildTemplate(makeAnswers({ formatter: 'dprint' }));
      expect(builder.scripts['format']).toBe('node scripts/format.ts');
      expect(builder.scripts['format:check']).toBe('node scripts/format-check.ts');
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('dprint');
      expect(dependencyNames).not.toContain('prettier');
    });

    it('adds biome formatter scripts and files', () => {
      const builder = buildTemplate(makeAnswers({ formatter: 'biome' }));
      expect(builder.scripts['format']).toBe('node scripts/format.ts');
      expect(builder.scripts['format:check']).toBe('node scripts/format-check.ts');
      expect([...builder.templateFiles]).toContain('biome.jsonc');
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('@biomejs/biome');
    });
  });

  describe('test runner feature', () => {
    it('adds vitest scripts including test:watch', () => {
      const builder = buildTemplate(makeAnswers({ testRunner: 'vitest' }));
      expect(builder.scripts['test']).toBe('node scripts/test.ts');
      expect(builder.scripts['test:watch']).toBe('node scripts/test-watch.ts');
      expect([...builder.templateFiles]).toContain('scripts/test-watch.ts');
    });

    it('adds jest scripts with test:watch', () => {
      const builder = buildTemplate(makeAnswers({ testRunner: 'jest' }));
      expect(builder.scripts['test']).toBe('node scripts/test.ts');
      expect(builder.scripts['test:watch']).toBe('node scripts/test-watch.ts');
    });

    it('does not add test scripts when none', () => {
      const builder = buildTemplate(makeAnswers({ testRunner: 'none' }));
      expect(builder.scripts['test']).toBeUndefined();
    });

    // The runtime `obsidian` module. Standalone gets it too: its premise is "no @mnaoumov packages", and
    // `obsidian-test-mocks` pulls none of that in -- without it a standalone project can never unit-test
    // Code that imports `obsidian`. It is tied to the runner rather than to the preset, so a project that
    // Picked no runner carries no testing dependency at all.
    it('adds the obsidian mocks for every preset that picks a runner, and never without one', () => {
      for (const preset of ['standalone', 'all-in-one', 'demo']) {
        for (const testRunner of ['jest', 'vitest']) {
          const builder = buildTemplate(makeAnswers({ preset, testRunner }));
          const dependencyNames = builder.dependencies.map((d) => d.packageName);
          expect(dependencyNames, `${preset} + ${testRunner}`).toContain('obsidian-test-mocks');
        }

        const withoutRunner = buildTemplate(makeAnswers({ preset, testRunner: 'none' }));
        expect(withoutRunner.dependencies.map((d) => d.packageName), preset).not.toContain('obsidian-test-mocks');
      }
    });
  });

  describe('e2e test runner feature', () => {
    it('adds test:e2e script for wdio-obsidian', () => {
      const builder = buildTemplate(makeAnswers({ e2eTestRunner: 'wdio-obsidian', preset: 'standalone' }));
      expect(builder.scripts['test:e2e']).toBe('node scripts/test-e2e.ts');
      expect([...builder.templateFiles]).toContain('wdio.conf.ts');
      // The framework presets' config imports obsidian-dev-toolkit's ESM build, so it is an `.mts` file.
      expect([...buildTemplate(makeAnswers({ e2eTestRunner: 'wdio-obsidian', preset: 'all-in-one' })).templateFiles]).toContain('wdio.conf.mts');
    });

    it('adds test:e2e script for obsidian-test', () => {
      const builder = buildTemplate(makeAnswers({ e2eTestRunner: 'obsidian-test' }));
      expect(builder.scripts['test:e2e']).toBe('node scripts/test-e2e.ts');
    });
  });

  describe('bundler feature', () => {
    it('adds esbuild dependency for esbuild on standalone, whose build script imports it', () => {
      const builder = buildTemplate(makeAnswers({ bundler: 'esbuild', preset: 'standalone' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('esbuild');
    });

    it.each(['all-in-one', 'demo', 'docs-showcase'] as const)('leaves esbuild to obsidian-dev-toolkit on %s', (preset) => {
      const builder = buildTemplate(makeAnswers({ bundler: 'esbuild', preset }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).not.toContain('esbuild');
    });

    it('adds rollup files and dependencies', () => {
      const builder = buildTemplate(makeAnswers({ bundler: 'rollup' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('rollup');
      expect([...builder.templateFiles]).toContain('rollup.config.mjs');
      expect([...builder.templateFiles]).toContain('scripts/rollup.config.ts');
    });

    it('adds vite files and dependencies', () => {
      const builder = buildTemplate(makeAnswers({ bundler: 'vite' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('vite');
      expect([...builder.templateFiles]).toContain('vite.config.ts');
    });

    it('adds webpack files and dependencies', () => {
      const builder = buildTemplate(makeAnswers({ bundler: 'webpack', preset: 'standalone' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('webpack');
      expect(dependencyNames).toContain('webpack-cli');
      expect(dependencyNames).toContain('ts-loader');
      expect([...builder.templateFiles]).toContain('webpack.config.ts');
      expect([...builder.templateFiles]).toContain('scripts/webpack.config.ts');
    });

    it('adds parcel files and dependencies', () => {
      const builder = buildTemplate(makeAnswers({ bundler: 'parcel', preset: 'standalone' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('@parcel/core');
      expect(dependencyNames).toContain('@parcel/reporter-cli');
      expect(dependencyNames).toContain('@parcel/config-default');
      expect(dependencyNames).not.toContain('parcel');
      expect([...builder.templateFiles]).toContain('.parcelrc');
      expect([...builder.templateFiles]).toContain('scripts/parcel.ts');
    });

    // `parcel build` has no `--watch`, so `npm run dev` died on an unknown option, and no tier runs `dev`.
    it('watches with parcel through a script that takes the --watch build.ts passes', () => {
      const targetDirectory = mkdtempSync(join(tmpdir(), 'cop-parcel-watch-'));
      try {
        copyTemplates(makeAnswers({ bundler: 'parcel', preset: 'standalone' }), targetDirectory, '1.0.0', null);
        // eslint-disable-next-line no-template-curly-in-string -- The generated script's own template literal.
        expect(readFileSync(join(targetDirectory, 'scripts/build.ts'), 'utf-8')).toContain('`node scripts/parcel.ts${watchFlag}`');
        const script = readFileSync(join(targetDirectory, 'scripts/parcel.ts'), 'utf-8');
        expect(script).toContain('process.argv.includes(\'--watch\')');
        expect(script).toContain('await bundler.watch(');
      } finally {
        rmSync(targetDirectory, { force: true, recursive: true });
      }
    });

    // Parcel takes the folder of the nearest lockfile it knows for the project root, and it does not know `bun.lock`, so a
    // Lockfile in a folder above a `bun` project made that folder the root. The other package managers' lockfiles stop it.
    it('makes a bun project its own parcel root', () => {
      for (const packageManager of ['bun', 'npm', 'pnpm', 'yarn']) {
        const targetDirectory = mkdtempSync(join(tmpdir(), 'cop-parcel-root-'));
        try {
          copyTemplates(makeAnswers({ bundler: 'parcel', packageManager, preset: 'standalone' }), targetDirectory, '1.0.0', null);
          const script = readFileSync(join(targetDirectory, 'scripts/parcel.ts'), 'utf-8');
          expect(script.includes('inputFS: createInputFileSystem()'), packageManager).toBe(packageManager === 'bun');
          expect(script.includes('function createInputFileSystem()'), packageManager).toBe(packageManager === 'bun');
        } finally {
          rmSync(targetDirectory, { force: true, recursive: true });
        }
      }
    });

    // On the framework presets every bundler but esbuild runs through obsidian-dev-toolkit's adapter: the config holds
    // Its call and nothing else of the Obsidian layout, and parcel needs no `.parcelrc` or plugin files of the project's.
    it('builds through obsidian-dev-toolkit\'s adapter on every bundler of the framework presets', () => {
      const markers: Record<string, [string, string]> = {
        parcel: ['scripts/build.ts', 'build()'],
        rollup: ['scripts/rollup.config.ts', 'obsidianPluginRollup()'],
        vite: ['scripts/vite.config.ts', 'obsidianPluginVite()'],
        webpack: ['scripts/webpack.config.ts', 'new ObsidianPluginWebpackPlugin()']
      };
      for (const [bundler, [file, marker]] of Object.entries(markers)) {
        const targetDirectory = mkdtempSync(join(tmpdir(), 'cop-adapter-'));
        try {
          // With no option to pass, the adapter is called bare and no options file is emitted, as in every real plugin.
          copyTemplates(makeAnswers({ bundler, hotReload: 'hot-reload-plugin', preset: 'all-in-one' }), targetDirectory, '1.0.0', null);
          expect(readFileSync(join(targetDirectory, file), 'utf-8'), bundler).toContain(marker);
          expect(existsSync(join(targetDirectory, '.parcelrc')), bundler).toBe(false);
          expect(existsSync(join(targetDirectory, 'scripts/build-options.ts')), bundler).toBe(false);
        } finally {
          rmSync(targetDirectory, { force: true, recursive: true });
        }
      }
    });

    // The adapters take one option set, and the answers decide it.
    it('collects the answers into the adapters\' build options', () => {
      const targetDirectory = mkdtempSync(join(tmpdir(), 'cop-build-options-'));
      try {
        copyTemplates(makeAnswers({ bundler: 'vite', hotReload: 'obsidian-cli', preset: 'all-in-one', styling: 'tailwind', uiFramework: 'solid', wasmSupport: 'wasm' }), targetDirectory, '1.0.0', null);
        expect(readFileSync(join(targetDirectory, 'scripts/build-options.ts'), 'utf-8')).toContain(
          '= {\n  framework: \'solid\',\n  reload: \'obsidian-cli\',\n  styles: { tailwind: true },\n  wasm: true\n};'
        );
      } finally {
        rmSync(targetDirectory, { force: true, recursive: true });
      }
    });
  });

  // Two of these named packages that have never existed on npm, so the answer could not `npm install`
  // At all -- and `resolveVersions` falls back to the literal `latest` when a lookup fails (so offline
  // Generation works), which is what let a name resolving to nothing look ordinary in `package.json`.
  // `npm run verify:answer-space -- --check-registry` is the sweep that catches the next one.
  describe('bundler plugin packages', () => {
    it('adds no esbuild plugin for preact, which esbuild handles through its own jsx options', () => {
      const packages = buildTemplate(makeAnswers({ bundler: 'esbuild', uiFramework: 'preact' })).dependencies.map((d) => d.packageName);
      expect(packages).not.toContain('esbuild-plugin-preact');
      expect(packages).toContain('preact');
    });

    // Parcel + Svelte has no usable package at all. The scoped `@parcel/transformer-svelte` has never
    // Existed, and the community `parcel-transformer-svelte` is Svelte 3-era: it peers on `svelte@^3`
    // And calls `svelte/compiler.js`, which Svelte 5 does not ship, so registering it only moved the
    // Failure from "No transformers found" to "Could not resolve module". The project ships its own.
    it('ships its own parcel svelte transformer, because no working package exists', () => {
      const builder = buildTemplate(makeAnswers({ bundler: 'parcel', preset: 'standalone', uiFramework: 'svelte' }));
      const packages = builder.dependencies.map((d) => d.packageName);
      expect(packages).not.toContain('parcel-transformer-svelte');
      expect(packages).not.toContain('@parcel/transformer-svelte');
      expect([...builder.templateFiles]).toContain('parcel-transformer-svelte.cjs');
    });

    it('registers that transformer in .parcelrc, which declares none by default', () => {
      const targetDirectory = mkdtempSync(join(tmpdir(), 'cop-parcelrc-'));
      try {
        copyTemplates(makeAnswers({ bundler: 'parcel', preset: 'standalone', uiFramework: 'svelte' }), targetDirectory, '1.0.0', null);
        const parcelrc = readFileSync(join(targetDirectory, '.parcelrc'), 'utf-8');
        expect(parcelrc).toContain('./parcel-transformer-svelte.cjs');
      } finally {
        rmSync(targetDirectory, { force: true, recursive: true });
      }
    });

    // Parcel's default bundler makes every `import()` a bundle root of its own and has no option to inline
    // One, so on the framework presets obsidian-lib's `await import(...)` of its desktop-only modules
    // Shipped as a sibling chunk no release carries. The transformer rewrites a literal `import()` into a
    // `require()` inside an async arrow -- NOT `Promise.resolve().then(() => require())`, which Parcel
    // Recognizes as a dynamic import and splits all the same.
    it('keeps every dynamic import inside main.js on parcel, with or without the svelte transformer', async () => {
      for (const uiFramework of ['none', 'svelte'] as const) {
        const targetDirectory = mkdtempSync(join(tmpdir(), 'cop-parcel-inline-'));
        try {
          copyTemplates(makeAnswers({ bundler: 'parcel', preset: 'standalone', uiFramework }), targetDirectory, '1.0.0', null);
          const parcelrc = JSON.parse(readFileSync(join(targetDirectory, '.parcelrc'), 'utf-8')) as ParcelRc;
          expect(parcelrc.transformers['*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}'], uiFramework).toEqual(['./parcel-transformer-inline-imports.cjs', '...']);

          const transformer = loadParcelTransformer(readFileSync(join(targetDirectory, 'parcel-transformer-inline-imports.cjs'), 'utf-8'));
          expect(await transformer('const { a } = await import("../opener.mjs");\nconst b = await import(specifier);')).toBe(
            'const { a } = await (async () => require("../opener.mjs"))();\nconst b = await import(specifier);'
          );
        } finally {
          rmSync(targetDirectory, { force: true, recursive: true });
        }
      }
    });

    // `rollup-plugin-vue` passes `<script lang="ts">` on as a virtual module and compiles none of it, and
    // `@rollup/plugin-typescript` never sees a module outside the tsconfig program -- so every rollup + vue
    // Build died parsing the TypeScript, or, on `demo`, handed it to the react babel pass instead. Every
    // Preset, because `demo` reaches vue through its override rather than through the answer.
    it('strips the types from vue script blocks on rollup with a babel TypeScript pass', () => {
      for (const preset of ['standalone'] as const) {
        const answers = makeAnswers({ bundler: 'rollup', preset, uiFramework: 'vue' });
        const packages = buildTemplate(answers).dependencies.map((d) => d.packageName);
        expect(packages, preset).toContain('@babel/preset-typescript');
        expect(packages, preset).toContain('@rollup/plugin-babel');

        const targetDirectory = mkdtempSync(join(tmpdir(), 'cop-rollup-vue-'));
        try {
          copyTemplates(answers, targetDirectory, '1.0.0', null);
          const config = readFileSync(join(targetDirectory, 'scripts/rollup.config.ts'), 'utf-8');
          const vueIndex = config.indexOf('vue(),');
          const tsPassIndex = config.indexOf('presets: [\'@babel/preset-typescript\']');
          expect(vueIndex, preset).toBeGreaterThan(-1);
          expect(tsPassIndex, preset).toBeGreaterThan(vueIndex);
          expect(config.indexOf('typescript({'), preset).toBeGreaterThan(tsPassIndex);
        } finally {
          rmSync(targetDirectory, { force: true, recursive: true });
        }
      }
    });

    // Its lists are composed from per-framework partials, each ending its item in a comma, and the keys
    // Were once in the reverse of `perfectionist/sort-objects` order: three lint errors on every
    // Framework preset that reached it.
    it('emits a babel config with sorted keys and no trailing commas', () => {
      const cases = [
        { expected: 'export const config = {\n  plugins: [],\n  presets: [\n    \'@babel/preset-react\'\n  ]\n};\n', uiFramework: 'react' },
        {
          expected: 'export const config = {\n  plugins: [\n    [\'@babel/plugin-transform-react-jsx\', { importSource: \'preact\', runtime: \'automatic\' }]\n  ],\n  presets: []\n};\n',
          uiFramework: 'preact'
        }
      ] as const;
      for (const { expected, uiFramework } of cases) {
        const targetDirectory = mkdtempSync(join(tmpdir(), 'cop-rollup-babel-'));
        try {
          copyTemplates(makeAnswers({ bundler: 'rollup', preset: 'standalone', uiFramework }), targetDirectory, '1.0.0', null);
          expect(readFileSync(join(targetDirectory, 'scripts/babel.config.ts'), 'utf-8'), uiFramework).toBe(expected);
        } finally {
          rmSync(targetDirectory, { force: true, recursive: true });
        }
      }
    });

    // Rollup parses an import it has no plugin for as JavaScript, so a styling answer that gave it no CSS
    // Plugin failed the build on the stylesheet `src/main.ts` imports -- plain `css` did, with "Expression
    // Expected". Every answer but `none` and `scss` reaches it through ONE shared rollup-plugin-postcss line.
    it('gives rollup exactly one postcss plugin for every stylesheet answer it does not compile with scss', () => {
      for (const styling of ['css', 'css-modules', 'postcss', 'tailwind'] as const) {
        const targetDirectory = mkdtempSync(join(tmpdir(), 'cop-rollup-css-'));
        try {
          copyTemplates(makeAnswers({ bundler: 'rollup', preset: 'standalone', styling }), targetDirectory, '1.0.0', null);
          const config = readFileSync(join(targetDirectory, 'scripts/rollup.config.ts'), 'utf-8');
          expect(config.match(/postcss\(\{ extract: 'styles\.css' \}\)/gu), styling).toHaveLength(1);
        } finally {
          rmSync(targetDirectory, { force: true, recursive: true });
        }
      }
    });

    // Every rollup plugin is imported as `<name>Module` for `asPluginFactory` to unwrap. A per-import
    // Directive rendered from inside the import partial only when that partial came first, so the rule is
    // Exempted for the whole file instead, and no import carries a directive of its own.
    it('exempts the rollup config from no-rename-default rather than each import', () => {
      const targetDirectory = mkdtempSync(join(tmpdir(), 'cop-rollup-rename-'));
      try {
        copyTemplates(makeAnswers({ bundler: 'rollup', preset: 'all-in-one', styling: 'scss', uiFramework: 'react', wasmSupport: 'wasm' }), targetDirectory, '1.0.0', null);
        expect(readFileSync(join(targetDirectory, 'scripts/rollup.config.ts'), 'utf-8')).not.toContain('no-rename-default');
        expect(readFileSync(join(targetDirectory, 'scripts/eslint-config.ts'), 'utf-8')).toMatch(
          /files: \['scripts\/rollup\.config\.ts'\],\n\s+rules: \{\n\s+'import-x\/no-rename-default': 'off'/u
        );
      } finally {
        rmSync(targetDirectory, { force: true, recursive: true });
      }
    });

    // `@rollup/plugin-typescript` resolves every import under `require` unless handed a TypeScript whose
    // `getModeForResolutionAtIndex` knows the module kind, which loaded `@codemirror/state` twice and printed
    // TS2416 three times on the codemirror sample. The tsconfig's inline source map printed one more warning
    // On every production build. No tier fails on a build warning, so only this test pins either fix.
    it('keeps the rollup TypeScript plugin warning-free', () => {
      for (const preset of ['standalone'] as const) {
        const targetDirectory = mkdtempSync(join(tmpdir(), 'cop-rollup-ts-'));
        try {
          copyTemplates(makeAnswers({ bundler: 'rollup', editorExtensions: 'codemirror', preset }), targetDirectory, '1.0.0', null);
          const config = readFileSync(join(targetDirectory, 'scripts/rollup.config.ts'), 'utf-8');
          expect(config, preset).toContain('getModeForResolutionAtIndex(file, index, { module: ModuleKind.Node16 })');
          expect(config, preset).toContain('typescript: typescriptWithResolutionModes');
          expect(config, preset).toContain('inlineSourceMap: !isProduction,');
          expect(config, preset).toContain('inlineSources: !isProduction,');
        } finally {
          rmSync(targetDirectory, { force: true, recursive: true });
        }
      }
    });
  });

  describe('uiFramework feature', () => {
    it('adds svelte packages and build plugin', () => {
      const builder = buildTemplate(makeAnswers({ bundler: 'esbuild', preset: 'standalone', uiFramework: 'svelte' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('svelte');
      expect(dependencyNames).toContain('svelte-check');
      expect(dependencyNames).toContain('svelte-preprocess');
      expect(dependencyNames).toContain('esbuild-svelte');
    });

    // Obsidian-dev-toolkit's esbuild build compiles Svelte through `svelte/compiler` itself, so a declaration of these two
    // Here is one depcheck reports as unused. `svelte-check` is the opposite: its `build:compile` refuses to
    // Build unless package.json declares it.
    it.each(['all-in-one', 'demo'])('declares only svelte-check of the svelte build tooling on %s + esbuild', (preset) => {
      const builder = buildTemplate(makeAnswers({ bundler: 'esbuild', preset, uiFramework: 'svelte' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('svelte');
      expect(dependencyNames).toContain('svelte-check');
      expect(builder.depcheckIgnores.map((ignore) => ignore.packageName)).toContain('svelte-check');
      expect(dependencyNames).not.toContain('esbuild-svelte');
      expect(dependencyNames).not.toContain('svelte-preprocess');
    });

    // On the framework presets obsidian-dev-toolkit compiles Svelte on every bundler, so none of them declares it.
    it.each([
      ['esbuild', true],
      ['rollup', true],
      ['webpack', true],
      ['vite', false],
      ['parcel', false]
    ])('declares svelte-preprocess on %s only where its config imports it', (bundler, expected) => {
      const frameworkDependencyNames = buildTemplate(makeAnswers({ bundler, preset: 'all-in-one', uiFramework: 'svelte' })).dependencies.map((d) => d.packageName);
      expect(frameworkDependencyNames).not.toContain('svelte-preprocess');
      const answers = makeAnswers({ bundler, preset: 'standalone', uiFramework: 'svelte' });
      const dependencyNames = buildTemplate(answers).dependencies.map((d) => d.packageName);
      expect(dependencyNames.includes('svelte-preprocess')).toBe(expected);
      const targetDirectory = mkdtempSync(join(tmpdir(), 'cop-svelte-preprocess-'));
      try {
        copyTemplates(answers, targetDirectory, '1.0.0', null);
        const importers = readdirSync(join(targetDirectory, 'scripts')).filter((name) => readFileSync(join(targetDirectory, 'scripts', name), 'utf-8').includes('from \'svelte-preprocess\''));
        expect(importers.length > 0, importers.join(', ')).toBe(expected);
      } finally {
        rmSync(targetDirectory, { force: true, recursive: true });
      }
    });

    it('adds react packages and build plugin for vite', () => {
      const builder = buildTemplate(makeAnswers({ bundler: 'vite', preset: 'standalone', uiFramework: 'react' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('react');
      expect(dependencyNames).toContain('react-dom');
      expect(dependencyNames).toContain('@vitejs/plugin-react');
    });

    it('adds preact packages and build plugin for vite', () => {
      const builder = buildTemplate(makeAnswers({ bundler: 'vite', preset: 'standalone', uiFramework: 'preact' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('preact');
      expect(dependencyNames).toContain('@preact/preset-vite');
    });

    it('adds preact component files', () => {
      const builder = buildTemplate(makeAnswers({ uiFramework: 'preact' }));
      const files = [...builder.templateFiles];
      expect(files).toContain('src/preact-components/sample-preact-component.tsx');
      expect(files).toContain('src/views/sample-preact-view.tsx');
    });

    it('adds solid packages and build plugin for vite', () => {
      const builder = buildTemplate(makeAnswers({ bundler: 'vite', preset: 'standalone', uiFramework: 'solid' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('solid-js');
      expect(dependencyNames).toContain('vite-plugin-solid');
    });

    it('adds solid component files', () => {
      const builder = buildTemplate(makeAnswers({ uiFramework: 'solid' }));
      const files = [...builder.templateFiles];
      expect(files).toContain('src/solid-components/sample-solid-component.tsx');
      expect(files).toContain('src/views/sample-solid-view.tsx');
    });

    it('adds lit packages and files', () => {
      const builder = buildTemplate(makeAnswers({ uiFramework: 'lit' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('lit');
      const files = [...builder.templateFiles];
      expect(files).toContain('src/lit-elements/sample-lit-element.ts');
      expect(files).toContain('src/views/sample-lit-view.ts');
    });
  });

  describe('preset feature', () => {
    it('standalone includes none of the @mnaoumov packages', () => {
      const builder = buildTemplate(makeAnswers({ preset: 'standalone' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames.filter((name) => name.startsWith('@mnaoumov/') || name === 'obsidian-dev-utils')).toEqual([]);
    });

    it('all-in-one includes the runtime library and both toolkits, and not obsidian-dev-utils', () => {
      const builder = buildTemplate(makeAnswers({ preset: 'all-in-one' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toEqual(expect.arrayContaining(['@mnaoumov/obsidian-lib', '@mnaoumov/obsidian-dev-toolkit', '@mnaoumov/typescript-dev-toolkit']));
      expect(dependencyNames).not.toContain('obsidian-dev-utils');
    });

    it('emits the branch gate on both toolkit presets and not on standalone', () => {
      for (const preset of ['all-in-one', 'demo']) {
        const builder = buildTemplate(makeAnswers({ preset }));
        expect(builder.scripts['gate'], preset).toBe('node scripts/gate.ts');
        expect([...builder.templateFiles], preset).toContain('scripts/gate.ts');
      }

      // `gate` is imported from typescript-dev-toolkit, which standalone may not depend on.
      const standalone = buildTemplate(makeAnswers({ preset: 'standalone' }));
      expect(standalone.scripts['gate']).toBeUndefined();
      expect([...standalone.templateFiles]).not.toContain('scripts/gate.ts');
    });

    it('emits the branch gate whichever of its optional tools were answered none', () => {
      // `gate()` requires only `build` and skips every other check the project defines no script for, so a
      // Gate emitted without them still passes.
      const noneAnswers: Partial<Answers>[] = [
        { formatter: 'none' },
        { spellChecker: 'none' },
        { markdownLinter: 'none' },
        { linter: 'none' },
        { formatter: 'none', linter: 'none', markdownLinter: 'none', spellChecker: 'none' }
      ];
      for (const preset of ['all-in-one', 'demo']) {
        for (const overrides of noneAnswers) {
          const builder = buildTemplate(makeAnswers({ preset, ...overrides }));
          const label = `${preset} ${JSON.stringify(overrides)}`;
          expect(builder.scripts['gate'], label).toBe('node scripts/gate.ts');
          expect([...builder.templateFiles], label).toContain('scripts/gate.ts');
        }
      }
    });

    it('both toolkit presets add the shared framework partial', () => {
      for (const preset of ['all-in-one', 'demo']) {
        const builder = buildTemplate(makeAnswers({ preset }));
        expect(builder.partials.has('framework'), preset).toBe(true);
      }
    });

    it('keeps the two toolkit presets mutually exclusive', () => {
      // A file with both an `_all-in-one` and a `_demo` whole-file partial is composed by concatenating
      // Every match, so a `demo` build that also carried `all-in-one` emitted `src/plugin.ts` twice over.
      const demoPartials = buildTemplate(makeAnswers({ preset: 'demo' })).partials;
      expect(demoPartials.has('demo')).toBe(true);
      expect(demoPartials.has('all-in-one')).toBe(false);

      const allInOnePartials = buildTemplate(makeAnswers({ preset: 'all-in-one' })).partials;
      expect(allInOnePartials.has('all-in-one')).toBe(true);
      expect(allInOnePartials.has('demo')).toBe(false);
    });
  });

  describe('wasmSupport feature', () => {
    const BUNDLERS = ['esbuild', 'parcel', 'rollup', 'vite', 'webpack'];

    // `WASM_PLUGINS` listed only the three bundlers that need a plugin, and a bundler missing from it
    // Threw rather than resolving to "no plugin needed" -- so `wasm` with parcel or with webpack took
    // The whole generation down. Both are legal answers, and between them they are two fifths of the
    // Bundler question.
    it('builds a plan for wasm with every bundler', () => {
      for (const bundler of BUNDLERS) {
        expect(() => buildTemplate(makeAnswers({ bundler, wasmSupport: 'wasm' })), `${bundler} + wasm`).not.toThrow();
      }
    });

    it('registers the wasm sources for every bundler', () => {
      for (const bundler of BUNDLERS) {
        const files = [...buildTemplate(makeAnswers({ bundler, preset: 'standalone', wasmSupport: 'wasm' })).templateFiles];
        expect(files, bundler).toContain('src/wasm.d.ts');
        expect(files, bundler).toContain('src/wasm/answer.ts');
        expect(files, bundler).toContain('src/wasm/sample-command.ts');
        expect(files, bundler).toContain('src/wasm/module.wasm');
      }
    });

    // The whole reason the answer now ships a module: five bundler integrations were declared, installed
    // And never exercised, because nothing in the emitted project imported a `.wasm`. Both files below
    // Have to exist per bundler -- the declaration because each bundler's import yields a different
    // Thing, the loader because each reaches the bytes differently -- and a sixth bundler added without
    // Either is a project whose `src/wasm/answer.ts` renders EMPTY and still compiles.
    it('has a declaration and a loader on disk for every bundler', () => {
      const templatesDirectory = join(getScriptDirectory(), '..', 'templates', 'default', 'src');
      for (const bundler of BUNDLERS) {
        expect(existsSync(join(templatesDirectory, `wasm.d.ts_wasm-${bundler}.ejs`)), `wasm.d.ts_wasm-${bundler}.ejs`).toBe(true);
        expect(existsSync(join(templatesDirectory, 'wasm', `answer.ts_wasm-${bundler}.ejs`)), `answer.ts_wasm-${bundler}.ejs`).toBe(true);
      }
    });

    // On the framework presets obsidian-dev-toolkit's `wasm` build option makes the import the module's bytes on every
    // Bundler, so the loader is one file and the declaration is the toolkit's.
    it('reads the module through the toolkit\'s wasm option on the framework presets', () => {
      for (const bundler of BUNDLERS) {
        const builder = buildTemplate(makeAnswers({ bundler, preset: 'all-in-one', wasmSupport: 'wasm' }));
        expect([...builder.templateFiles], bundler).not.toContain('src/wasm.d.ts');
        expect(builder.partials.has('wasm-adapter'), bundler).toBe(true);
        expect(builder.buildOptions, bundler).toContainEqual({ key: 'wasm', value: 'true' });
        expect(builder.dependencies.map((dependency) => dependency.packageName).filter((name) => name.includes('wasm')), bundler).toEqual([]);
      }
    });

    // The shipped bytes, run. Node has a WebAssembly implementation built in, so this needs no bundler,
    // No install and no new dependency -- and it is the only check that says the binary in the template
    // Tree is a module rather than 39 bytes that look like one.
    it('ships a module that really answers 42', () => {
      const WASM_ANSWER = 42;
      const modulePath = join(getScriptDirectory(), '..', 'templates', 'default', 'src', 'wasm', 'module.wasm');
      const instance = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(modulePath)));
      expect((instance.exports['answer'] as () => number)()).toBe(WASM_ANSWER);
    });

    // Four of the five need no package, and each is a decision: esbuild's own `binary` loader,
    // Webpack's `asset/inline` rule, parcel's `data-url:` scheme, and vite's asset import. The two
    // Plugins that WERE installed here -- `esbuild-plugin-wasm` and `vite-plugin-wasm` -- both follow
    // The ESM-integration proposal and so emit a top-level `await`, which neither bundler supports for
    // The `cjs` output Obsidian loads.
    it('adds a bundler plugin only where the bundler needs one', () => {
      function wasmPackages(bundler: string): string[] {
        return buildTemplate(makeAnswers({ bundler, preset: 'standalone', wasmSupport: 'wasm' })).dependencies
          .map((dependency) => dependency.packageName)
          .filter((name) => name.includes('wasm'));
      }

      expect(wasmPackages('esbuild')).toEqual([]);
      expect(wasmPackages('rollup')).toEqual(['@rollup/plugin-wasm']);
      expect(wasmPackages('vite')).toEqual([]);
      expect(wasmPackages('parcel')).toEqual([]);
      expect(wasmPackages('webpack')).toEqual([]);
    });

    // `@parcel/config-default` names both and depends on neither, so an undeclared one fails the build.
    it('declares the packages behind the data-url scheme on parcel', () => {
      const names = buildTemplate(makeAnswers({ bundler: 'parcel', preset: 'standalone', wasmSupport: 'wasm' })).dependencies
        .map((dependency) => dependency.packageName);
      expect(names).toContain('@parcel/transformer-inline-string');
      expect(names).toContain('@parcel/optimizer-data-url');
    });

    it('still refuses a bundler nobody has decided how to reach WebAssembly with', () => {
      expect(() => buildTemplate(makeAnswers({ bundler: 'no-such-bundler', wasmSupport: 'wasm' }))).toThrow();
    });
  });

  describe('markdownLinter feature', () => {
    it('adds markdownlint scripts and files', () => {
      const builder = buildTemplate(makeAnswers({ markdownLinter: 'markdownlint' }));
      expect(builder.scripts['lint:md']).toBe('node scripts/lint-md.ts');
      expect(builder.scripts['lint:md:fix']).toBe('node scripts/lint-md-fix.ts');
      // `markdownlint-cli2` discovers no config named `.mts`; the `.mjs` wrapper plus a `scripts/` config
      // Is the shape both it and the toolkit runner read.
      expect([...builder.templateFiles]).toContain('.markdownlint-cli2.mjs');
      expect([...builder.templateFiles]).toContain('scripts/markdownlint-cli2-config.ts');
      expect([...builder.templateFiles]).toContain('scripts/lint-md.ts');
      expect([...builder.templateFiles]).toContain('scripts/lint-md-fix.ts');
    });

    // The framework presets spread obsidian-dev-toolkit's shared config, so the two packages only the inlined
    // Standalone config imports would be declared for nothing there.
    it('declares markdownlint and its relative-links rule only on the standalone preset', () => {
      for (const preset of ['all-in-one', 'demo']) {
        const packages = buildTemplate(makeAnswers({ markdownLinter: 'markdownlint', preset })).dependencies.map((d) => d.packageName);
        expect(packages).not.toContain('markdownlint');
        expect(packages).not.toContain('markdownlint-rule-relative-links');
      }

      const packages = buildTemplate(makeAnswers({ markdownLinter: 'markdownlint', preset: 'standalone' })).dependencies.map((d) => d.packageName);
      expect(packages).toContain('markdownlint');
      expect(packages).toContain('markdownlint-rule-relative-links');
    });
  });

  // `obsidianmd/validate-license` in the shared ESLint config fails a LICENSE whose year is not the current
  // One, so a project without the bump goes red every 1 January.
  describe('update-license-year workflow', () => {
    it('is emitted on both framework presets whatever the gitHubActions answer, and not on standalone', () => {
      expect([...buildTemplate(makeAnswers({ gitHubActions: 'none', preset: 'all-in-one' })).templateFiles]).toContain('.github/workflows/update-license-year.yml');
      expect([...buildTemplate(makeAnswers({ gitHubActions: 'none', preset: 'demo' })).templateFiles]).toContain('.github/workflows/update-license-year.yml');
      expect([...buildTemplate(makeAnswers({ preset: 'standalone' })).templateFiles]).not.toContain('.github/workflows/update-license-year.yml');
    });
  });

  describe('spellChecker feature', () => {
    it('adds cspell script and files', () => {
      const builder = buildTemplate(makeAnswers({ spellChecker: 'cspell' }));
      expect(builder.scripts['spellcheck']).toBe('node scripts/spellcheck.ts');
      expect([...builder.templateFiles]).toContain('cspell.json');
      expect([...builder.templateFiles]).toContain('scripts/spellcheck.ts');
    });
  });

  describe('styling feature', () => {
    it('adds postcss packages and files', () => {
      const builder = buildTemplate(makeAnswers({ styling: 'postcss' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('postcss');
      expect(dependencyNames).toContain('autoprefixer');
      expect([...builder.templateFiles]).toContain('postcss.config.cjs');
      expect([...builder.templateFiles]).toContain('scripts/postcss.config.ts');
    });

    it('adds tailwind packages and files', () => {
      const builder = buildTemplate(makeAnswers({ preset: 'standalone', styling: 'tailwind' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('tailwindcss');
      // Tailwind 4 is compiled by its own CLI, not through PostCSS: PostCSS was unreachable on the
      // Esbuild path of obsidian-dev-utils (the toolkits' predecessor), whose sass plugin claimed `.css` ahead of the seam a project can
      // Add plugins to. Compiling first means every bundler receives ordinary CSS.
      expect(dependencyNames).toContain('@tailwindcss/cli');
      expect(dependencyNames).not.toContain('@tailwindcss/postcss');
      expect(dependencyNames).not.toContain('postcss');
      expect([...builder.templateFiles]).toContain('scripts/build-styles.ts');
      expect([...builder.templateFiles]).not.toContain('scripts/postcss.config.ts');
      // Tailwind 4 detects its sources itself and needs no JavaScript config, so neither file is emitted
      // Any more. A v3-shaped `content` array would have been read by nothing.
      expect([...builder.templateFiles]).not.toContain('tailwind.config.ts');
      expect([...builder.templateFiles]).not.toContain('scripts/tailwind.config.ts');
    });

    // On the framework presets obsidian-dev-toolkit's `styles.tailwind` runs `@tailwindcss/postcss` inside the build, so
    // There is no CLI, no pre-build script and no generated stylesheet.
    it('compiles tailwind inside the build on the framework presets', () => {
      const builder = buildTemplate(makeAnswers({ preset: 'all-in-one', styling: 'tailwind' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('@tailwindcss/postcss');
      expect(dependencyNames).not.toContain('@tailwindcss/cli');
      expect([...builder.templateFiles]).not.toContain('scripts/build-styles.ts');
      expect(builder.scripts['build:styles']).toBeUndefined();
      expect(builder.buildOptions).toContainEqual({ key: 'styles', value: '{ tailwind: true }' });
    });
    it('adds css modules files', () => {
      const builder = buildTemplate(makeAnswers({ preset: 'standalone', styling: 'css-modules' }));
      const files = [...builder.templateFiles];
      expect(files).toContain('src/styles/main.module.css');
      expect(files).toContain('src/styles/css-modules.d.ts');
    });
  });

  describe('internationalization feature', () => {
    it('adds i18next files and dependency', () => {
      const builder = buildTemplate(makeAnswers({ internationalization: 'i18next' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('i18next');
      const files = [...builder.templateFiles];
      expect(files).toContain('src/i18n/index.ts');
      expect(files).toContain('src/i18n/locales/en.json');
    });

    // `src/i18n/index.ts` imports the locale as JSON, which rollup alone cannot parse without a plugin.
    it('gives rollup a JSON plugin for i18next, and no other bundler one', () => {
      for (const bundler of ['esbuild', 'parcel', 'rollup', 'vite', 'webpack']) {
        const builder = buildTemplate(makeAnswers({ bundler, internationalization: 'i18next' }));
        const dependencyNames = builder.dependencies.map((d) => d.packageName);
        expect(dependencyNames.includes('@rollup/plugin-json'), bundler).toBe(bundler === 'rollup');
      }

      const targetDirectory = mkdtempSync(join(tmpdir(), 'cop-rollup-json-'));
      try {
        copyTemplates(makeAnswers({ bundler: 'rollup', internationalization: 'i18next' }), targetDirectory, '1.0.0', null);
        const config = readFileSync(join(targetDirectory, 'scripts/rollup.config.ts'), 'utf-8');
        expect(config).toContain('import jsonModule from \'@rollup/plugin-json\';');
        expect(config).toContain('const json = asPluginFactory(jsonModule);');
        expect(config).toContain('    json(),');
      } finally {
        rmSync(targetDirectory, { force: true, recursive: true });
      }
    });

    it('adds typesafe-i18n files and dependency', () => {
      const builder = buildTemplate(makeAnswers({ internationalization: 'typesafe-i18n' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('typesafe-i18n');
      const files = [...builder.templateFiles];
      expect(files).toContain('src/i18n/index.ts');
      expect(files).toContain('src/i18n/en/index.ts');
      expect(files).toContain('.typesafe-i18n.json');
    });

    it('adds no files for none', () => {
      const builder = buildTemplate(makeAnswers({ internationalization: 'none' }));
      const files = [...builder.templateFiles];
      expect(files).not.toContain('src/i18n/index.ts');
    });
  });

  describe('gitHubActions feature', () => {
    it('adds ci and release workflows for ci-and-release', () => {
      const builder = buildTemplate(makeAnswers({ gitHubActions: 'ci-and-release' }));
      const files = [...builder.templateFiles];
      expect(files).toContain('.github/workflows/ci.yml');
      expect(files).toContain('.github/workflows/release.yml');
    });

    it('adds only ci workflow for ci', () => {
      const builder = buildTemplate(makeAnswers({ gitHubActions: 'ci' }));
      const files = [...builder.templateFiles];
      expect(files).toContain('.github/workflows/ci.yml');
      expect(files).not.toContain('.github/workflows/release.yml');
    });

    it('adds no workflows for none', () => {
      const builder = buildTemplate(makeAnswers({ gitHubActions: 'none' }));
      const files = [...builder.templateFiles];
      expect(files).not.toContain('.github/workflows/ci.yml');
      expect(files).not.toContain('.github/workflows/release.yml');
    });
  });

  describe('commitLinting feature', () => {
    it('adds commitlint and husky files for conventional-commits', () => {
      const builder = buildTemplate(makeAnswers({ commitLinting: 'conventional-commits' }));
      const files = [...builder.templateFiles];
      expect(files).toContain('commitlint.config.ts');
      expect(files).toContain('scripts/commitlint-config.ts');
      expect(files).toContain('.husky/commit-msg');
      expect(files).toContain('.husky/pre-commit');
      expect(files).toContain('.nano-staged.mjs');
      expect(files).toContain('scripts/nano-staged-config.ts');
    });

    it('adds commitlint and husky dependencies', () => {
      const builder = buildTemplate(makeAnswers({ commitLinting: 'conventional-commits' }));
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('@commitlint/cli');
      expect(dependencyNames).toContain('husky');
      expect(dependencyNames).toContain('nano-staged');
    });

    // The toolkit's `commitlintConfig` resolves `@commitlint/config-conventional` from its own
    // Dependencies, so only the preset that extends it by name declares it.
    it('declares the conventional preset and its types only where the config is the project\'s own', () => {
      for (const preset of ['standalone', 'all-in-one', 'demo']) {
        const dependencyNames = new Set(buildTemplate(makeAnswers({ commitLinting: 'conventional-commits', preset })).dependencies.map((d) => d.packageName));
        const isOwnConfig = preset === 'standalone';
        expect(dependencyNames.has('@commitlint/config-conventional'), preset).toBe(isOwnConfig);
        expect(dependencyNames.has('@commitlint/types'), preset).toBe(isOwnConfig);
      }
    });

    // Since typescript-dev-toolkit 3.2.0 `getNanoStagedConfig()` leaves out a task whose script the project
    // Lacks, so it fits every framework project whatever tools were answered.
    it('takes the staged-files config from the toolkit on every framework preset', () => {
      const cases: [Partial<Answers>, boolean][] = [
        [{ preset: 'all-in-one' }, true],
        [{ preset: 'demo' }, true],
        [{ preset: 'standalone' }, false],
        [{ formatter: 'prettier', preset: 'all-in-one' }, true],
        [{ formatter: 'biome', linter: 'biome', preset: 'all-in-one' }, true],
        [{ markdownLinter: 'none', preset: 'all-in-one', spellChecker: 'none' }, true],
        [{ formatter: 'prettier', preset: 'standalone' }, false]
      ];
      for (const [overrides, expected] of cases) {
        const partials = buildTemplate(makeAnswers(overrides)).partials;
        expect(partials.has('toolkit-nano-staged'), JSON.stringify(overrides)).toBe(expected);
        expect(partials.has('inline-nano-staged'), JSON.stringify(overrides)).toBe(!expected);
      }
    });

    it('adds no files for none', () => {
      const builder = buildTemplate(makeAnswers({ commitLinting: 'none' }));
      const files = [...builder.templateFiles];
      expect(files).not.toContain('commitlint.config.ts');
      expect(files).not.toContain('.husky/commit-msg');
    });

    it('keeps the pre-commit hook when commit linting is declined but a linter is chosen', () => {
      const builder = buildTemplate(makeAnswers({ commitLinting: 'none', formatter: 'none', linter: 'eslint', markdownLinter: 'none' }));
      const files = [...builder.templateFiles];
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(files).toContain('.husky/pre-commit');
      expect(files).toContain('.nano-staged.mjs');
      expect(files).toContain('scripts/nano-staged-config.ts');
      expect(files).toContain('scripts/prepare.ts');
      expect(files).not.toContain('.husky/commit-msg');
      expect(dependencyNames).toContain('husky');
      expect(dependencyNames).toContain('nano-staged');
      expect(dependencyNames).not.toContain('@commitlint/cli');
      expect(builder.scripts).toHaveProperty('prepare');
    });

    it('emits only the commit-msg hook when nothing registers a staged-files command', () => {
      const builder = buildTemplate(makeAnswers({ commitLinting: 'conventional-commits', formatter: 'none', linter: 'none', markdownLinter: 'none' }));
      const files = [...builder.templateFiles];
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(files).toContain('.husky/commit-msg');
      expect(files).toContain('scripts/prepare.ts');
      expect(files).not.toContain('.husky/pre-commit');
      expect(files).not.toContain('scripts/nano-staged-config.ts');
      expect(dependencyNames).toContain('husky');
      expect(dependencyNames).not.toContain('nano-staged');
    });

    it('emits no husky at all when no hook has anything to run', () => {
      const builder = buildTemplate(makeAnswers({ commitLinting: 'none', formatter: 'none', linter: 'none', markdownLinter: 'none' }));
      const files = [...builder.templateFiles];
      expect(files.filter((file) => file.startsWith('.husky/') || file.includes('nano-staged') || file === 'scripts/prepare.ts')).toEqual([]);
      expect(builder.dependencies.map((d) => d.packageName)).not.toContain('husky');
      expect(builder.scripts).not.toHaveProperty('prepare');
    });
  });

  describe('demo preset', () => {
    it('activates override features even when not selected', () => {
      const builder = buildTemplate(makeAnswers({
        linter: 'none',
        markdownLinter: 'none',
        preset: 'demo',
        spellChecker: 'none',
        testRunner: 'vitest',
        uiFramework: 'none'
      }));
      // Demo should activate react, svelte, eslint, markdownlint, cspell, scss, codemirror
      const dependencyNames = builder.dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('react');
      expect(dependencyNames).toContain('svelte');
      expect(dependencyNames).toContain('eslint');
      expect(dependencyNames).toContain('cspell');

      expect(builder.partials.has('react')).toBe(true);
      expect(builder.partials.has('svelte')).toBe(true);
      expect(builder.partials.has('eslint')).toBe(true);
      expect(builder.partials.has('cspell')).toBe(true);
      expect(builder.partials.has('scss')).toBe(true);
      expect(builder.partials.has('codemirror')).toBe(true);
    });

    // The one thing the demo preset cannot force a second answer into. `jsx` / `jsxImportSource` are
    // Project-global -- once in `tsconfig.json`, once more in whichever bundler config was chosen -- so
    // Forcing react in beside `preact` or `solid` emitted a duplicate `"jsx"` key and compiled one
    // Framework's components against the other's runtime (TS2345). The explicit answer wins, exactly as
    // It does for demo + biome above. Svelte and Vue own no pragma and stay forced beside everything,
    // Which is what keeps the reachable demo case -- `prompts.ts` pins `uiFramework` to `none` for this
    // Preset -- emitting all three.
    // Demo forces three frameworks into one project, which only obsidian-dev-toolkit's esbuild builder compiles together:
    // Svelte and the JSX unasked, Vue through its single `framework` option. So demo holds the bundler and UI framework
    // Answers the prompt pins for it, whatever it was given.
    it('builds the demo preset with esbuild and its three forced frameworks, whatever it was given', () => {
      for (const uiFramework of ['none', 'lit', 'preact', 'react', 'solid', 'svelte', 'vue']) {
        for (const bundler of ['esbuild', 'webpack']) {
          const builder = buildTemplate(makeAnswers({ bundler, preset: 'demo', uiFramework }));
          const label = `demo + ${bundler} + ${uiFramework}`;
          for (const framework of ['react', 'svelte', 'vue']) {
            expect(builder.partials.has(framework), label).toBe(true);
          }
          expect(builder.partials.has('esbuild'), label).toBe(true);
          expect(builder.partials.has('webpack'), label).toBe(false);
          expect(builder.buildOptions, label).toContainEqual({ key: 'framework', value: '\'vue\'' });
        }
      }
    });
    // A forced framework whose view nothing registers is dead code the bundler never compiles -- which
    // Is how the demo preset advertised Vue while rollup could not build it.
    it('registers a view for every framework it forces in', () => {
      const targetDirectory = mkdtempSync(join(tmpdir(), 'cop-demo-views-'));
      try {
        copyTemplates(makeAnswers({ preset: 'demo' }), targetDirectory, '1.0.0', null);
        const plugin = readFileSync(join(targetDirectory, 'src/plugin.ts'), 'utf-8');
        for (const view of ['SampleReactView', 'SampleSvelteView', 'SampleVueView']) {
          expect(plugin, view).toContain(`(leaf) => new ${view}(leaf)`);
        }
      } finally {
        rmSync(targetDirectory, { force: true, recursive: true });
      }
    });

    // A view nothing registers is never imported, so no bundler compiles its component and a green build
    // Proves nothing about the framework. `standalone` shipped every framework's view that way.
    const FRAMEWORK_VIEWS = [
      ['lit', 'SampleLitView'],
      ['preact', 'SamplePreactView'],
      ['react', 'SampleReactView'],
      ['solid', 'SampleSolidView'],
      ['svelte', 'SampleSvelteView'],
      ['vue', 'SampleVueView']
    ] as const;

    it.each(['standalone', 'all-in-one'].flatMap((preset) => FRAMEWORK_VIEWS.map(([uiFramework, view]) => [preset, uiFramework, view])))(
      'registers the %s + %s view',
      (preset, uiFramework, view) => {
        const targetDirectory = mkdtempSync(join(tmpdir(), 'cop-views-'));
        try {
          copyTemplates(makeAnswers({ preset, uiFramework }), targetDirectory, '1.0.0', null);
          const plugin = readFileSync(join(targetDirectory, 'src/plugin.ts'), 'utf-8');
          expect(plugin).toContain(`(leaf) => new ${view}(leaf)`);
          expect(plugin.match(/private openViewOnLayoutReady\(/g)).toHaveLength(1);
        } finally {
          rmSync(targetDirectory, { force: true, recursive: true });
        }
      }
    );

    // The same defect class as the views above, for every answer that emits a module of its own: a bundler never
    // Compiles a module nothing imports, so the answer ships files the build silently drops. `standalone` and `demo`
    // Emitted the i18n module that way, and `standalone` the CodeMirror extensions -- every tier green, because an
    // Unreached module is not even parsed.
    const ENTRY_MODULES = [
      ['internationalization', 'i18next', './i18n/index.ts'],
      ['internationalization', 'typesafe-i18n', './i18n/index.ts'],
      ['editorExtensions', 'codemirror', './editor-extensions/sample-state-field.ts'],
      ['editorExtensions', 'codemirror', './editor-extensions/sample-view-plugin.ts'],
      ['editorExtensions', 'codemirror', './editor-suggests/sample-editor-suggest.ts'],
      ['wasmSupport', 'wasm', './wasm/sample-command.ts'],
      ['styling', 'css-modules', './styles/sample-css-module-command.ts'],
      ['uiFramework', 'lit', './views/sample-lit-view.ts'],
      ['uiFramework', 'preact', './views/sample-preact-view.tsx'],
      ['uiFramework', 'react', './views/sample-react-view.tsx'],
      ['uiFramework', 'solid', './views/sample-solid-view.tsx'],
      ['uiFramework', 'svelte', './views/sample-svelte-view.ts'],
      ['uiFramework', 'vue', './views/sample-vue-view.ts']
    ] as const;

    // `demo` pins `uiFramework` to `none` and forces react, svelte and vue, so it is asked only about those three.
    const DEMO_FORCED_FRAMEWORKS = new Set(['react', 'svelte', 'vue']);

    it.each(
      ['standalone', 'all-in-one', 'demo']
        .flatMap((preset) => ENTRY_MODULES.map(([key, value, specifier]) => [preset, key, value, specifier]))
        .filter(([preset, key, value = '']) => preset !== 'demo' || key !== 'uiFramework' || DEMO_FORCED_FRAMEWORKS.has(value))
    )(
      'imports the %s + %s=%s entry module %s from plugin.ts',
      (preset, key, value, specifier) => {
        const targetDirectory = mkdtempSync(join(tmpdir(), 'cop-entry-modules-'));
        try {
          copyTemplates(makeAnswers({ [key]: value, preset }), targetDirectory, '1.0.0', null);
          expect(existsSync(join(targetDirectory, 'src', specifier))).toBe(true);
          expect(readFileSync(join(targetDirectory, 'src/plugin.ts'), 'utf-8')).toContain(`from '${specifier}';`);
        } finally {
          rmSync(targetDirectory, { force: true, recursive: true });
        }
      }
    );

    // The converse: `plugin.ts` imports nothing the answers did not emit. `demo` imported the react view
    // Unconditionally, while `demo + preact|solid` drops the forced react for the JSX runtime and so never emits it.
    it.each(['standalone', 'all-in-one', 'demo'].flatMap((preset) => FRAMEWORK_VIEWS.map(([uiFramework]) => [preset, uiFramework])))(
      'imports only emitted modules from plugin.ts on %s + %s',
      (preset, uiFramework) => {
        const targetDirectory = mkdtempSync(join(tmpdir(), 'cop-emitted-imports-'));
        try {
          copyTemplates(makeAnswers({ editorExtensions: 'codemirror', internationalization: 'i18next', preset, uiFramework, wasmSupport: 'wasm' }), targetDirectory, '1.0.0', null);
          const plugin = readFileSync(join(targetDirectory, 'src/plugin.ts'), 'utf-8');
          const specifiers = [...plugin.matchAll(/from '(?<specifier>\.\/[^']+)';/g)].map((match) => match.groups?.['specifier'] ?? '');
          expect(specifiers.length).toBeGreaterThan(0);
          for (const specifier of specifiers) {
            expect(existsSync(join(targetDirectory, 'src', specifier)), specifier).toBe(true);
          }
        } finally {
          rmSync(targetDirectory, { force: true, recursive: true });
        }
      }
    );
  });

  // An ignore for a package the project never declares is a false-positive entry for nothing, and
  // Registering one beside the wrong `addPackage` branch is exactly how it would happen. Every value of
  // Every question, under each preset, since several ignores depend on the preset as well.
  // Each of these was declared and reached by nothing in the project, which depcheck reports as unused:
  // Obsidian-dev-toolkit depends on its own esbuild-sass-plugin, and no sample imports type-fest or @codemirror/language.
  describe('packages nothing in the project reaches', () => {
    it.each(['all-in-one', 'demo'])('declares no esbuild-sass-plugin on %s + esbuild', (preset) => {
      const dependencyNames = buildTemplate(makeAnswers({ bundler: 'esbuild', preset, styling: 'scss' })).dependencies.map((d) => d.packageName);
      expect(dependencyNames).not.toContain('esbuild-sass-plugin');
      expect(dependencyNames).toContain('sass-embedded');
    });

    it('declares esbuild-sass-plugin on standalone + esbuild, whose build script imports it', () => {
      const dependencyNames = buildTemplate(makeAnswers({ bundler: 'esbuild', preset: 'standalone', styling: 'scss' })).dependencies.map((d) => d.packageName);
      expect(dependencyNames).toContain('esbuild-sass-plugin');
    });

    it.each(['standalone', 'all-in-one', 'demo'])('declares neither type-fest nor @codemirror/language on %s', (preset) => {
      const dependencyNames = buildTemplate(makeAnswers({ editorExtensions: 'codemirror', preset })).dependencies.map((d) => d.packageName);
      expect(dependencyNames).not.toContain('type-fest');
      expect(dependencyNames).not.toContain('@codemirror/language');
      expect(dependencyNames).toContain('@codemirror/state');
      expect(dependencyNames).toContain('@codemirror/view');
    });
  });

  describe('depcheck ignores', () => {
    it('names only packages the project declares', () => {
      for (const preset of ['standalone', 'all-in-one', 'demo']) {
        for (const dimension of ANSWER_SPACE) {
          for (const value of dimension.values) {
            const answers = makeSpaceAnswers({ [dimension.answerKey]: value, preset });
            const builder = buildTemplate(answers);
            const declared = new Set(builder.dependencies.map((dependency) => dependency.packageName));
            for (const { packageName } of builder.depcheckIgnores) {
              expect(declared, `${packageName} under preset=${preset} ${dimension.answerKey}=${value}`).toContain(packageName);
            }
          }
        }
      }
    });
  });

  describe('nano-staged config', () => {
    // The patterns are the keys of the emitted object, which the shared config's
    // `perfectionist/sort-objects` checks; answers register them in question order, not sorted order.
    it('emits its patterns sorted, whatever the answers are', () => {
      for (const preset of ['standalone', 'all-in-one', 'demo']) {
        for (const dimension of ANSWER_SPACE) {
          for (const value of dimension.values) {
            const patterns = buildTemplate(makeSpaceAnswers({ [dimension.answerKey]: value, preset })).lintStagedPatterns.map((entry) => entry.pattern);
            expect(patterns, `preset=${preset} ${dimension.answerKey}=${value}`).toEqual([...patterns].sort((a, b) => a.localeCompare(b)));
          }
        }
      }
    });
  });

  describe('all scripts use default convention', () => {
    it('every script follows node scripts/{name}.ts pattern', () => {
      const configs: Partial<Answers>[] = [
        {},
        { e2eTestRunner: 'wdio-obsidian', testRunner: 'vitest' },
        { formatter: 'dprint', preset: 'standalone', testRunner: 'jest' }
      ];

      for (const overrides of configs) {
        const builder = buildTemplate(makeAnswers(overrides));
        for (const [name, command] of Object.entries(builder.scripts)) {
          // The one exception: `release` runs `scripts/version.ts`, as in every real plugin, which renamed the script
          // And kept the file.
          const expectedScriptName = name === 'release' ? 'version' : name.replaceAll(':', '-');
          expect(command, `Script "${name}" should follow convention`).toBe(`node scripts/${expectedScriptName}.ts`);
        }
      }
    });
  });
});

describe('copyTemplates', () => {
  interface ParsedDepcheckRc {
    readonly comment: string[];
    readonly ignores: string[];
  }

  interface DependencyCheckException {
    readonly advisory: string;
    readonly expires: string;
    readonly reason: string;
  }

  interface ParsedPackageJson {
    readonly allowScripts?: Record<string, boolean>;
    readonly devDependencies?: Record<string, string>;
    readonly scripts: Record<string, string>;
  }

  interface ParsedDevEnginesPackageJson {
    readonly devEngines?: unknown;
  }

  interface ParcelResolverConfig {
    readonly packageExports?: boolean;
  }

  interface ParcelTarget {
    readonly context?: string;
    readonly includeNodeModules?: boolean;
  }

  interface ParcelTargets {
    readonly obsidianPlugin?: ParcelTarget;
  }

  interface ParcelPackageJson {
    readonly '@parcel/resolver-default'?: ParcelResolverConfig;
    readonly 'targets'?: ParcelTargets;
  }

  const CURRENT_YEAR = 2026;

  function makeAnswers(overrides: Partial<Answers> = {}): Answers {
    return {
      apiSubset: 'official',
      authorGitHubName: 'testuser',
      authorName: 'Test User',
      bundler: 'esbuild',
      commitLinting: 'none',
      coverageBadge: 'none',
      currentYear: CURRENT_YEAR,
      defaultBranch: 'main',
      e2eTestRunner: 'none',
      editorExtensions: 'none',
      formatter: 'none',
      fundingPlatform: 'custom',
      fundingUrl: '',
      fundingUsername: 'user',
      gitHubActions: 'none',
      gitHubIssueTemplates: 'bug-and-feature',
      hotReload: 'hot-reload-plugin',
      internationalization: 'none',
      linter: 'none',
      markdownLinter: 'none',
      obsidianConfigFolder: '',
      packageManager: 'npm',
      platformSupport: 'desktop-and-mobile',
      pluginDescription: 'A test plugin.',
      pluginId: 'my-tool',
      pluginName: 'My Tool',
      preset: 'standalone',
      spellChecker: 'none',
      styling: 'none',
      testRunner: 'none',
      uiFramework: 'none',
      wasmSupport: 'none',
      ...overrides
    };
  }

  let targetDirectory: string;

  beforeEach(() => {
    targetDirectory = mkdtempSync(join(tmpdir(), 'obsidian-plugin-test-'));
  });

  afterEach(() => {
    rmSync(targetDirectory, { force: true, recursive: true });
  });

  it('creates package.json with correct metadata', () => {
    copyTemplates(makeAnswers(), targetDirectory, '1.0.0', null);
    const package_ = JSON.parse(readFileSync(join(targetDirectory, 'package.json'), 'utf-8')) as Record<string, unknown>;
    expect(package_['name']).toBe('my-tool');
  });

  it.each(['all-in-one', 'demo', 'docs-showcase', 'standalone'] as const)('exposes the local scanner only with the toolkit on %s', (preset) => {
    copyTemplates(makeAnswers({ preset }), targetDirectory, '1.0.0', null);
    const package_ = JSON.parse(readFileSync(join(targetDirectory, 'package.json'), 'utf-8')) as ParsedPackageJson;
    const readme = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');
    const contributing = readFileSync(join(targetDirectory, 'CONTRIBUTING.md'), 'utf-8');
    if (preset === 'standalone') {
      expect(package_.scripts['check']).toBeUndefined();
      expect(existsSync(join(targetDirectory, 'scripts/check.ts'))).toBe(false);
      expect(package_.scripts['check:reproducible']).toBeUndefined();
      expect(existsSync(join(targetDirectory, 'scripts/check-reproducible.ts'))).toBe(false);
      expect(readme).not.toContain('npm run check');
      expect(contributing).not.toContain('npm run check');
    } else {
      expect(package_.scripts['check']).toBe('node scripts/check.ts');
      expect(readFileSync(join(targetDirectory, 'scripts/check.ts'), 'utf-8')).toContain('await execFromRoot(\'check-plugin --scanner\')');
      expect(package_.devDependencies).toHaveProperty('@mnaoumov/obsidian-dev-toolkit');
      expect(package_.scripts['check:reproducible']).toBe('node scripts/check-reproducible.ts');
      expect(readFileSync(join(targetDirectory, 'scripts/check-reproducible.ts'), 'utf-8')).toContain('assertObsidianPluginReproducibleBuild(');
      expect(contributing).toContain('npm run check:reproducible');
      expect(readme).toContain('npm run check');
      expect(contributing).toContain('check-plugin --scanner');
    }
  });

  // `husky` puts `node_modules/.bin` on the hook's `PATH`. `npx` misses `commitlint` under `bun` on Windows, which
  // Writes no shim `npx` looks for, and the package is named `@commitlint/cli`, so the name lookup misses too.
  it('runs the installed binary in each hook, never through `npx`', () => {
    copyTemplates(makeAnswers({ commitLinting: 'conventional-commits', linter: 'eslint' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, '.husky/commit-msg'), 'utf-8')).toBe('commitlint --edit "$1"\n');
    expect(readFileSync(join(targetDirectory, '.husky/pre-commit'), 'utf-8')).toBe('nano-staged\n');
  });

  it.each(['all-in-one', 'demo', 'docs-showcase', 'standalone'] as const)('opts in to the dependency check only with the toolkit on %s', (preset) => {
    copyTemplates(makeAnswers({ preset }), targetDirectory, '1.0.0', null);
    const package_ = JSON.parse(readFileSync(join(targetDirectory, 'package.json'), 'utf-8')) as ParsedPackageJson;
    if (preset === 'standalone') {
      expect(package_.scripts['check:dependencies']).toBeUndefined();
      expect(package_.allowScripts).toEqual({});
      expect(existsSync(join(targetDirectory, 'scripts/check-dependencies.ts'))).toBe(false);
      expect(existsSync(join(targetDirectory, 'dependency-check-exceptions.json'))).toBe(false);
      return;
    }

    expect(package_.scripts['check:dependencies']).toBe('node scripts/check-dependencies.ts');
    expect(readFileSync(join(targetDirectory, 'scripts/check-dependencies.ts'), 'utf-8')).toContain('await wrapCliTask(() => assertCleanDependencies());');
    expect(Object.keys(package_.allowScripts ?? {})).toEqual([...DENIED_INSTALL_SCRIPTS.keys()].sort((a, b) => a.localeCompare(b)));
    expect(Object.values(package_.allowScripts ?? {}).every((isAllowed) => !isAllowed)).toBe(true);
    const exceptions = JSON.parse(readFileSync(join(targetDirectory, 'dependency-check-exceptions.json'), 'utf-8')) as DependencyCheckException[];
    const devDependencies = Object.keys(package_.devDependencies ?? {});
    const reached = Object.entries(UNPATCHED_ADVISORIES)
      .filter(([, unpatched]) => unpatched.requires.some((packageName) => devDependencies.includes(packageName)))
      .map(([advisory]) => advisory);
    expect(exceptions.map((exception) => exception.advisory)).toEqual(reached);
    for (const exception of exceptions) {
      expect(exception.expires).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Date.parse(exception.expires)).toBeGreaterThan(Date.now());
      expect(exception.reason).toBe(UNPATCHED_ADVISORIES[exception.advisory]?.reason);
    }
  });

  it('creates manifest.json with correct fields', () => {
    copyTemplates(makeAnswers(), targetDirectory, '1.0.0', null);
    const manifest = JSON.parse(readFileSync(join(targetDirectory, 'manifest.json'), 'utf-8')) as Record<string, unknown>;
    expect(manifest['id']).toBe('my-tool');
    expect(manifest['name']).toBe('My Tool');
    expect(manifest['author']).toBe('testuser');
  });

  // `isDesktopOnly` is required in every Obsidian manifest, and it went missing from all of them: the
  // Two `manifest.json@platform_*` partials were on disk and `manifest.json.ejs` asked for the section,
  // But `platformSupport` was absent from `FEATURE_REGISTRIES`, so nothing ever contributed either name
  // And the section rendered as nothing. The answer was prompted for and discarded.
  it('stamps the platform support answer into the manifest', () => {
    copyTemplates(makeAnswers({ platformSupport: 'desktop-only' }), targetDirectory, '1.0.0', null);
    const desktopOnly = JSON.parse(readFileSync(join(targetDirectory, 'manifest.json'), 'utf-8')) as Record<string, unknown>;
    expect(desktopOnly['isDesktopOnly']).toBe(true);
  });

  it('stamps mobile support into the manifest when both platforms are supported', () => {
    copyTemplates(makeAnswers({ platformSupport: 'desktop-and-mobile' }), targetDirectory, '1.0.0', null);
    const both = JSON.parse(readFileSync(join(targetDirectory, 'manifest.json'), 'utf-8')) as Record<string, unknown>;
    expect(both['isDesktopOnly']).toBe(false);
  });

  it('stamps the resolved minAppVersion into the manifest and versions.json', () => {
    copyTemplates(makeAnswers(), targetDirectory, '1.0.0', null, new Map(), '1.13.7');
    const manifest = JSON.parse(readFileSync(join(targetDirectory, 'manifest.json'), 'utf-8')) as Record<string, unknown>;
    const versions = JSON.parse(readFileSync(join(targetDirectory, 'versions.json'), 'utf-8')) as Record<string, unknown>;
    expect(manifest['minAppVersion']).toBe('1.13.7');
    // `versions.json` maps each released version to the app version it needs, so its only entry has to
    // Agree with the manifest it ships next to.
    expect(versions[manifest['version'] as string]).toBe('1.13.7');
  });

  // The standalone settings tab is built from `getSettingDefinitions()`, which 1.13.0 introduced.
  it('falls back to the first app version the settings tab runs on', () => {
    copyTemplates(makeAnswers(), targetDirectory, '1.0.0', null);
    const manifest = JSON.parse(readFileSync(join(targetDirectory, 'manifest.json'), 'utf-8')) as Record<string, unknown>;
    expect(manifest['minAppVersion']).toBe('1.13.0');
  });

  // The skip used to record the USER's hash, so the next update saw a file matching its record, took it for
  // Untouched and overwrote it, listed under "Updated". The protection was one update deep.
  it('keeps skipping a hand-edited file on every later update', () => {
    const edited = 'My own README.\n';
    let config = copyTemplates(makeAnswers(), targetDirectory, '1.0.0', null);
    const generatedHash = config.fileHashes['README.md'];
    writeFileSync(join(targetDirectory, 'README.md'), edited);

    for (const version of ['1.0.1', '1.0.2', '1.0.3']) {
      config = copyTemplates(makeAnswers(), targetDirectory, version, config);
      expect(readFileSync(join(targetDirectory, 'README.md'), 'utf-8'), version).toBe(edited);
      expect(config.fileHashes['README.md'], version).toBe(generatedHash);
    }
  });

  it('resumes updating a hand-edited file once it is deleted', () => {
    const config = copyTemplates(makeAnswers(), targetDirectory, '1.0.0', null);
    const generated = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');
    writeFileSync(join(targetDirectory, 'README.md'), 'My own README.\n');
    const skipping = copyTemplates(makeAnswers(), targetDirectory, '1.0.1', config);
    rmSync(join(targetDirectory, 'README.md'));
    copyTemplates(makeAnswers(), targetDirectory, '1.0.2', skipping);
    expect(readFileSync(join(targetDirectory, 'README.md'), 'utf-8')).toBe(generated);
  });

  // A path the previous run never emitted has no recorded hash, and the protection above only compared
  // Against a recorded one -- so the user's own file there was overwritten and listed under "Updated".
  it('keeps skipping a user\'s own file at a path the previous run never emitted', () => {
    const own = 'My own commit script.\n';
    let config = copyTemplates(makeAnswers({ commitLinting: 'none' }), targetDirectory, '1.0.0', null);
    expect(config.fileHashes).not.toHaveProperty('scripts/commit.ts');
    writeFileSync(join(targetDirectory, 'scripts', 'commit.ts'), own);

    for (const version of ['1.0.1', '1.0.2']) {
      config = copyTemplates(makeAnswers({ commitLinting: 'conventional-commits' }), targetDirectory, version, config);
      expect(readFileSync(join(targetDirectory, 'scripts', 'commit.ts'), 'utf-8'), version).toBe(own);
      expect(config.fileHashes, version).not.toHaveProperty('scripts/commit.ts');
    }

    rmSync(join(targetDirectory, 'scripts', 'commit.ts'));
    config = copyTemplates(makeAnswers({ commitLinting: 'conventional-commits' }), targetDirectory, '1.0.3', config);
    expect(readFileSync(join(targetDirectory, 'scripts', 'commit.ts'), 'utf-8')).not.toBe(own);
    expect(config.fileHashes).toHaveProperty('scripts/commit.ts');
  });

  describe('a formatter that rewrites the templates', () => {
    const FORMATTED_MARK = '/* formatted */\n';

    function sha256(content: string): string {
      return createHash('sha256').update(content).digest('hex');
    }

    function format(content: string): string {
      return content.endsWith(FORMATTED_MARK) ? content : `${content}${FORMATTED_MARK}`;
    }

    // Stands in for prettier or biome: idempotent, and the same rewrite whether given content or a file.
    function makeFormatter(): ProjectFormatter {
      return {
        formatContent: (_destinationPath: string, content: string): string => format(content),
        formatFiles(destinationPaths: readonly string[]): void {
          for (const destinationPath of destinationPaths) {
            const fullPath = join(targetDirectory, destinationPath);
            writeFileSync(fullPath, format(readFileSync(fullPath, 'utf-8')));
          }
        }
      };
    }

    function formatAll(config: GeneratorConfig): void {
      makeFormatter().formatFiles(Object.keys(config.fileHashes).filter((path) => !path.endsWith('.wasm')));
    }

    // The `--yes` path: the hashes are recorded before anything is installed, and the user runs `format` by
    // Hand afterwards. Every file it rewrote used to match neither hash and was skipped on every update.
    it('reads a file the formatter rewrote as the generator\'s, on every later update', () => {
      let config = copyTemplates(makeAnswers(), targetDirectory, '1.0.0', null);
      formatAll(config);
      const formattedReadme = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');

      for (const version of ['1.0.1', '1.0.2']) {
        config = copyTemplates(makeAnswers(), targetDirectory, version, config, new Map(), undefined, null, makeFormatter());
        expect(readFileSync(join(targetDirectory, 'README.md'), 'utf-8'), version).toBe(formattedReadme);
        expect(config.fileHashes['README.md'], version).toBe(sha256(formattedReadme));
      }

      config = copyTemplates(makeAnswers({ pluginDescription: 'Another test plugin.' }), targetDirectory, '1.0.3', config, new Map(), undefined, null, makeFormatter());
      const manifest = readFileSync(join(targetDirectory, 'manifest.json'), 'utf-8');
      expect(manifest).toContain('Another test plugin.');
      // Written the way the project's own `format` would, so `format:check` stays green after an update.
      expect(manifest.endsWith(FORMATTED_MARK)).toBe(true);
      expect(config.fileHashes['manifest.json']).toBe(sha256(manifest));
    });

    it('still skips a hand edit to a formatted file', () => {
      const config = copyTemplates(makeAnswers(), targetDirectory, '1.0.0', null);
      formatAll(config);
      const edited = 'My own README.\n';
      writeFileSync(join(targetDirectory, 'README.md'), edited);
      copyTemplates(makeAnswers(), targetDirectory, '1.0.1', config, new Map(), undefined, null, makeFormatter());
      expect(readFileSync(join(targetDirectory, 'README.md'), 'utf-8')).toBe(edited);
    });

    // The interactive create formats after recording the hashes. Re-hashing straight after that format is what
    // Lets the first update overwrite a file whose template changed, with no formatter to compare against.
    it('lets an update overwrite a formatted file once its hashes are re-recorded from disk', () => {
      const generated = copyTemplates(makeAnswers(), targetDirectory, '1.0.0', null);
      formatAll(generated);
      const config = recordHashesOnDisk(targetDirectory, generated);
      expect(config.fileHashes['manifest.json']).toBe(sha256(readFileSync(join(targetDirectory, 'manifest.json'), 'utf-8')));

      copyTemplates(makeAnswers({ pluginDescription: 'Another test plugin.' }), targetDirectory, '1.0.1', config);
      expect(readFileSync(join(targetDirectory, 'manifest.json'), 'utf-8')).toContain('Another test plugin.');
    });
  });

  it('adopts an unrecorded file whose content already matches the render', () => {
    const generated = copyTemplates(makeAnswers({ commitLinting: 'conventional-commits' }), targetDirectory, '1.0.0', null);
    const script = readFileSync(join(targetDirectory, 'scripts', 'commit.ts'), 'utf-8');
    const { 'scripts/commit.ts': commitHash, ...otherHashes } = generated.fileHashes;
    const config = copyTemplates(makeAnswers({ commitLinting: 'conventional-commits' }), targetDirectory, '1.0.1', { ...generated, fileHashes: otherHashes });
    expect(readFileSync(join(targetDirectory, 'scripts', 'commit.ts'), 'utf-8')).toBe(script);
    expect(config.fileHashes['scripts/commit.ts']).toBe(commitHash);
  });

  it.each(
    [
      { expected: 'await exec(\'czg\', { isInteractive: true });', preset: 'all-in-one' },
      { expected: 'execSync(\'czg\', { stdio: \'inherit\' });', preset: 'standalone' }
    ] as const
  )('gives the commit prompt the terminal on the $preset preset', ({ expected, preset }) => {
    copyTemplates(makeAnswers({ commitLinting: 'conventional-commits', preset }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'scripts', 'commit.ts'), 'utf-8')).toContain(expected);
  });

  it('adds the commit script only when commit linting is on', () => {
    copyTemplates(makeAnswers({ commitLinting: 'conventional-commits' }), targetDirectory, '1.0.0', null);
    const withLinting = JSON.parse(readFileSync(join(targetDirectory, 'package.json'), 'utf-8')) as ParsedPackageJson;
    expect(withLinting.scripts['commit']).toBe('node scripts/commit.ts');
    expect(existsSync(join(targetDirectory, 'scripts', 'commit.ts'))).toBe(true);

    rmSync(targetDirectory, { force: true, recursive: true });
    targetDirectory = mkdtempSync(join(tmpdir(), 'obsidian-plugin-test-'));
    copyTemplates(makeAnswers({ commitLinting: 'none' }), targetDirectory, '1.0.0', null);
    const withoutLinting = JSON.parse(readFileSync(join(targetDirectory, 'package.json'), 'utf-8')) as ParsedPackageJson;
    expect(withoutLinting.scripts).not.toHaveProperty('commit');
  });

  it('triggers the CI workflow on the chosen default branch', () => {
    for (const defaultBranch of ['main', 'master', 'trunk']) {
      rmSync(targetDirectory, { force: true, recursive: true });
      copyTemplates(makeAnswers({ defaultBranch, gitHubActions: 'ci' }), targetDirectory, '1.0.0', null);
      const ci = readFileSync(join(targetDirectory, '.github', 'workflows', 'ci.yml'), 'utf-8');
      // `git init -b <defaultBranch>` uses the same answer, so a workflow naming a different branch is
      // A workflow that never fires.
      expect(ci, defaultBranch).toContain(`branches: [${defaultBranch}]`);
    }
  });

  it('excludes fundingUrl from manifest when empty', () => {
    copyTemplates(makeAnswers({ fundingUrl: '' }), targetDirectory, '1.0.0', null);
    const manifest = JSON.parse(readFileSync(join(targetDirectory, 'manifest.json'), 'utf-8')) as Record<string, unknown>;
    expect(manifest).not.toHaveProperty('fundingUrl');
  });

  it('includes fundingUrl in manifest when set', () => {
    copyTemplates(makeAnswers({ fundingUrl: 'https://example.com/sponsor' }), targetDirectory, '1.0.0', null);
    const manifest = JSON.parse(readFileSync(join(targetDirectory, 'manifest.json'), 'utf-8')) as Record<string, unknown>;
    expect(manifest['fundingUrl']).toBe('https://example.com/sponsor');
  });

  it('derives one funding URL for the manifest, the README and FUNDING.yml from the platform and handle', () => {
    copyTemplates(makeAnswers({ fundingPlatform: 'buy-me-a-coffee', fundingUrl: 'https://ignored.example.com', fundingUsername: 'someone' }), targetDirectory, '1.0.0', null);
    const manifest = JSON.parse(readFileSync(join(targetDirectory, 'manifest.json'), 'utf-8')) as Record<string, unknown>;
    expect(manifest['fundingUrl']).toBe('https://www.buymeacoffee.com/someone');
    const readme = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');
    expect(readme).toContain('<a href="https://www.buymeacoffee.com/someone"');
    // The Support section draws Buy Me a Coffee's own button, never the plain text link.
    expect(readme).toContain(
      '<a href="https://www.buymeacoffee.com/someone" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="60" width="217"></a>'
    );
    expect(readme).not.toContain('Support this plugin');
    // Exactly the line every real plugin carries -- not GitHub's stock template with every platform blank.
    expect(readFileSync(join(targetDirectory, '.github', 'FUNDING.yml'), 'utf-8')).toBe('# These are supported funding model platforms\n\nbuy_me_a_coffee: someone\n');
  });

  // The issue-filing block still opens a Support section of its own, so the funding link is what must be missing.
  it('emits no FUNDING.yml, funding badge or Support link when the platform is none', () => {
    copyTemplates(makeAnswers({ fundingPlatform: 'none', fundingUrl: 'https://ignored.example.com' }), targetDirectory, '1.0.0', null);
    expect(existsSync(join(targetDirectory, '.github', 'FUNDING.yml'))).toBe(false);
    const readme = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');
    expect(readme).not.toContain('Support this plugin');
    expect(readme).not.toContain('ignored.example.com');
    const manifest = JSON.parse(readFileSync(join(targetDirectory, 'manifest.json'), 'utf-8')) as Record<string, unknown>;
    expect(manifest).not.toHaveProperty('fundingUrl');
  });

  it('writes a custom funding URL into FUNDING.yml as a quoted one-element list', () => {
    copyTemplates(makeAnswers({ fundingPlatform: 'custom', fundingUrl: 'https://example.com/it\'s#me' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, '.github', 'FUNDING.yml'), 'utf-8')).toContain('custom: [\'https://example.com/it\'\'s#me\']\n');
  });

  // EJS's `<%=` escapes for HTML, which is right in the README's `<a href>` and wrong in JSON: a funding
  // URL with two query parameters shipped as `&amp;`, and Obsidian reads the manifest verbatim.
  it('writes a funding URL into manifest.json unescaped, and still as valid JSON', () => {
    const fundingUrl = 'https://example.com/pay?ref=a%20b&x=1&q="<it\'s>"\\';
    copyTemplates(makeAnswers({ fundingPlatform: 'custom', fundingUrl }), targetDirectory, '1.0.0', null);
    const manifest = JSON.parse(readFileSync(join(targetDirectory, 'manifest.json'), 'utf-8')) as Record<string, unknown>;
    expect(manifest['fundingUrl']).toBe(fundingUrl);
  });

  it('round-trips a free-text description through manifest.json', () => {
    const pluginDescription = 'Links notes & attachments, "quoted" <tags> and a back\\slash.';
    copyTemplates(makeAnswers({ pluginDescription }), targetDirectory, '1.0.0', null);
    const manifest = JSON.parse(readFileSync(join(targetDirectory, 'manifest.json'), 'utf-8')) as Record<string, unknown>;
    expect(manifest['description']).toBe(pluginDescription);
  });

  // An entity here also fails the project's own `plugin-readme-description`, which compares the README line with the manifest.
  // A `<` that would open a tag is the one character Markdown needs escaped, and never inside a code span.
  it('writes a free-text description and author name into Markdown as text, on every preset that has the file', () => {
    const pluginDescription = 'Shows a note\'s "tags" & <kbd> keys, 2 < 3 and `<br>`.';
    const markdown = 'Shows a note\'s "tags" & \\<kbd> keys, 2 < 3 and `<br>`.';
    for (const { settingValue } of PRESET_OPTIONS) {
      const presetDirectory = join(targetDirectory, settingValue);
      copyTemplates(makeAnswers({ authorName: 'Pat O\'Brien', pluginDescription, preset: settingValue }), presetDirectory, '1.0.0', null);
      const readme = readFileSync(join(presetDirectory, 'README.md'), 'utf-8');
      expect(readme.split('\n'), settingValue).toContain(markdown);
      expect(readme, settingValue).toContain('© [Pat O\'Brien](');
      expect(readFileSync(join(presetDirectory, 'LICENSE'), 'utf-8'), settingValue).toContain(' Pat O\'Brien\n');
      const startNotePath = join(presetDirectory, 'demo-vault', '00 Start.md');
      expect(existsSync(startNotePath), settingValue).toBe(settingValue !== 'standalone');
      if (existsSync(startNotePath)) {
        expect(readFileSync(startNotePath, 'utf-8').split('\n'), settingValue).toContain(markdown);
      }
    }
  });

  it('writes the default branch into the CI workflow as valid YAML, quoted only when it has to be', () => {
    for (const preset of ['standalone', 'all-in-one']) {
      for (const defaultBranch of ['release/1.x', 'it\'s,"a"&b#c', '1.0']) {
        copyTemplates(makeAnswers({ defaultBranch, gitHubActions: 'ci-and-release', preset }), targetDirectory, '1.0.0', null);
        const workflowText = readFileSync(join(targetDirectory, '.github', 'workflows', 'ci.yml'), 'utf-8');
        const workflow = parseYaml(workflowText) as unknown;
        expect(workflow).toHaveProperty('on.push.branches', [defaultBranch]);
        expect(workflow).toHaveProperty('on.pull_request.branches', [defaultBranch]);
        expect(workflowText.includes('branches: [release/1.x]')).toBe(defaultBranch === 'release/1.x');
      }
    }
  });

  // The tests above cover the answers known today; this covers the next interpolation somebody adds.
  it('HTML-escapes nothing in a Markdown, YAML or LICENSE template', () => {
    const templatesDirectory = join(getScriptDirectory(), '..', 'templates', 'default');
    const paths = readdirSync(templatesDirectory, { recursive: true }).map(String)
      .filter((path) => /(?:\.md|\.ya?ml|^LICENSE)(?:[_@].*)?\.ejs$/.test(basename(path)));
    expect(paths).not.toEqual([]);
    expect(paths.filter((path) => readFileSync(join(templatesDirectory, path), 'utf-8').includes('<%='))).toEqual([]);
  });

  // A plugin is never published to npm, and the toolkit's `plugin-package-json-description` rule refuses the copy.
  it('leaves the description out of package.json, on every preset', () => {
    for (const { settingValue } of PRESET_OPTIONS) {
      const presetDirectory = join(targetDirectory, settingValue);
      copyTemplates(makeAnswers({ preset: settingValue }), presetDirectory, '1.0.0', null);
      expect(JSON.parse(readFileSync(join(presetDirectory, 'package.json'), 'utf-8')), settingValue).not.toHaveProperty('description');
    }
  });

  // `eslint-plugin-obsidianmd` lints manifest.json and LICENSE without registering `depend` for them, so an entry for
  // Every file stops ESLint from starting.
  it('scopes the standalone `depend/ban-dependencies` entry to the files the plugin registers `depend` for', () => {
    copyTemplates(makeAnswers({ linter: 'eslint', preset: 'standalone' }), targetDirectory, '1.0.0', null);
    const config = readFileSync(join(targetDirectory, 'eslint.config.mjs'), 'utf-8');
    expect(config).toMatch(/files: \[\.\.\.typeScriptFiles, 'package\.json'\],\s+rules: \{[^}]*'depend\/ban-dependencies'/);
  });

  it('writes the vault config folder into .env verbatim, not HTML-escaped', () => {
    const obsidianConfigFolder = 'C:\\Users\\Tom & Jerry\\vault\\.obsidian';
    copyTemplates(makeAnswers({ obsidianConfigFolder }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, '.env'), 'utf-8')).toContain(`OBSIDIAN_CONFIG_FOLDER=${obsidianConfigFolder}\n`);
    // The committed example holds the placeholder, never the author's own path.
    expect(readFileSync(join(targetDirectory, '.env.example'), 'utf-8')).not.toContain('Tom & Jerry');
  });

  // The tests above cover the answers known today; this covers the next interpolation somebody adds.
  // Inside a JSON string, `<%=` escapes for HTML and `<%-` escapes for nothing, so both are wrong there.
  it('interpolates into no JSON template string except through JSON.stringify', () => {
    const templatesDirectory = join(getScriptDirectory(), '..', 'templates', 'default');
    function walk(directory: string): string[] {
      return readdirSync(join(templatesDirectory, directory), { withFileTypes: true }).flatMap((entry) => {
        const relativePath = directory === '' ? entry.name : `${directory}/${entry.name}`;
        return entry.isDirectory() ? walk(relativePath) : relativePath;
      });
    }
    const offenders = walk('')
      .filter((path) => /\.jsonc?[_@.]/.test(path.split('/').pop() ?? ''))
      .flatMap((path) =>
        readFileSync(join(templatesDirectory, path), 'utf-8')
          .split('\n')
          // An odd number of quotes before the tag puts it inside a JSON string.
          .filter((line) => [...line.matchAll(/<%[=-]/g)].some((match) => /^[^"]*"(?:[^"]*"[^"]*")*[^"]*$/.test(line.slice(0, match.index))))
          .map((line) => `${path}: ${line.trim()}`)
      );
    expect(offenders).toEqual([]);
  });

  it('puts the badges on one source line, in the order the real plugins use', () => {
    copyTemplates(makeAnswers({ coverageBadge: 'coverage-badge', fundingPlatform: 'buy-me-a-coffee', fundingUsername: 'testuser' }), targetDirectory, '1.0.0', null);
    // Line 3: the title, a blank line, then the badges.
    const [, , badgeLine] = readFileSync(join(targetDirectory, 'README.md'), 'utf-8').split('\n', 3);
    // Byte-identical to the real plugins' line, so the generator and the plugins cannot drift apart unseen.
    expect(badgeLine).toBe([
      '[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/testuser)',
      '[![GitHub release](https://img.shields.io/github/v/release/testuser/obsidian-my-tool)](https://github.com/testuser/obsidian-my-tool/releases)',
      '[![Obsidian downloads](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fobsidianmd%2Fobsidian-releases%2Fmaster%2Fcommunity-plugin-stats.json&query=%24%5B%27my-tool%27%5D.downloads&label=Obsidian%20downloads)](https://community.obsidian.md/plugins/my-tool)',
      '[![Minimum Obsidian version](https://img.shields.io/github/manifest-json/minAppVersion/testuser/obsidian-my-tool?label=Obsidian)](https://github.com/testuser/obsidian-my-tool/blob/main/manifest.json)',
      '[![Coverage: 100%](https://img.shields.io/badge/coverage-100%25-brightgreen)](https://github.com/testuser/obsidian-my-tool)'
    ].join(' '));
  });

  it('adds the CI badge before the coverage badge exactly when the project ships ci.yml', () => {
    for (const gitHubActions of ['none', 'ci', 'ci-and-release']) {
      rmSync(targetDirectory, { force: true, recursive: true });
      copyTemplates(makeAnswers({ coverageBadge: 'coverage-badge', defaultBranch: 'trunk', gitHubActions }), targetDirectory, '1.0.0', null);
      const [, , badgeLine = ''] = readFileSync(join(targetDirectory, 'README.md'), 'utf-8').split('\n', 3);
      if (gitHubActions === 'none') {
        expect(badgeLine, gitHubActions).not.toContain('[![CI]');
      } else {
        const ciBadge = '[![CI](https://img.shields.io/github/actions/workflow/status/testuser/obsidian-my-tool/ci.yml?branch=trunk&label=CI)](https://github.com/testuser/obsidian-my-tool/actions/workflows/ci.yml)';
        expect(badgeLine.indexOf(ciBadge), gitHubActions).toBeGreaterThan(badgeLine.indexOf('[![Minimum Obsidian version]'));
        expect(badgeLine.indexOf(ciBadge), gitHubActions).toBeLessThan(badgeLine.indexOf('[![Coverage'));
      }
    }
  });

  // The shared config's `prefer-setting-definitions` warns on a tab without it.
  // An imperative `display()` is invisible to Obsidian's settings search from 1.13.0 on.
  it('builds the standalone settings tab declaratively, with no display()', () => {
    copyTemplates(makeAnswers(), targetDirectory, '1.0.0', null);
    const settings = readFileSync(join(targetDirectory, 'src/settings.ts'), 'utf-8');
    expect(settings).toContain('public override getSettingDefinitions(): SettingDefinitionItem[] {');
    expect(settings).toContain('key: \'sampleText\'');
    expect(settings).not.toContain('display(');
  });

  it('creates README with plugin name', () => {
    copyTemplates(makeAnswers(), targetDirectory, '1.0.0', null);
    const readme = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');
    expect(readme).toContain('# My Tool');
  });

  it('leads the README with the plugin description', () => {
    copyTemplates(makeAnswers(), targetDirectory, '1.0.0', null);
    const readme = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');
    // The README skeleton puts a lead paragraph between the title block and the first section.
    expect(readme.split('## Installation', 1)[0]).toContain('A test plugin.');
  });

  it('orders the README sections per the house skeleton', () => {
    copyTemplates(makeAnswers({ fundingUrl: 'https://example.com/sponsor', preset: 'all-in-one' }), targetDirectory, '1.0.0', null);
    const readme = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');
    const sections = [...readme.matchAll(/^## (?<Title>.+)$/gm)].map((match) => match.groups?.['Title']);
    // The skeleton puts `Demo vault` first, before any feature section, and `See also` after the last one.
    expect(sections).toStrictEqual([
      'Demo vault',
      'See also',
      'Installation',
      'Development checks',
      'Debugging',
      'Contributing',
      'Support',
      'License'
    ]);
  });

  it('links the demo vault from the README for the toolkit presets', () => {
    for (const preset of ['all-in-one', 'demo']) {
      rmSync(targetDirectory, { force: true, recursive: true });
      copyTemplates(makeAnswers({ preset }), targetDirectory, '1.0.0', null);
      const readme = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');
      expect(readme, preset).toContain('## Demo vault');
      // All three access routes the skeleton names, plus the plain-markdown entry point.
      expect(readme, preset).toContain('[Start reading here](<./demo-vault/00 Start.md>)');
      expect(readme, preset).toContain('`My Tool: Open demo vault` command');
      expect(readme, preset).toContain('`my-tool-demo-vault.zip`');
      expect(readme, preset).toContain('a single `my-tool-demo-vault-<version>` folder');
      // The vault's own README names the same unversioned asset and the folder it unzips into.
      const vaultReadme = readFileSync(join(targetDirectory, 'demo-vault/README.md'), 'utf-8');
      expect(vaultReadme, preset).toContain('download `my-tool-demo-vault.zip`');
      expect(vaultReadme, preset).toContain('select the `my-tool-demo-vault-<version>` folder it unzips into');
      expect(readme, preset).toContain('[`demo-vault/`](./demo-vault/README.md)');
    }
  });

  // `obsidian-lib`'s Open demo vault command is desktop-only. A plugin that also runs on mobile must say so and send
  // A mobile user to the zip; a desktop-only plugin is never installed on mobile, so the clause would be noise there.
  it('says the Open demo vault command is desktop-only exactly when the plugin also runs on mobile', () => {
    for (const preset of ['all-in-one', 'demo']) {
      rmSync(targetDirectory, { force: true, recursive: true });
      copyTemplates(makeAnswers({ platformSupport: 'desktop-and-mobile', preset }), targetDirectory, '1.0.0', null);
      let readme = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');
      let vaultReadme = readFileSync(join(targetDirectory, 'demo-vault/README.md'), 'utf-8');
      expect(readme, preset).toContain(
        'Open demo vault` command, on desktop. The command is not available on mobile, so use the next option there.\n'
      );
      expect(vaultReadme, preset).toContain('**If you already have the plugin installed on desktop**, run the');
      expect(vaultReadme, preset).toContain('**Otherwise, and always on mobile, where the command is not available**, download');

      rmSync(targetDirectory, { force: true, recursive: true });
      copyTemplates(makeAnswers({ platformSupport: 'desktop-only', preset }), targetDirectory, '1.0.0', null);
      readme = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');
      vaultReadme = readFileSync(join(targetDirectory, 'demo-vault/README.md'), 'utf-8');
      expect(readme, preset).toContain('Open demo vault` command.\n');
      expect(readme, preset).not.toContain('mobile');
      expect(vaultReadme, preset).toContain('**If you already have the plugin installed**, run the');
      expect(vaultReadme, preset).toContain('**Otherwise**, download');
    }
  });

  // `lint:md` runs linkinator over every Markdown file, and the README and the demo vault link to the plugin's
  // Own repository and its releases. Those 404 until the user pushes, so a fresh project failed its own
  // `lint:md`, `gate` and `version` for a reason nothing local could fix.
  it('skips exactly the plugin\'s own repository and Community directory links in the linkinator config, on every preset', () => {
    interface ParsedLinkinatorConfig {
      readonly skip: string[];
    }

    function createSkipMatcher(skip: string[]): (url: string) => boolean {
      const patterns = skip.map((pattern) => new RegExp(pattern));
      return (url) => patterns.some((pattern) => pattern.test(url));
    }

    for (const preset of ['standalone', 'all-in-one', 'demo']) {
      rmSync(targetDirectory, { force: true, recursive: true });
      copyTemplates(makeAnswers({ markdownLinter: 'markdownlint', preset }), targetDirectory, '1.0.0', null);
      const config = JSON.parse(readFileSync(join(targetDirectory, 'linkinator.config.json'), 'utf-8')) as ParsedLinkinatorConfig;
      const isSkipped = createSkipMatcher(config.skip);

      const projectDirectory = targetDirectory;
      const ownRepoUrls = readdirSync(projectDirectory, { recursive: true })
        .map(String)
        .filter((path) => path.endsWith('.md'))
        .flatMap((path) => [...readFileSync(join(projectDirectory, path), 'utf-8').matchAll(/\]\((?<Url>[^)\s]+)\)/g)])
        .map((match) => match.groups?.['Url'] ?? '')
        .filter((url) => url.startsWith('https://github.com/testuser/obsidian-my-tool'));
      expect(ownRepoUrls, preset).toContain('https://github.com/testuser/obsidian-my-tool/releases');
      for (const url of ownRepoUrls) {
        expect(isSkipped(url), `${preset}: ${url}`).toBe(true);
      }

      expect(isSkipped('https://community.obsidian.md/plugins/my-tool'), preset).toBe(true);
      expect(isSkipped('https://community.obsidian.md/plugins/my-tool-extra'), preset).toBe(false);
      expect(isSkipped('https://community.obsidian.md/plugins/obsidian42-brat'), preset).toBe(false);
      expect(isSkipped('https://github.com/testuser/'), preset).toBe(false);
      expect(isSkipped('https://github.com/testuser/obsidian-my-tool-extra'), preset).toBe(false);
      expect(isSkipped('https://intradeus.github.io/http-protocol-redirector?r=obsidian://brat?plugin=https://github.com/testuser/obsidian-my-tool'), preset)
        .toBe(false);
    }

    rmSync(targetDirectory, { force: true, recursive: true });
    copyTemplates(makeAnswers({ markdownLinter: 'none' }), targetDirectory, '1.0.0', null);
    expect(existsSync(join(targetDirectory, 'linkinator.config.json'))).toBe(false);
  });

  it('omits the Demo vault section and the vault for the standalone preset', () => {
    copyTemplates(makeAnswers({ preset: 'standalone' }), targetDirectory, '1.0.0', null);
    const readme = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');
    // `standalone` has no toolkit release flow, so nothing would archive the vault into a
    // Release -- and the skeleton omits a section rather than linking a file that does not exist.
    expect(readme).not.toContain('## Demo vault');
    expect(existsSync(join(targetDirectory, 'demo-vault'))).toBe(false);
  });

  it('omits the Changelog section, which the generator scaffolds no file for', () => {
    copyTemplates(makeAnswers({ preset: 'all-in-one' }), targetDirectory, '1.0.0', null);
    const readme = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');
    expect(readme).not.toContain('## Changelog');
    expect(existsSync(join(targetDirectory, 'CHANGELOG.md'))).toBe(false);
  });

  it('scaffolds a demo vault for the toolkit presets', () => {
    copyTemplates(makeAnswers({ preset: 'all-in-one' }), targetDirectory, '1.0.0', null);

    for (const relativePath of ['00 Start.md', '01 Sample commands.md', '02 Settings.md', 'README.md']) {
      const note = readFileSync(join(targetDirectory, 'demo-vault', relativePath), 'utf-8');
      // Every note opens with an `# H1`; the coverage suite fails one that does not.
      expect(note.startsWith('# '), relativePath).toBe(true);
    }

    const startNote = readFileSync(join(targetDirectory, 'demo-vault', '00 Start.md'), 'utf-8');
    expect(startNote).toContain('```codescript-toolkit-button');
    // Links between notes are Markdown links -- a wikilink renders as literal brackets on GitHub.
    expect(startNote).not.toMatch(/\[\[/);

    const demoSetup = readFileSync(join(targetDirectory, 'demo-vault/_assets/CodeScriptToolkit/demoSetup.ts'), 'utf-8');
    // The plugin id keys both the command ids and `data.json`; getting it wrong breaks every button.
    expect(demoSetup).toContain('const PLUGIN_ID = \'my-tool\';');

    const startupScript = readFileSync(join(targetDirectory, 'demo-vault/_assets/CodeScriptToolkit/startup.ts'), 'utf-8');
    // A top-level script throws `this.startupScript.invoke is not a function` when the vault loads.
    expect(startupScript).toContain('export async function invoke(');
  });

  it('documents the WebAssembly command in the demo vault only when both answers ask for it', () => {
    const wasmNote = join(targetDirectory, 'demo-vault', '03 WebAssembly.md');

    copyTemplates(makeAnswers({ preset: 'all-in-one', wasmSupport: 'wasm' }), targetDirectory, '1.0.0', null);
    const note = readFileSync(wasmNote, 'utf-8');
    expect(note.startsWith('# WebAssembly\n')).toBe(true);
    expect(note).toContain('require(\'/demoSetup.ts\').runSampleWasmAnswerCommand(app);');
    // The coverage suite fails a note that `00 Start.md` does not reach.
    expect(readFileSync(join(targetDirectory, 'demo-vault', '00 Start.md'), 'utf-8')).toContain('| [03 WebAssembly](<./03 WebAssembly.md>) |');
    expect(readFileSync(join(targetDirectory, 'demo-vault', '01 Sample commands.md'), 'utf-8')).toContain('## Sample WASM answer');
    // The id the button runs has to be the one `src/wasm/sample-command.ts` registers.
    expect(readFileSync(join(targetDirectory, 'demo-vault/_assets/CodeScriptToolkit/demoSetup.ts'), 'utf-8')).toContain(':sample-wasm-answer`);');
    expect(readFileSync(join(targetDirectory, 'src/wasm/sample-command.ts'), 'utf-8')).toContain('id: \'sample-wasm-answer\'');

    rmSync(targetDirectory, { force: true, recursive: true });
    copyTemplates(makeAnswers({ preset: 'all-in-one', wasmSupport: 'none' }), targetDirectory, '1.0.0', null);
    expect(existsSync(wasmNote)).toBe(false);
    const startNote = readFileSync(join(targetDirectory, 'demo-vault', '00 Start.md'), 'utf-8');
    expect(startNote).not.toContain('WebAssembly');
    // The seam renders nothing: the table still ends where the next heading starts.
    expect(startNote).toContain('`data.json`. |\n\n## Materials');
    expect(readFileSync(join(targetDirectory, 'demo-vault', '01 Sample commands.md'), 'utf-8')).not.toContain('WASM');
    expect(readFileSync(join(targetDirectory, 'demo-vault/_assets/CodeScriptToolkit/demoSetup.ts'), 'utf-8')).not.toContain('wasm');

    // `standalone` answers `wasm` and still ships no vault to document it in.
    expect(buildTemplate(makeAnswers({ preset: 'standalone', wasmSupport: 'wasm' })).templateFiles).not.toContain('demo-vault/03 WebAssembly.md');
  });

  it('commits both plugin ids and none of the injected app.json settings in the demo vault', () => {
    copyTemplates(makeAnswers({ preset: 'all-in-one' }), targetDirectory, '1.0.0', null);

    const communityPlugins = JSON.parse(readFileSync(join(targetDirectory, 'demo-vault/.obsidian/community-plugins.json'), 'utf-8')) as string[];
    // Listing only the helper is a silent failure: it enables `CodeScript Toolkit`, not the plugin itself.
    expect(communityPlugins).toStrictEqual(['demo-vault-helper', 'my-tool']);

    const appJson = JSON.parse(readFileSync(join(targetDirectory, 'demo-vault/.obsidian/app.json'), 'utf-8')) as Record<string, unknown>;
    // These four are injected into the ARCHIVED vault by obsidian-dev-toolkit; a committed copy is a second
    // Source of truth that nothing reconciles, and the coverage suite fails a vault that carries one.
    for (const injectedSetting of ['defaultViewMode', 'livePreview', 'newLinkFormat', 'useMarkdownLinks']) {
      expect(appJson, injectedSetting).not.toHaveProperty(injectedSetting);
    }
  });

  it('wires both demo-vault suites only for an toolkit preset running vitest', () => {
    const suiteFiles = ['src/demo-vault.no-app.integration.test.ts', 'src/demo-vault-buttons.demo-vault.integration.test.ts'];

    copyTemplates(makeAnswers({ preset: 'all-in-one', testRunner: 'vitest' }), targetDirectory, '1.0.0', null);
    for (const suiteFile of suiteFiles) {
      expect(existsSync(join(targetDirectory, suiteFile)), suiteFile).toBe(true);
    }
    // A suite whose suffix matches no declared project is collected by nothing and reads like passing.
    const vitestConfig = readFileSync(join(targetDirectory, 'scripts/vitest-config.ts'), 'utf-8');
    expect(vitestConfig).toContain('integration-tests:demo-vault');
    expect(readFileSync(join(targetDirectory, 'scripts/test-integration.ts'), 'utf-8')).toContain('integration-tests:demo-vault');
    expect(existsSync(join(targetDirectory, 'scripts/demo-vault-global-setup.ts'))).toBe(true);

    rmSync(targetDirectory, { force: true, recursive: true });
    copyTemplates(makeAnswers({ preset: 'standalone', testRunner: 'vitest' }), targetDirectory, '1.0.0', null);
    for (const suiteFile of suiteFiles) {
      expect(existsSync(join(targetDirectory, suiteFile)), suiteFile).toBe(false);
    }
  });

  it('renders each preset-specific file exactly once for the demo preset', () => {
    copyTemplates(makeAnswers({ preset: 'demo' }), targetDirectory, '1.0.0', null);
    // A registered file with no `.ejs` on disk is composed by concatenating EVERY matching partial, so
    // While `demo` also carried the `all-in-one` partial each of these was emitted twice over.
    for (const relativePath of ['src/plugin.ts', 'src/plugin-settings.ts', 'src/plugin-settings-component.ts', 'src/plugin-settings-tab.ts']) {
      const content = readFileSync(join(targetDirectory, relativePath), 'utf-8');
      const declarationCount = [...content.matchAll(/^export class (?<ClassName>\w+)/gm)].filter((match) => match.groups?.['ClassName'] !== 'TypedItem').length;
      expect(declarationCount, relativePath).toBe(1);
    }
  });

  it('creates CONTRIBUTING.md and links it from the README', () => {
    copyTemplates(makeAnswers({ linter: 'eslint' }), targetDirectory, '1.0.0', null);
    const readme = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');
    expect(readme).toContain('[CONTRIBUTING](./CONTRIBUTING.md)');

    const contributing = readFileSync(join(targetDirectory, 'CONTRIBUTING.md'), 'utf-8');
    expect(contributing).toContain('# Contributing');
    // The per-tool script list moved here with the rest of the development instructions.
    expect(contributing).toContain('`npm run lint` — Run linter');
  });

  it('includes Support section in README when fundingUrl is set', () => {
    copyTemplates(makeAnswers({ fundingUrl: 'https://example.com/sponsor' }), targetDirectory, '1.0.0', null);
    const readme = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');
    expect(readme).toContain('## Support');
    // A platform that publishes no button of its own gets a text link.
    expect(readme).toContain('<a href="https://example.com/sponsor" target="_blank">Support this plugin</a>');
  });

  // The link is HTML, so the README's `href` is escaped there and only there.
  it('HTML-escapes a custom funding URL in the README Support link', () => {
    copyTemplates(makeAnswers({ fundingPlatform: 'custom', fundingUrl: 'https://example.com/pay?a=1&b="2"' }), targetDirectory, '1.0.0', null);
    const readme = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');
    expect(readme).toContain('<a href="https://example.com/pay?a=1&amp;b=&quot;2&quot;" target="_blank">Support this plugin</a>');
  });

  it('excludes the Support link from README when fundingUrl is empty', () => {
    copyTemplates(makeAnswers({ fundingUrl: '' }), targetDirectory, '1.0.0', null);
    const readme = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');
    expect(readme).not.toContain('Support this plugin');
    expect(readme).not.toContain('cdn.buymeacoffee.com/buttons');
  });

  // Every generated project's `scripts/` imports `node:fs` and friends, and with no `types` entry NOTHING
  // Under `node_modules/@types` reaches the program -- measured: zero packages -- so `standalone` failed
  // Its own `tsc --noEmit` with twelve TS2591s. The framework config and this generator's own tsconfig both
  // Already named what they need; standalone was the one that did not.
  it('names the node types in the tsconfig, for both presets', () => {
    for (const preset of ['standalone', 'all-in-one', 'demo']) {
      copyTemplates(makeAnswers({ preset }), targetDirectory, '1.0.0', null);
      const tsconfig = JSON.parse(readFileSync(join(targetDirectory, 'tsconfig.json'), 'utf-8')) as Record<string, Record<string, unknown>>;
      expect(tsconfig['compilerOptions']?.['types'], preset).toContain('node');
    }
  });

  // The types entry named `obsidian-typings` while the dependency added is
  // `@obsidian-typings/obsidian-public-latest`, so `with-unofficial` failed `tsc` with TS2688 on every
  // Preset. Every compared plugin -- including the sample plugin the README advertises as this generator's output --
  // Names the scoped package in both places and carries no import of the old name at all.
  it('names the typings package it actually installs, on both presets', () => {
    for (const preset of ['standalone', 'all-in-one']) {
      copyTemplates(makeAnswers({ apiSubset: 'with-unofficial', preset }), targetDirectory, '1.0.0', null);
      const tsconfig = JSON.parse(readFileSync(join(targetDirectory, 'tsconfig.json'), 'utf-8')) as Record<string, Record<string, unknown>>;
      const packageJson = readFileSync(join(targetDirectory, 'package.json'), 'utf-8');
      expect(tsconfig['compilerOptions']?.['types'], preset).toContain('@obsidian-typings/obsidian-public-latest');
      expect(packageJson, preset).toContain('@obsidian-typings/obsidian-public-latest');
      expect(readFileSync(join(targetDirectory, 'src/main.ts'), 'utf-8'), preset).not.toContain('obsidian-typings\'');
    }
  });

  // The svelte `compile` partial shells out to `svelte-check`, and only the esbuild bundler partial
  // Renders `import` -- the other four import `execSync` themselves. So esbuild, the DEFAULT bundler,
  // Emitted a build script calling a name it never imported: `tsc` failed and `npm run build` died.
  it('imports execSync into the standalone build script that calls it', () => {
    copyTemplates(makeAnswers({ bundler: 'esbuild', preset: 'standalone', uiFramework: 'svelte' }), targetDirectory, '1.0.0', null);
    const build = readFileSync(join(targetDirectory, 'scripts/build.ts'), 'utf-8');
    expect(build).toContain('svelte-check');
    expect(build).toContain('from \'node:child_process\'');
  });

  // `lint.ts_framework.ejs` used to be a whole-file partial keyed on the preset, so it emitted the
  // ESLint runner of obsidian-dev-utils (the toolkits' predecessor) whatever the linter answer said: `linter: biome` installed biome,
  // Wrote `biome.json`, and then ran eslint, which died looking for a config nobody had written. Now
  // Keyed on the tool first, exactly as the format scripts already were.
  //
  // The demo rows are the subtle ones. `DEMO_OVERRIDES` forces eslint in when no linter was answered, and
  // Skips it when another one was (`exclusive`), because `npm run lint` runs one tool. It used to force
  // Eslint beside biome too, and demo + biome came out right only because `render` held the loop's first
  // Partial as the root, so the eslint branch's nested `render('preset')` looked under biome's base and
  // Emitted nothing. The next test pins that no eslint is left behind for that answer.
  it('runs the linter that was actually chosen, on every preset', () => {
    const expected = [
      ['standalone', 'eslint', 'eslint .'],
      ['standalone', 'biome', 'biome lint .'],
      ['all-in-one', 'eslint', '@mnaoumov/obsidian-dev-toolkit/linters/eslint'],
      ['all-in-one', 'biome', '@mnaoumov/typescript-dev-toolkit/linters/biome'],
      ['demo', 'eslint', '@mnaoumov/obsidian-dev-toolkit/linters/eslint'],
      ['demo', 'biome', '@mnaoumov/typescript-dev-toolkit/linters/biome'],
      ['demo', 'none', '@mnaoumov/obsidian-dev-toolkit/linters/eslint']
    ];

    for (const [preset, linter, marker] of expected) {
      copyTemplates(makeAnswers({ linter: String(linter), preset: String(preset) }), targetDirectory, '1.0.0', null);
      const lint = readFileSync(join(targetDirectory, 'scripts/lint.ts'), 'utf-8');
      expect(lint, `${String(preset)} + ${String(linter)}`).toContain(String(marker));
      // One runner, not two concatenated: a file composed from two matching tool partials would carry
      // Both import blocks and fail to compile.
      expect(lint.match(/^import process/gm)?.length ?? 0, `${String(preset)} + ${String(linter)}`).toBe(1);
    }
  });

  it('forces no eslint into a demo project that answered another linter', () => {
    const builder = buildTemplate(makeAnswers({ linter: 'biome', preset: 'demo' }));
    expect(builder.partials.has('eslint')).toBe(false);
    expect(builder.templateFiles.has('eslint.config.mts')).toBe(false);
    expect(builder.dependencies.map((dependency) => dependency.packageName)).not.toContain('eslint');
    expect(builder.lintStagedPatterns.flatMap((pattern) => pattern.commands)).not.toContain('eslint --fix');
  });

  // The rendered half of "drops a forced UI framework that would fight the chosen one". `JSON.parse`
  // Accepts a duplicate key and silently keeps the last, so a tsconfig carrying both frameworks' blocks
  // Is valid JSON describing a project that cannot compile -- assert the emitted bytes, not the parse.
  // Demo's one JSX runtime is React's, from obsidian-dev-toolkit's tsconfig preset, beside Svelte's.
  it('emits one JSX runtime, whichever framework the demo preset was given', () => {
    for (const uiFramework of ['none', 'preact', 'solid']) {
      // A fresh directory per case: `copyTemplates` writes, it does not prune.
      const caseDirectory = mkdtempSync(join(tmpdir(), 'cop-demo-jsx-'));
      try {
        copyTemplates(makeAnswers({ preset: 'demo', uiFramework }), caseDirectory, '1.0.0', null);
        const tsconfig = readFileSync(join(caseDirectory, 'tsconfig.json'), 'utf-8');
        expect(tsconfig, `demo + ${uiFramework}`).toContain('"@mnaoumov/obsidian-dev-toolkit/tsconfig/react.json"');
        expect(tsconfig, `demo + ${uiFramework}`).not.toContain('"jsx":');
        expect(existsSync(join(caseDirectory, 'src/react-components/sample-react-component.tsx')), `demo + ${uiFramework}`).toBe(true);
        expect(existsSync(join(caseDirectory, 'src/svelte-components/sample-svelte-component.svelte')), `demo + ${uiFramework}`).toBe(true);
      } finally {
        rmSync(caseDirectory, { force: true, recursive: true });
      }
    }
  });
  it('emits no lint script when no linter is chosen and no preset forces one', () => {
    for (const preset of ['standalone', 'all-in-one']) {
      copyTemplates(makeAnswers({ linter: 'none', preset }), targetDirectory, '1.0.0', null);
      expect(existsSync(join(targetDirectory, 'scripts/lint.ts')), preset).toBe(false);
    }
  });

  // Jest's emitted suite uses bare `describe`/`it`/`expect`, and an explicit `types` array excludes every
  // @types package it does not name -- so `@types/jest` was installed and then ignored, and every
  // Jest project failed `tsc` with TS2593 on its own sample test.
  it('names the jest types when jest is the test runner, and only then', () => {
    for (const preset of ['standalone', 'all-in-one']) {
      copyTemplates(makeAnswers({ preset, testRunner: 'jest' }), targetDirectory, '1.0.0', null);
      const withJest = JSON.parse(readFileSync(join(targetDirectory, 'tsconfig.json'), 'utf-8')) as Record<string, Record<string, unknown>>;
      expect(withJest['compilerOptions']?.['types'], preset).toContain('jest');

      copyTemplates(makeAnswers({ preset, testRunner: 'vitest' }), targetDirectory, '1.0.0', null);
      const withVitest = JSON.parse(readFileSync(join(targetDirectory, 'tsconfig.json'), 'utf-8')) as Record<string, Record<string, unknown>>;
      expect(withVitest['compilerOptions']?.['types'], preset).not.toContain('jest');
    }
  });

  // `src/i18n/index.ts` imports `./locales/en.json`, which TypeScript refuses without this (TS2732).
  it('enables resolveJsonModule for the i18next answer, which imports a JSON locale', () => {
    for (const preset of ['standalone', 'all-in-one']) {
      copyTemplates(makeAnswers({ internationalization: 'i18next', preset }), targetDirectory, '1.0.0', null);
      const config = JSON.parse(readFileSync(join(targetDirectory, 'tsconfig.json'), 'utf-8')) as Record<string, Record<string, unknown>>;
      expect(config['compilerOptions']?.['resolveJsonModule'], preset).toBe(true);
    }
  });

  // The ignore entries read `!**/dist/`, which Biome does not treat as excluding the folder -- so once a
  // Build had run, `lint` reported 896 errors in the bundled `dist/build/main.js` and `format` rewrote
  // It. Biome wants a bare `!**/dist`: its own `useBiomeIgnoreFolder` rule rejects the `/**` form too.
  it('excludes build output from biome in the form biome actually honours', () => {
    copyTemplates(makeAnswers({ formatter: 'biome', linter: 'biome' }), targetDirectory, '1.0.0', null);
    // `.jsonc`, so the config can carry the reasoning for the two rules it turns off. Biome parses its
    // Own config as JSONC whatever the extension; the name is what lets the comments ship.
    const biome = JSON.parse(readFileSync(join(targetDirectory, 'biome.jsonc'), 'utf-8').replaceAll(/^\s*\/\/.*$/gmu, '')) as Record<string, Record<string, string[]>>;
    const includes = biome['files']?.['includes'] ?? [];
    expect(includes).toContain('!**/dist');
    for (const entry of includes) {
      expect(entry.endsWith('/') || entry.endsWith('/**'), `"${entry}" is a form Biome ignores`).toBe(false);
    }
  });

  it('creates tsconfig.json', () => {
    copyTemplates(makeAnswers(), targetDirectory, '1.0.0', null);
    expect(existsSync(join(targetDirectory, 'tsconfig.json'))).toBe(true);
  });

  it('renders EJS templates in package.json scripts', () => {
    copyTemplates(makeAnswers({ linter: 'eslint' }), targetDirectory, '1.0.0', null);
    const package_ = JSON.parse(readFileSync(join(targetDirectory, 'package.json'), 'utf-8')) as ParsedPackageJson;
    expect(package_.scripts['lint']).toBe('node scripts/lint.ts');
    expect(package_.scripts['lint:fix']).toBe('node scripts/lint-fix.ts');
  });

  it('creates eslint config when eslint is selected', () => {
    copyTemplates(makeAnswers({ linter: 'eslint' }), targetDirectory, '1.0.0', null);
    expect(existsSync(join(targetDirectory, 'eslint.config.mjs'))).toBe(true);
    expect(existsSync(join(targetDirectory, 'scripts/lint.ts'))).toBe(true);
    expect(existsSync(join(targetDirectory, 'scripts/lint-fix.ts'))).toBe(true);
  });

  it('does not create eslint config when eslint is not selected', () => {
    copyTemplates(makeAnswers({ linter: 'none' }), targetDirectory, '1.0.0', null);
    expect(existsSync(join(targetDirectory, 'eslint.config.mjs'))).toBe(false);
    expect(existsSync(join(targetDirectory, 'scripts/lint.ts'))).toBe(false);
  });

  it('creates biome config and lint scripts when biome is selected', () => {
    copyTemplates(makeAnswers({ linter: 'biome', preset: 'standalone' }), targetDirectory, '1.0.0', null);
    expect(existsSync(join(targetDirectory, 'biome.jsonc'))).toBe(true);
    const lint = readFileSync(join(targetDirectory, 'scripts/lint.ts'), 'utf-8');
    expect(lint).toContain('biome lint');
    const lintFix = readFileSync(join(targetDirectory, 'scripts/lint-fix.ts'), 'utf-8');
    expect(lintFix).toContain('biome lint --write');
  });

  // On the framework presets the formatter and linter scripts are typescript-dev-toolkit runners that take the
  // Staged paths, and the configs build on the toolkit's shared ones.
  it('runs prettier and biome through typescript-dev-toolkit on the framework presets', () => {
    copyTemplates(makeAnswers({ formatter: 'prettier', preset: 'all-in-one' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'scripts/format.ts'), 'utf-8')).toContain('from \'@mnaoumov/typescript-dev-toolkit/formatters/prettier\'');
    expect(readFileSync(join(targetDirectory, 'prettier.config.mjs'), 'utf-8')).toContain('getPrettierConfig()');
    expect(existsSync(join(targetDirectory, 'scripts/prettier.config.ts'))).toBe(false);
    rmSync(targetDirectory, { force: true, recursive: true });

    copyTemplates(makeAnswers({ formatter: 'biome', linter: 'biome', preset: 'all-in-one' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'scripts/format-check.ts'), 'utf-8')).toContain('from \'@mnaoumov/typescript-dev-toolkit/formatters/biome\'');
    expect(readFileSync(join(targetDirectory, 'scripts/lint.ts'), 'utf-8')).toContain('from \'@mnaoumov/typescript-dev-toolkit/linters/biome\'');
    // A `.jsonc` file, so it carries comments and the trailing commas dprint writes there.
    const biome = JSON.parse(readFileSync(join(targetDirectory, 'biome.jsonc'), 'utf-8').replaceAll(/^\s*\/\/.*$/gmu, '').replaceAll(/,(?<Closing>\s*[\]}])/gu, '$<Closing>')) as Record<string, unknown>;
    expect(biome['extends']).toStrictEqual(['./node_modules/@mnaoumov/typescript-dev-toolkit/assets/biome.json']);
  });

  it('renders build script from esbuild partial', () => {
    copyTemplates(makeAnswers({ bundler: 'esbuild' }), targetDirectory, '1.0.0', null);
    const buildScript = readFileSync(join(targetDirectory, 'scripts/build.ts'), 'utf-8');
    expect(buildScript).toContain('esbuild');
    expect(buildScript).toContain('const prod = process.argv[2] !== \'dev\'');
  });

  it('renders build script from rollup partial', () => {
    copyTemplates(makeAnswers({ bundler: 'rollup' }), targetDirectory, '1.0.0', null);
    const buildScript = readFileSync(join(targetDirectory, 'scripts/build.ts'), 'utf-8');
    expect(buildScript).toContain('rollup');
  });

  it('renders build script from vite partial', () => {
    copyTemplates(makeAnswers({ bundler: 'vite' }), targetDirectory, '1.0.0', null);
    const buildScript = readFileSync(join(targetDirectory, 'scripts/build.ts'), 'utf-8');
    expect(buildScript).toContain('vite');
  });

  it('renders build script from webpack partial', () => {
    copyTemplates(makeAnswers({ bundler: 'webpack' }), targetDirectory, '1.0.0', null);
    const buildScript = readFileSync(join(targetDirectory, 'scripts/build.ts'), 'utf-8');
    expect(buildScript).toContain('webpack');
  });

  it('creates webpack config with render sections', () => {
    copyTemplates(makeAnswers({ bundler: 'webpack' }), targetDirectory, '1.0.0', null);
    const config = readFileSync(join(targetDirectory, 'scripts/webpack.config.ts'), 'utf-8');
    expect(config).toContain('ts-loader');
    expect(config).toContain('libraryTarget');
  });

  it('renders build script from parcel partial', () => {
    copyTemplates(makeAnswers({ bundler: 'parcel' }), targetDirectory, '1.0.0', null);
    const buildScript = readFileSync(join(targetDirectory, 'scripts/build.ts'), 'utf-8');
    expect(buildScript).toContain('parcel');
  });

  it('creates dev.ts script', () => {
    copyTemplates(makeAnswers(), targetDirectory, '1.0.0', null);
    const devScript = readFileSync(join(targetDirectory, 'scripts/dev.ts'), 'utf-8');
    expect(devScript).toContain('process.argv[BUILD_MODE_ARGUMENT_INDEX] = \'dev\'');
    expect(devScript).toContain('import(\'./build.ts\')');
  });

  // The defect this guards is silent by construction: both scripts compile, both run a real bundler,
  // And no verification tier executes `dev` -- a watch task does not terminate -- so the two disagreeing
  // About what builds the plugin looked exactly like them agreeing. `build.ts` was keyed on the bundler
  // While `dev.ts` was still keyed on the preset, which left every toolkit preset watching
  // With esbuild whatever was answered, its chosen bundler's config emitted, installed and unread.
  it('dev.ts and build.ts pick the same bundler on every preset', () => {
    const presets = ['demo', 'all-in-one', 'standalone'];
    const bundlers = ['esbuild', 'parcel', 'rollup', 'vite', 'webpack'];

    for (const preset of presets) {
      for (const bundler of bundlers) {
        const caseDirectory = join(targetDirectory, `${preset}-${bundler}`);
        copyTemplates(makeAnswers({ bundler, preset }), caseDirectory, '1.0.0', null);
        const devScript = readFileSync(join(caseDirectory, 'scripts/dev.ts'), 'utf-8');
        const buildScript = readFileSync(join(caseDirectory, 'scripts/build.ts'), 'utf-8');
        const label = `${preset} + ${bundler}`;

        if (preset === 'standalone') {
          // `dev` IS `build` in watch mode, so it re-enters build.ts rather than restating the bundler.
          expect(devScript, label).toContain('process.argv[BUILD_MODE_ARGUMENT_INDEX] = \'dev\'');
          expect(devScript, label).toContain('import(\'./build.ts\')');
          expect(devScript, label).not.toContain('@mnaoumov/obsidian-dev-toolkit');
          continue;
        }

        // Demo is always built with esbuild. Elsewhere esbuild and parcel call the toolkit's `build()` and `dev()`, and
        // The three command-line bundlers run the same command, `dev` adding `--watch`.
        const effectiveBundler = preset === 'demo' ? 'esbuild' : bundler;
        if (effectiveBundler === 'esbuild' || effectiveBundler === 'parcel') {
          expect(buildScript, label).toContain(`import { build } from '@mnaoumov/obsidian-dev-toolkit/bundlers/${effectiveBundler}'`);
          expect(devScript, label).toContain(`import { dev } from '@mnaoumov/obsidian-dev-toolkit/bundlers/${effectiveBundler}'`);
          expect(devScript, label).toMatch(/dev\((?:buildOptions)?\)/u);
          continue;
        }

        expect(buildScript, label).toContain(`execFromRoot(['${effectiveBundler}'`);
        expect(devScript, label).toContain(`execFromRoot(['${effectiveBundler}'`);
        expect(devScript, label).toContain('\'--watch\'');
      }
    }
  });

  // `build.ts` waits for the watcher with `execSync`, so a copy after that call ran only when the watcher ended, and the
  // Vault got nothing during `npm run dev`. No tier runs `dev`, so this pins where each bundler copies.
  it('copies into the vault from the bundler\'s own end-of-build hook on standalone', () => {
    const hooks: Record<string, RegExp> = {
      parcel: /bundler\.watch\(.*buildSuccess.*copyToObsidianPluginsFolder\(distFolder\)/su,
      rollup: /writeBundle\(\): void \{\s+copyToObsidianPluginsFolder\(distFolder\).*isProduction \? \[terser\(\)\] : \[copyToObsidianPluginsFolderPlugin\]/su,
      vite: /writeBundle\(\): void \{\s+copyToObsidianPluginsFolder\(distFolder\).*isProduction \? \[\] : \[copyToObsidianPluginsFolderPlugin\]/su,
      webpack: /hooks\.afterEmit\.tap\(.*copyToObsidianPluginsFolder\(distFolder\).*isProduction \? \[\] : \[copyToObsidianPluginsFolderPlugin\]/su
    };

    for (const [bundler, hook] of Object.entries(hooks)) {
      for (const hotReload of ['none', 'obsidian-cli']) {
        const caseDirectory = join(targetDirectory, `${bundler}-${hotReload}`);
        copyTemplates(makeAnswers({ bundler, hotReload, preset: 'standalone' }), caseDirectory, '1.0.0', null);
        const label = `${bundler} + ${hotReload}`;
        const hookScript = bundler === 'parcel' ? 'scripts/parcel.ts' : `scripts/${bundler}.config.ts`;
        expect(readFileSync(join(caseDirectory, hookScript), 'utf-8'), label).toMatch(hook);
        expect(readFileSync(join(caseDirectory, 'scripts/build.ts'), 'utf-8'), label).not.toContain('OBSIDIAN_CONFIG_FOLDER');
        const copyScript = readFileSync(join(caseDirectory, 'scripts/copy-to-obsidian-plugins-folder.ts'), 'utf-8');
        expect(copyScript, label).toContain('cpSync(distFolder, pluginFolder, { recursive: true })');
        expect(copyScript.includes('obsidian plugin:reload'), label).toBe(hotReload === 'obsidian-cli');
      }
    }
  });

  it('creates version.ts script', () => {
    copyTemplates(makeAnswers(), targetDirectory, '1.0.0', null);
    expect(existsSync(join(targetDirectory, 'scripts/version.ts'))).toBe(true);
  });

  it('creates format scripts for prettier', () => {
    copyTemplates(makeAnswers({ formatter: 'prettier' }), targetDirectory, '1.0.0', null);
    const format = readFileSync(join(targetDirectory, 'scripts/format.ts'), 'utf-8');
    expect(format).toContain('prettier --write');
    const formatCheck = readFileSync(join(targetDirectory, 'scripts/format-check.ts'), 'utf-8');
    expect(formatCheck).toContain('prettier --check');
  });

  it('creates format scripts for dprint', () => {
    copyTemplates(makeAnswers({ formatter: 'dprint' }), targetDirectory, '1.0.0', null);
    const format = readFileSync(join(targetDirectory, 'scripts/format.ts'), 'utf-8');
    expect(format).toContain('dprint fmt');
    const formatCheck = readFileSync(join(targetDirectory, 'scripts/format-check.ts'), 'utf-8');
    expect(formatCheck).toContain('dprint check');
  });

  it('creates format scripts for biome', () => {
    copyTemplates(makeAnswers({ formatter: 'biome' }), targetDirectory, '1.0.0', null);
    const format = readFileSync(join(targetDirectory, 'scripts/format.ts'), 'utf-8');
    expect(format).toContain('biome format --write');
    const formatCheck = readFileSync(join(targetDirectory, 'scripts/format-check.ts'), 'utf-8');
    expect(formatCheck).toContain('biome format');
  });

  it('runs the chosen formatter on every preset, not just standalone', () => {
    // The three tests above all run on the default `standalone` preset, which is why the framework
    // Presets could import the dprint runner whatever was chosen -- and install prettier or biome without
    // Ever invoking them, while dprint was not even a dependency.
    const standaloneCommands = new Map([
      ['biome', 'biome format'],
      ['dprint', 'dprint'],
      ['prettier', 'prettier']
    ]);
    // The framework presets run each formatter through its toolkit runner.
    const frameworkCommands = new Map([
      ['biome', 'formatters/biome'],
      ['dprint', 'formatters/dprint'],
      ['prettier', 'formatters/prettier']
    ]);

    for (const preset of ['standalone', 'all-in-one', 'demo']) {
      const expectedCommands = preset === 'standalone' ? standaloneCommands : frameworkCommands;
      for (const [formatter, expectedCommand] of expectedCommands) {
        rmSync(targetDirectory, { force: true, recursive: true });
        copyTemplates(makeAnswers({ formatter, preset }), targetDirectory, '1.0.0', null);
        const label = `${preset}/${formatter}`;

        for (const scriptFile of ['scripts/format.ts', 'scripts/format-check.ts']) {
          const script = readFileSync(join(targetDirectory, scriptFile), 'utf-8');
          expect(script, `${label} ${scriptFile}`).toContain(expectedCommand);
          for (const [otherFormatter, otherCommand] of expectedCommands) {
            if (otherFormatter !== formatter) {
              expect(script, `${label} ${scriptFile} must not run ${otherFormatter}`).not.toContain(otherCommand);
            }
          }
        }
      }
    }
  });

  it('emits dprint.json wherever the dprint runner is what actually runs', () => {
    // Without it the toolkit runner silently falls back to the copy bundled in the library,
    // Which carries none of this project's own excludes -- notably `demo-vault`.
    for (const preset of ['standalone', 'all-in-one', 'demo']) {
      rmSync(targetDirectory, { force: true, recursive: true });
      copyTemplates(makeAnswers({ formatter: 'dprint', preset }), targetDirectory, '1.0.0', null);
      expect(existsSync(join(targetDirectory, 'dprint.json')), preset).toBe(true);
    }
  });

  it('keeps dprint from rewriting the double-quoted JSX attributes the shared ESLint config requires', () => {
    // `quoteStyle: alwaysSingle` reaches JSX attributes too, so dprint rewrote the samples' `type="button"`
    // To `type='button'`, while `@stylistic/jsx-quotes` in the shared config demands the double quotes back.
    // `standalone` inlines the option. The framework presets extend the toolkit's config, which sets it from
    // 2.1.0, so they must not restate it and stay byte for byte the real plugins' file.
    for (const preset of ['standalone', 'all-in-one', 'demo']) {
      for (const uiFramework of ['none', 'react', 'preact', 'solid', 'svelte']) {
        if (preset === 'demo' && uiFramework !== 'none') {
          continue;
        }
        rmSync(targetDirectory, { force: true, recursive: true });
        copyTemplates(makeAnswers({ formatter: 'dprint', preset, uiFramework }), targetDirectory, '1.0.0', null);
        const config = JSON.parse(readFileSync(join(targetDirectory, 'dprint.json'), 'utf-8')) as DprintConfig;
        const expected = preset === 'standalone' ? 'preferDouble' : undefined;
        expect(config.typescript?.['jsx.quoteStyle'], `${preset}/${uiFramework}`).toBe(expected);
      }
    }
  });

  // Eight renders, each with a real dprint run: well past the 5 s default on a loaded machine.
  const DPRINT_CHECK_TIMEOUT_IN_MILLISECONDS = 120_000;

  it('emits files that already pass dprint check', { timeout: DPRINT_CHECK_TIMEOUT_IN_MILLISECONDS }, () => {
    // A `--yes` project is never formatted, and dprint is not in `needsInitialFormat`, so the templates themselves
    // Have to be in dprint's style. Four escaped: the typesafe-i18n test without its final newline, the docs-showcase
    // Exclude pushing biome.jsonc's `includes` past the line width, the demo plugin test's `expect(await ...)`, and a
    // Two-object call in the wasm and CSS module tests.
    const dprintBin = join(process.cwd(), 'node_modules/dprint/bin.cjs');
    // Every run starts from an empty plugin cache, as a CI runner does. dprint then prints a `Compiling <plugin.wasm>`
    // Line per plugin to stderr: progress, not a finding. Its findings go to stdout. Judging the combined output on a
    // Warm local cache is how this test passed here and failed on every cold-cache `Sync Upstreams` run.
    const dprintCacheDirectory = mkdtempSync(join(tmpdir(), 'dprint-cache-'));
    const cases: Partial<Answers>[] = [];
    for (const preset of ['standalone', 'all-in-one', 'demo', 'docs-showcase']) {
      cases.push(
        { internationalization: 'typesafe-i18n', linter: 'eslint', preset, styling: 'css-modules', testRunner: 'vitest', wasmSupport: 'wasm' },
        { internationalization: 'i18next', linter: 'biome', preset, testRunner: 'jest' }
      );
    }
    for (const overrides of cases) {
      rmSync(targetDirectory, { force: true, recursive: true });
      copyTemplates(makeAnswers({ ...overrides, formatter: 'dprint' }), targetDirectory, '1.0.0', null);
      // The framework presets' dprint.json extends the toolkit's copy under `node_modules`.
      symlinkSync(join(process.cwd(), 'node_modules'), join(targetDirectory, 'node_modules'), 'junction');
      const result = spawnSync(process.execPath, [dprintBin, 'check', '--config', 'dprint.json'], {
        cwd: targetDirectory,
        encoding: 'utf-8',
        env: { ...process.env, DPRINT_CACHE_DIR: dprintCacheDirectory }
      });
      const label = JSON.stringify(overrides);
      const stderrWithoutProgress = result.stderr.split(/\r?\n/).filter((line) => line !== '' && !line.startsWith('Compiling ')).join('\n');
      expect(result.stdout, label).toBe('');
      expect(stderrWithoutProgress, label).toBe('');
      expect(result.status, label).toBe(0);
      rmSync(join(targetDirectory, 'node_modules'), { force: true });
    }
    rmSync(dprintCacheDirectory, { force: true, recursive: true });
  });

  it('formats staged files with biome when biome is the formatter but not the linter', () => {
    copyTemplates(makeAnswers({ commitLinting: 'conventional-commits', formatter: 'biome', linter: 'eslint' }), targetDirectory, '1.0.0', null);
    const config = readFileSync(join(targetDirectory, 'scripts/nano-staged-config.ts'), 'utf-8');
    expect(config).toContain('biome format --write');
  });

  it('does not stage biome twice when biome is both formatter and linter', () => {
    copyTemplates(makeAnswers({ commitLinting: 'conventional-commits', formatter: 'biome', linter: 'biome' }), targetDirectory, '1.0.0', null);
    const config = readFileSync(join(targetDirectory, 'scripts/nano-staged-config.ts'), 'utf-8');
    // `biome check --write` already formats.
    expect(config).toContain('biome check --write');
    expect(config).not.toContain('biome format --write');
  });

  it('keeps the two biome options apart when only one of them was chosen', () => {
    // `biome` answers both `linter` and `formatter`, and partial names are one flat namespace, so
    // Choosing it as the formatter used to pull the biome LINTER partials in as well: `scripts/lint.ts`
    // Came out as the eslint script with the biome one concatenated onto it, which does not compile.
    copyTemplates(makeAnswers({ formatter: 'biome', linter: 'eslint' }), targetDirectory, '1.0.0', null);
    for (const scriptFile of ['scripts/lint.ts', 'scripts/lint-fix.ts']) {
      const script = readFileSync(join(targetDirectory, scriptFile), 'utf-8');
      expect(script, scriptFile).toContain('eslint');
      expect(script, scriptFile).not.toContain('biome');
    }

    rmSync(targetDirectory, { force: true, recursive: true });
    copyTemplates(makeAnswers({ formatter: 'prettier', gitHubActions: 'ci', linter: 'biome' }), targetDirectory, '1.0.0', null);
    const format = readFileSync(join(targetDirectory, 'scripts/format.ts'), 'utf-8');
    expect(format).toContain('prettier');
    expect(format).not.toContain('biome');
    // The same collision doubled the lint step in the workflow.
    const ci = readFileSync(join(targetDirectory, '.github/workflows/ci.yml'), 'utf-8');
    expect([...ci.matchAll(/npm run lint$/gm)]).toHaveLength(1);
  });

  it('creates test scripts for vitest', () => {
    copyTemplates(makeAnswers({ testRunner: 'vitest' }), targetDirectory, '1.0.0', null);
    const test = readFileSync(join(targetDirectory, 'scripts/test.ts'), 'utf-8');
    expect(test).toContain('vitest run');
    const testWatch = readFileSync(join(targetDirectory, 'scripts/test-watch.ts'), 'utf-8');
    expect(testWatch).toContain('vitest');
  });

  it('creates test scripts for jest', () => {
    copyTemplates(makeAnswers({ testRunner: 'jest' }), targetDirectory, '1.0.0', null);
    const test = readFileSync(join(targetDirectory, 'scripts/test.ts'), 'utf-8');
    expect(test).toContain('jest');
    const testWatch = readFileSync(join(targetDirectory, 'scripts/test-watch.ts'), 'utf-8');
    expect(testWatch).toContain('jest --watch');
  });

  // Both halves of what makes a generated jest project able to run its tests at all. Without the explicit
  // `rootDir`, ts-jest — which compiles WITH emit despite the tsconfig's `noEmit` — fails every suite with
  // TS5011. Without `useESM` + `extensionsToTreatAsEsm` + the Node flag, jest cannot load the ESM output
  // Ts-jest produces for a `"type": "module"` project. Either half missing means zero tests run, while
  // The exit code stays green.
  it('configures jest to run the emitted ESM suite', () => {
    copyTemplates(makeAnswers({ testRunner: 'jest' }), targetDirectory, '1.0.0', null);
    const jestConfig = readFileSync(join(targetDirectory, 'jest.config.ts'), 'utf-8');
    expect(jestConfig).toContain('extensionsToTreatAsEsm');
    expect(jestConfig).toContain('rootDir: \'.\'');
    expect(jestConfig).toContain('useESM: true');
    // The explicit transform replaced `preset: 'ts-jest'`, which had nowhere to carry the options above.
    // Matched as a top-level key, not as a substring: the comment explaining the swap says
    // `preset: 'ts-jest'` verbatim.
    expect(jestConfig).toMatch(/^ {2}transform: \{$/mu);
    expect(jestConfig).not.toMatch(/^ {2}preset:/mu);

    for (const scriptName of ['scripts/test.ts', 'scripts/test-watch.ts']) {
      const script = readFileSync(join(targetDirectory, scriptName), 'utf-8');
      expect(script, scriptName).toContain('--experimental-vm-modules');
    }
  });

  // The `obsidian` npm package is types-only -- `"main": ""` and a tarball of `.d.ts` files -- so nothing
  // Resolves it at runtime. All three pieces are load-bearing for jest: the mapper (there is no module for
  // A `jest.mock('obsidian')` to stand in for), the setup files (the prototype extensions and globals
  // Obsidian installs), and jsdom (that setup writes to `Document`, `Element` and `window`). Miss one and
  // The sample test cannot even load the plugin it is testing.
  // The framework presets get all three from `defineObsidianPluginJestConfig`; standalone declares them itself.
  it('points jest at the obsidian mocks', () => {
    copyTemplates(makeAnswers({ preset: 'standalone', testRunner: 'jest' }), targetDirectory, '1.0.0', null);
    const jestConfig = readFileSync(join(targetDirectory, 'jest.config.ts'), 'utf-8');
    expect(jestConfig).toContain('\'^obsidian$\': \'obsidian-test-mocks/obsidian\'');
    expect(jestConfig).toContain('obsidian-test-mocks/jest-setup');
    expect(jestConfig).toContain('testEnvironment: \'jsdom\'');

    for (const preset of ['all-in-one', 'demo']) {
      rmSync(targetDirectory, { force: true, recursive: true });
      copyTemplates(makeAnswers({ preset, testRunner: 'jest' }), targetDirectory, '1.0.0', null);
      expect(readFileSync(join(targetDirectory, 'jest.config.ts'), 'utf-8'), preset).toContain('export default defineObsidianPluginJestConfig({');
    }
  });

  // The framework presets get their alias from `defineObsidianPluginVitestConfig`; standalone has no such
  // Config, so it declares both halves itself. Both ARE needed: `vitest-setup` only calls
  // `vi.mock('obsidian')`, and vite has to resolve the specifier before that mock is ever consulted.
  it('points the standalone vitest config at the obsidian mocks', () => {
    copyTemplates(makeAnswers({ preset: 'standalone', testRunner: 'vitest' }), targetDirectory, '1.0.0', null);
    const vitestConfig = readFileSync(join(targetDirectory, 'vitest.config.ts'), 'utf-8');
    // The array form, anchored: the config also carries RegExp aliases for `.wasm`, and vite takes one
    // Alias form or the other for the whole list.
    expect(vitestConfig).toContain('{ find: /^obsidian$/u, replacement: \'obsidian-test-mocks/obsidian\' }');
    expect(vitestConfig).toContain('obsidian-test-mocks/vitest-setup');
    expect(vitestConfig).toContain('environment: \'jsdom\'');
  });

  // A code block language is global to the vault and takes one processor, so a fixed one clashed between any two
  // Generated plugins.
  it('names the sample code block after the plugin, in the plugin and in its test', () => {
    const cases = [
      ['My Tool', 'my-tool-code-block'],
      ['CodeScript Toolkit', 'codescript-toolkit-code-block'],
      ['C++ Runner (beta)', 'c-runner-beta-code-block'],
      ['(+)', 'my-id-code-block']
    ] as const;
    for (const testRunner of ['jest', 'vitest']) {
      for (const [pluginName, language] of cases) {
        copyTemplates({ ...makeAnswers({ preset: 'demo', testRunner }), pluginId: 'my-id', pluginName }, targetDirectory, '1.0.0', null);
        expect(readFileSync(join(targetDirectory, 'src/plugin.ts'), 'utf-8'), pluginName).toContain(`registerMarkdownCodeBlockProcessor('${language}', `);
        expect(readFileSync(join(targetDirectory, 'src/plugin.test.ts'), 'utf-8'), pluginName).toContain(`markdownCodeBlockProcessors__.get('${language}')`);
      }
    }
  });

  // Compiling a single-file component needs a plugin that is a dependency only of the chosen bundler, so
  // Both runners alias `.svelte` / `.vue` to a stub instead. Not optional on `preset: demo`, whose
  // `plugin.ts` imports the svelte view unconditionally -- without the stub it cannot be imported at all.
  it('stubs single-file components for both runners', () => {
    for (const testRunner of ['jest', 'vitest']) {
      copyTemplates(makeAnswers({ preset: 'demo', testRunner }), targetDirectory, '1.0.0', null);
      const stub = readFileSync(join(targetDirectory, 'scripts/framework-component-stub.ts'), 'utf-8');
      expect(stub, testRunner).toContain('export default function frameworkComponentStub');
      const configPath = testRunner === 'jest' ? 'jest.config.ts' : 'scripts/vitest-config.ts';
      expect(readFileSync(join(targetDirectory, configPath), 'utf-8'), testRunner).toContain('framework-component-stub.ts');
    }

    // Jest needs the whole `svelte` package stubbed as well, not only the component: svelte reaches its
    // Own runtime through Node subpath imports and jest's ESM resolver hands back the types entry for
    // Those, so every suite that loads it dies on a missing `COMMENT_NODE` export. Vitest resolves them.
    copyTemplates(makeAnswers({ preset: 'demo', testRunner: 'jest' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'jest.config.ts'), 'utf-8')).toContain('\'^svelte$\'');
  });

  // The stub throws, so a unit test cannot get past a Svelte or Vue view's `mount`, and the framework project's own
  // 100% `test:coverage` gate would fail on the two views. Both runners leave them out, each with its reason.
  it('leaves the single-file component views out of coverage under both runners', () => {
    for (const preset of ['all-in-one', 'demo']) {
      for (const uiFramework of ['svelte', 'vue']) {
        const view = `src/views/sample-${uiFramework}-view`;
        copyTemplates(makeAnswers({ preset, testRunner: 'vitest', uiFramework }), targetDirectory, '1.0.0', null);
        const vitestConfig = readFileSync(join(targetDirectory, 'scripts/vitest-config.ts'), 'utf-8');
        expect(vitestConfig, `${preset} ${uiFramework}`).toContain(`      '${view}.ts'`);
        // One call for every entry: two in a row fail the shared config's `unicorn/prefer-single-call`.
        expect(vitestConfig.split('context.coverageExclude.push(').length - 1, `${preset} ${uiFramework}`).toBe(1);
        copyTemplates(makeAnswers({ preset, testRunner: 'jest', uiFramework }), targetDirectory, '1.0.0', null);
        const jestConfig = readFileSync(join(targetDirectory, 'jest.config.ts'), 'utf-8');
        expect(jestConfig, `${preset} ${uiFramework}`).toContain(String.raw`'<rootDir>/${view}\\.ts$'`);
        // The option replaces jest's default, so the default is restated.
        expect(jestConfig, `${preset} ${uiFramework}`).toContain('coveragePathIgnorePatterns: [\n    \'/node_modules/\',\n');
      }
    }

    copyTemplates(makeAnswers({ preset: 'all-in-one', testRunner: 'jest' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'jest.config.ts'), 'utf-8')).not.toContain('coveragePathIgnorePatterns');
  });

  // Solid compiles its JSX with `babel-preset-solid`, so its `tsconfig.json` says `jsx: 'preserve'` --
  // Which neither unit runner can consume. ts-jest emits the JSX untouched ("Unexpected token '<'") and
  // Vite refuses to parse it at all. Both get the automatic runtime from `solid-js/h`, the entry point
  // That publishes a `jsx-runtime`; plain `solid-js` does not.
  it('gives both runners a JSX runtime for the solid answer, and only for it', () => {
    copyTemplates(makeAnswers({ preset: 'all-in-one', testRunner: 'jest', uiFramework: 'solid' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'jest.config.ts'), 'utf-8')).toContain('jsxImportSource: \'solid-js/h\'');

    copyTemplates(makeAnswers({ preset: 'all-in-one', testRunner: 'vitest', uiFramework: 'solid' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'scripts/vitest-config.ts'), 'utf-8')).toContain('importSource: \'solid-js/h\'');

    copyTemplates(makeAnswers({ preset: 'standalone', testRunner: 'vitest', uiFramework: 'solid' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'vitest.config.ts'), 'utf-8')).toContain('importSource: \'solid-js/h\'');

    // Wrong for every other framework's runtime, so it must not leak into them.
    copyTemplates(makeAnswers({ preset: 'all-in-one', testRunner: 'jest', uiFramework: 'react' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'jest.config.ts'), 'utf-8')).not.toContain('solid-js');
  });

  // Webpack's ts-loader leaves Solid's JSX preserved and rewrites the view's `.tsx` import to `.jsx`, so
  // Every webpack + solid build failed to resolve it -- and, resolved, could not have parsed it. A babel
  // Pass after ts-loader compiles the JSX, and `extensionAlias` maps the `.jsx` name back.
  it('compiles Solid JSX on webpack, and adds babel for no other framework', () => {
    for (const preset of ['standalone']) {
      copyTemplates(makeAnswers({ bundler: 'webpack', preset, uiFramework: 'solid' }), targetDirectory, '1.0.0', null);
      const config = readFileSync(join(targetDirectory, 'scripts/webpack.config.ts'), 'utf-8');
      expect(config, preset).toContain('loader: \'babel-loader\'');
      expect(config, preset).toContain('enforce: \'post\'');
      expect(config, preset).toContain('presets: [\'babel-preset-solid\']');
      expect(config, preset).toContain('\'.jsx\': [\'.tsx\', \'.jsx\']');
      const package_ = JSON.parse(readFileSync(join(targetDirectory, 'package.json'), 'utf-8')) as ParsedPackageJson;
      const devDependencies = Object.keys(package_.devDependencies ?? {});
      expect(devDependencies, preset).toEqual(expect.arrayContaining(['@babel/core', 'babel-loader', 'babel-preset-solid']));
    }

    copyTemplates(makeAnswers({ bundler: 'webpack', preset: 'standalone', uiFramework: 'react' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'scripts/webpack.config.ts'), 'utf-8')).not.toContain('babel-loader');
  });

  // `target: 'node'` alone resolves the `node` export condition, which is Solid's and Svelte's SERVER
  // Build: a view whose `render` / `mount` never mounts anything, behind a green build. Obsidian runs a
  // Plugin in its renderer, which is why esbuild and rollup already ask for `browser`.
  it('resolves the browser export condition on webpack', () => {
    copyTemplates(makeAnswers({ bundler: 'webpack' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'scripts/webpack.config.ts'), 'utf-8')).toContain('conditionNames: [\'browser\', \'...\']');
  });

  // Parcel's `node` context did both halves of the webpack defect and one more: it resolved the `node`
  // Condition, and it bundled no package at all, so `main.js` required `svelte` / `solid-js` from a folder
  // No installed plugin has. `electron-renderer` is both a browser and a node context to Parcel.
  it('bundles every dependency and resolves the browser export condition on parcel', () => {
    copyTemplates(makeAnswers({ bundler: 'parcel' }), targetDirectory, '1.0.0', null);
    const package_ = JSON.parse(readFileSync(join(targetDirectory, 'package.json'), 'utf-8')) as ParcelPackageJson;
    expect(package_.targets?.obsidianPlugin?.context).toBe('electron-renderer');
    expect(package_.targets?.obsidianPlugin?.includeNodeModules).toBe(true);
    expect(package_['@parcel/resolver-default']?.packageExports).toBe(true);
  });

  // Parcel compiles JSX for a React-style runtime, and `solid-js/jsx-runtime` exports none. The build was
  // Green only while `solid-js` stayed external and nothing resolved the import at all.
  it('compiles Solid JSX on parcel through babel-preset-solid, and adds babel for no other framework', () => {
    copyTemplates(makeAnswers({ bundler: 'parcel', preset: 'standalone', uiFramework: 'solid' }), targetDirectory, '1.0.0', null);
    expect(JSON.parse(readFileSync(join(targetDirectory, 'babel.config.json'), 'utf-8'))).toEqual({ presets: ['babel-preset-solid'] });
    const package_ = JSON.parse(readFileSync(join(targetDirectory, 'package.json'), 'utf-8')) as ParsedPackageJson;
    expect(Object.keys(package_.devDependencies ?? {})).toContain('babel-preset-solid');

    const reactDirectory = mkdtempSync(join(tmpdir(), 'cop-parcel-react-'));
    try {
      copyTemplates(makeAnswers({ bundler: 'parcel', preset: 'standalone', uiFramework: 'react' }), reactDirectory, '1.0.0', null);
      expect(existsSync(join(reactDirectory, 'babel.config.json'))).toBe(false);
    } finally {
      rmSync(reactDirectory, { force: true, recursive: true });
    }
  });

  // The point of the whole exercise. A sample test that imports nothing passes on every combination while
  // Proving nothing, which is what hid the missing `obsidian` runtime for as long as it did. Importing the
  // Plugin under test is what gives the gate tier's non-zero collected-test count something to mean.
  it('emits a sample test that imports the plugin under test', () => {
    for (const preset of ['standalone', 'all-in-one', 'demo']) {
      for (const testRunner of ['jest', 'vitest']) {
        copyTemplates(makeAnswers({ preset, testRunner }), targetDirectory, '1.0.0', null);
        const sample = readFileSync(join(targetDirectory, 'src/plugin.test.ts'), 'utf-8');
        const label = `${preset} + ${testRunner}`;
        expect(sample, label).toContain('from \'./plugin.ts\'');
        expect(sample, label).toContain('from \'obsidian\'');
      }
    }
  });

  it('creates spellcheck script for cspell', () => {
    copyTemplates(makeAnswers({ spellChecker: 'cspell' }), targetDirectory, '1.0.0', null);
    const spellcheck = readFileSync(join(targetDirectory, 'scripts/spellcheck.ts'), 'utf-8');
    expect(spellcheck).toContain('cspell');
  });

  it('lists each cspell identity word once, whoever the author is', () => {
    for (const authorGitHubName of ['mnaoumov', 'MNaoumov', 'testuser']) {
      copyTemplates(makeAnswers({ authorGitHubName, spellChecker: 'cspell' }), targetDirectory, '1.0.0', null);
      const { words } = JSON.parse(readFileSync(join(targetDirectory, 'cspell.json'), 'utf-8')) as CspellConfig;
      const lowered = words.map((word) => word.toLowerCase());
      expect(new Set(lowered).size, authorGitHubName).toBe(lowered.length);
      expect(lowered, authorGitHubName).toContain(authorGitHubName.toLowerCase());
      expect(lowered, authorGitHubName).toContain('mnaoumov');
    }
  });

  // `LICENSE` and the README's `## License` line carry the author's name. A surname no dictionary knows failed the
  // First commit's spellcheck until its words were listed.
  it('lists the words of the author name in cspell, once each', () => {
    copyTemplates(
      makeAnswers({ authorGitHubName: 'naumov', authorName: 'Michael Naumov-O\'Brien Li', spellChecker: 'cspell' }),
      targetDirectory,
      '1.0.0',
      null
    );
    const { words } = JSON.parse(readFileSync(join(targetDirectory, 'cspell.json'), 'utf-8')) as CspellConfig;
    const lowered = words.map((word) => word.toLowerCase());
    expect(new Set(lowered).size).toBe(lowered.length);
    expect(words).toContain('Michael');
    expect(words).toContain('O\'Brien');
    expect(lowered).toContain('naumov');
    // Shorter than cspell's default minWordLength, so cspell never checks it.
    expect(words).not.toContain('Li');
  });

  // The coined words of this test and the next, which this repository's own spellcheck must not learn:
  // cspell:ignore Zettelkastenish zettel vorbixq zettelq vorbix Xifyer Qwxtable
  it('lists the words of the plugin name, the plugin id and the funding handle in cspell, in lower case and once each', () => {
    copyTemplates(
      makeAnswers({
        fundingPlatform: 'ko-fi',
        fundingUsername: 'vorbixq',
        pluginId: 'my-codescript-zettel',
        pluginName: 'My CodeScript Zettelkastenish',
        spellChecker: 'cspell'
      }),
      targetDirectory,
      '1.0.0',
      null
    );
    const { words } = JSON.parse(readFileSync(join(targetDirectory, 'cspell.json'), 'utf-8')) as CspellConfig;
    for (const word of ['codescript', 'zettelkastenish', 'zettel', 'vorbixq']) {
      expect(words.filter((other) => other.toLowerCase() === word), word).toStrictEqual([word]);
    }
    expect(words).not.toContain('my');
  });

  // Every tier's fixture is named `My Tool`, two dictionary words, so none of them sees a coined id or name. These hold an
  // Inner capital and a digit, the two places where cspell splits a word.
  it.each(['standalone', 'all-in-one', 'demo'])('emits a project on %s that passes its own spellcheck with a coined plugin id and name', {
    timeout: DPRINT_CHECK_TIMEOUT_IN_MILLISECONDS
  }, (preset) => {
    copyTemplates(
      makeAnswers({
        ...PLUGIN_SHAPED_ANSWERS,
        fundingPlatform: 'ko-fi',
        fundingUsername: 'vorbixq',
        internationalization: 'i18next',
        pluginId: 'codescript-zettelq2vorbix',
        pluginName: 'CodeScript LaTeXifyer Qwxtable2',
        preset
      }),
      targetDirectory,
      '1.0.0',
      null
    );
    expect(readFileSync(join(targetDirectory, '.github/FUNDING.yml'), 'utf-8')).toContain('vorbixq');

    const cspellBin = join(process.cwd(), 'node_modules/cspell/bin.mjs');
    const spellcheck = spawnSync(process.execPath, [cspellBin, '--no-progress', '--no-summary', '--dot', '**'], {
      cwd: targetDirectory,
      encoding: 'utf-8'
    });
    expect(`${spellcheck.stdout}${spellcheck.stderr}`).toBe('');
    expect(spellcheck.status).toBe(0);
  });

  // The class names join the id's one-letter parts into one run of capitals, `QXZWToolSettingTab`, which cspell reads as
  // `QXZW` and `Tool`. It strips a suffix such as `s` from a run by itself.
  // cspell:ignore qxzw wtool
  it.each([
    { expectedRun: 'qxzw', pluginId: 'q-x-z-w-tool' },
    { expectedRun: 'qxzw', pluginId: 'q-x-z-w' },
    { expectedRun: 'qxzw', pluginId: 'q-x-z-w-2nd-tool' },
    { expectedRun: 'qxzw', pluginId: 'q-x-z-ws-tool' },
    { expectedRun: null, pluginId: 'q-x-z-wtool' }
  ])('emits a project that passes its own spellcheck with the one-letter id parts of $pluginId', {
    timeout: DPRINT_CHECK_TIMEOUT_IN_MILLISECONDS
  }, ({ expectedRun, pluginId }) => {
    copyTemplates(
      makeAnswers({ ...PLUGIN_SHAPED_ANSWERS, pluginId, pluginName: 'My Tool', preset: 'standalone' }),
      targetDirectory,
      '1.0.0',
      null
    );
    const cspellBin = join(process.cwd(), 'node_modules/cspell/bin.mjs');
    const spellcheck = spawnSync(process.execPath, [cspellBin, '--no-progress', '--no-summary', '--dot', '**'], {
      cwd: targetDirectory,
      encoding: 'utf-8'
    });
    expect(`${spellcheck.stdout}${spellcheck.stderr}`).toBe('');
    expect(spellcheck.status).toBe(0);

    const { words } = JSON.parse(readFileSync(join(targetDirectory, 'cspell.json'), 'utf-8')) as CspellConfig;
    expect(words.filter((word) => word.startsWith('qx'))).toStrictEqual(expectedRun === null ? [] : [expectedRun]);
  });

  it('writes a plugin name word that the static cspell list already holds only once', () => {
    copyTemplates(
      makeAnswers({ pluginId: 'wikilinks-helper', pluginName: 'Wikilinks Invocables', spellChecker: 'cspell' }),
      targetDirectory,
      '1.0.0',
      null
    );
    const { words } = JSON.parse(readFileSync(join(targetDirectory, 'cspell.json'), 'utf-8')) as CspellConfig;
    const lowered = words.map((word) => word.toLowerCase());
    expect(new Set(lowered).size).toBe(lowered.length);
    expect(lowered).toContain('wikilinks');
    expect(lowered).toContain('invocables');
  });

  // The coverage report is written after the gate's spellcheck, so neither the gate nor CI ever sees it.
  it('keeps the coverage report out of git and out of cspell', () => {
    copyTemplates(makeAnswers({ spellChecker: 'cspell', testRunner: 'vitest' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, '.gitignore'), 'utf-8').split('\n')).toContain('coverage');
    const { ignorePaths } = JSON.parse(readFileSync(join(targetDirectory, 'cspell.json'), 'utf-8')) as CspellConfig;
    expect(ignorePaths).toContain('coverage');
    // The pre-commit hook hands cspell the staged dotfiles, which `spellcheck` skips. This one holds file hashes and paths.
    expect(ignorePaths).toContain('.create-obsidian-plugin.json');
  });

  // Parcel writes its cache into the project on every build, on every preset, and the pre-commit hook's cspell then
  // Read the staged cache files. `demo` is left out because it pins `esbuild`.
  it('keeps the parcel cache out of git on every preset that builds with parcel', () => {
    for (const preset of ['standalone', 'all-in-one', 'docs-showcase'] as const) {
      copyTemplates(makeAnswers({ bundler: 'parcel', preset }), targetDirectory, '1.0.0', null);
      expect(readFileSync(join(targetDirectory, '.gitignore'), 'utf-8').split('\n'), preset).toContain('.parcel-cache');
    }
    // The hook also hands cspell `.depcheckrc.json`, whose parcel reasons name `.parcelrc`.
    copyTemplates(makeAnswers({ bundler: 'parcel', spellChecker: 'cspell' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, '.depcheckrc.json'), 'utf-8')).toContain('.parcelrc');
    const { words } = JSON.parse(readFileSync(join(targetDirectory, 'cspell.json'), 'utf-8')) as CspellConfig;
    expect(words).toContain('parcelrc');
    copyTemplates(makeAnswers({ bundler: 'esbuild' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, '.gitignore'), 'utf-8')).not.toContain('.parcel-cache');
  });

  // The pnpm 12 CLI reads neither `overrides` nor `resolutions` from package.json, and a parcel build fails without the
  // `@lezer/lr` one. The settings that were in the file before have to survive beside the map.
  it.each(['standalone', 'all-in-one', 'demo'])('restates the overrides of %s in pnpm-workspace.yaml', (preset) => {
    const answers = makeAnswers({ bundler: 'parcel', preset, testRunner: 'jest' });
    copyTemplates(answers, targetDirectory, '1.0.0', null);
    const workspace = parseYaml(readFileSync(join(targetDirectory, 'pnpm-workspace.yaml'), 'utf-8')) as Record<string, Record<string, unknown>>;
    expect(workspace['overrides']).toStrictEqual(buildPnpmOverrides(buildTemplate(answers).dependencies));
    expect(workspace['overrides']).toHaveProperty(['minimatch@^10.2.2']);
    expect(workspace['allowBuilds']).toHaveProperty(['esbuild'], true);
  });

  // `gate()` and `version` spellcheck `pinned-versions.json`, so one unknown word in a pin's reason leaves a fresh
  // Project red. Each pin reaches only the projects that carry its package, so every pin is spellchecked here at once.
  it('knows every word of every pin reason that pinned-versions.json can carry', () => {
    copyTemplates(makeAnswers({ preset: 'all-in-one', spellChecker: 'cspell' }), targetDirectory, '1.0.0', null);
    const packageNames = new Set([
      ...Object.keys(PINNED_VERSIONS),
      ...Object.values({ ...ADVISORY_OVERRIDES, ...REGRESSION_OVERRIDES }).flatMap((transitiveOverride) => transitiveOverride.requires),
      ...Object.keys(PEER_OVERRIDES),
      ...Object.values(PEER_OVERRIDES).flatMap((peerOverride) => peerOverride.requires)
    ]);
    const dependencies = [...packageNames].map((packageName) => new Dependency(packageName));
    // Together every check can run. Alone, a pin whose check reads another package emits its `manualCheck` instead.
    const files = [{ dependencies, path: 'pinned-versions.json' }, ...dependencies.map((dependency, index) => ({ dependencies: [dependency], path: `pinned-versions-${String(index)}.json` }))];
    for (const file of files) {
      writeFileSync(join(targetDirectory, file.path), buildPinnedVersionsJson(file.dependencies));
    }
    // The names of the overridden packages reach `pnpm-workspace.yaml` too, where cspell reads them as well.
    writeFileSync(join(targetDirectory, 'pnpm-overrides.yaml'), Object.keys(buildPnpmOverrides(dependencies)).map((packageName) => `'${packageName}': ''\n`).join(''));
    const cspellBin = join(process.cwd(), 'node_modules/cspell/bin.mjs');
    const result = spawnSync(process.execPath, [cspellBin, '--no-progress', '--no-summary', 'pnpm-overrides.yaml', ...files.map((file) => file.path)], {
      cwd: targetDirectory,
      encoding: 'utf-8'
    });
    expect(`${result.stdout}${result.stderr}`).toBe('');
    expect(result.status).toBe(0);
  });

  // A fresh `all-in-one` scaffold of Access Keys failed its own `lint:md` (command names split across code spans) and
  // `spellcheck` (the author's surname in LICENSE) before any code was written. This scaffolds a real plugin's answers,
  // With a two-word plugin name and an author whose surname no dictionary knows, and runs both tools with the emitted
  // Configs. `linkinator`, the other half of `lint:md`, needs the network and is left to the generated project.
  it('emits an all-in-one project whose markdown and spelling pass its own linters', { timeout: DPRINT_CHECK_TIMEOUT_IN_MILLISECONDS }, () => {
    copyTemplates(
      makeAnswers({
        ...PLUGIN_SHAPED_ANSWERS,
        authorGitHubName: 'mnaoumov',
        authorName: 'Michael Naumov',
        fundingUsername: 'mnaoumov',
        pluginDescription: 'Shows access keys for every clickable element.',
        pluginId: 'access-keys',
        pluginName: 'Access Keys',
        preset: 'all-in-one'
      }),
      targetDirectory,
      '1.0.0',
      null
    );

    const cspellBin = join(process.cwd(), 'node_modules/cspell/bin.mjs');
    const spellcheck = spawnSync(process.execPath, [cspellBin, '--no-progress', '--no-summary', '--dot', '**'], {
      cwd: targetDirectory,
      encoding: 'utf-8'
    });
    expect(`${spellcheck.stdout}${spellcheck.stderr}`).toBe('');
    expect(spellcheck.status).toBe(0);

    // The emitted `.markdownlint-cli2.mjs` loads the shared config from `node_modules`.
    symlinkSync(join(process.cwd(), 'node_modules'), join(targetDirectory, 'node_modules'), 'junction');
    const markdownlintBin = join(process.cwd(), 'node_modules/markdownlint-cli2/markdownlint-cli2-bin.mjs');
    const markdownlint = spawnSync(process.execPath, [markdownlintBin, '**/*.md', '#node_modules'], {
      cwd: targetDirectory,
      encoding: 'utf-8'
    });
    rmSync(join(targetDirectory, 'node_modules'), { force: true });
    expect(markdownlint.stderr).toBe('');
    expect(markdownlint.status).toBe(0);
  });

  it('creates markdownlint scripts', () => {
    copyTemplates(makeAnswers({ markdownLinter: 'markdownlint' }), targetDirectory, '1.0.0', null);
    const lintMd = readFileSync(join(targetDirectory, 'scripts/lint-md.ts'), 'utf-8');
    expect(lintMd).toContain('markdownlint-cli2 .');
    expect(lintMd).not.toContain('--fix');
    const lintMdFix = readFileSync(join(targetDirectory, 'scripts/lint-md-fix.ts'), 'utf-8');
    expect(lintMdFix).toContain('markdownlint-cli2 --fix');
  });

  it('includes .hotreload write in build script when hot-reload-plugin is selected', () => {
    copyTemplates(makeAnswers({ hotReload: 'hot-reload-plugin' }), targetDirectory, '1.0.0', null);
    const buildScript = readFileSync(join(targetDirectory, 'scripts/build.ts'), 'utf-8');
    expect(buildScript).toContain('.hotreload');
  });

  it('includes obsidian plugin:reload in build script when obsidian-cli is selected', () => {
    copyTemplates(makeAnswers({ hotReload: 'obsidian-cli' }), targetDirectory, '1.0.0', null);
    const buildScript = readFileSync(join(targetDirectory, 'scripts/build.ts'), 'utf-8');
    expect(buildScript).toContain('obsidian plugin:reload');
  });

  it('excludes reload from build script when hot reload is none', () => {
    copyTemplates(makeAnswers({ hotReload: 'none' }), targetDirectory, '1.0.0', null);
    const buildScript = readFileSync(join(targetDirectory, 'scripts/build.ts'), 'utf-8');
    expect(buildScript).not.toContain('.hotreload');
    expect(buildScript).not.toContain('plugin:reload');
  });

  it('creates ci.yml with eslint step when eslint is selected', () => {
    copyTemplates(makeAnswers({ gitHubActions: 'ci', linter: 'eslint' }), targetDirectory, '1.0.0', null);
    const ci = readFileSync(join(targetDirectory, '.github/workflows/ci.yml'), 'utf-8');
    expect(ci).toContain('npm run lint');
  });

  it('creates ci.yml with biome step when biome linter is selected', () => {
    copyTemplates(makeAnswers({ gitHubActions: 'ci', linter: 'biome' }), targetDirectory, '1.0.0', null);
    const ci = readFileSync(join(targetDirectory, '.github/workflows/ci.yml'), 'utf-8');
    expect(ci).toContain('npm run lint');
  });

  it('creates ci.yml with vitest step when vitest is selected', () => {
    copyTemplates(makeAnswers({ gitHubActions: 'ci', testRunner: 'vitest' }), targetDirectory, '1.0.0', null);
    const ci = readFileSync(join(targetDirectory, '.github/workflows/ci.yml'), 'utf-8');
    expect(ci).toContain('npm test');
  });

  // Without `.nvmrc` the toolkit's reusable workflows fall back to the latest LTS rather than the Node this repo uses.
  it('emits this repo\'s .nvmrc on every preset and points every CI workflow at it', () => {
    const ownNvmrc = readFileSync(join(import.meta.dirname, '..', '.nvmrc'), 'utf-8');
    for (const preset of ['standalone', 'all-in-one', 'demo'] as const) {
      copyTemplates(makeAnswers({ gitHubActions: 'ci-and-release', preset }), targetDirectory, '1.0.0', null);
      expect(readFileSync(join(targetDirectory, '.nvmrc'), 'utf-8')).toBe(ownNvmrc);
      const workflows = join(targetDirectory, '.github/workflows');
      for (const workflow of ['ci.yml', 'release.yml']) {
        const content = readFileSync(join(workflows, workflow), 'utf-8');
        expect(content).not.toMatch(/node-version:/u);
        if (preset === 'standalone') {
          expect(content).toContain('node-version-file: .nvmrc');
        }
      }
      rmSync(targetDirectory, { force: true, recursive: true });
    }
  });

  it('creates release.yml for ci-and-release', () => {
    copyTemplates(makeAnswers({ gitHubActions: 'ci-and-release' }), targetDirectory, '1.0.0', null);
    expect(existsSync(join(targetDirectory, '.github/workflows/release.yml'))).toBe(true);
  });

  // On the framework presets every workflow is a caller of obsidian-dev-toolkit's reusable one, which runs the gate,
  // Releases and attests. The attest workflow covers a release that a local `npm run release` published.
  it('calls obsidian-dev-toolkit\'s reusable workflows on the framework presets', () => {
    copyTemplates(makeAnswers({ gitHubActions: 'ci-and-release', packageManager: 'pnpm', preset: 'all-in-one' }), targetDirectory, '1.0.0', null);
    const workflows = join(targetDirectory, '.github/workflows');
    const ci = readFileSync(join(workflows, 'ci.yml'), 'utf-8');
    expect(ci).toContain('uses: mnaoumov/obsidian-dev-toolkit/.github/workflows/obsidian-plugin-ci.yml@');
    expect(ci).toContain('package-manager: pnpm');
    expect(ci).not.toContain('coverage-badge');
    const release = readFileSync(join(workflows, 'release.yml'), 'utf-8');
    expect(release).toContain('uses: mnaoumov/obsidian-dev-toolkit/.github/workflows/obsidian-plugin-release.yml@');
    // Dispatched only: on a tag push the `inputs` context is empty, so the boolean `dry-run` would get `''`, and the
    // Shared ESLint config's `no-dispatch-input-on-other-triggers` refuses it. A local `npm run release` publishes by
    // Itself, and the attest workflow covers that release.
    expect(release).not.toContain('  push:');
    expect(release).toContain('  workflow_dispatch:\n    inputs:\n      bump:');
    expect(release).toContain(['bump: $', '{{ inputs.bump }}'].join(''));
    expect(release).toContain(['dry-run: $', '{{ inputs.dry-run }}'].join(''));
    expect(existsSync(join(workflows, 'attest-release-assets.yml'))).toBe(true);
    const package_ = JSON.parse(readFileSync(join(targetDirectory, 'package.json'), 'utf-8')) as ParsedPackageJson;
    expect(package_.scripts['release']).toBe('node scripts/version.ts');
    expect(package_.scripts['release:ci']).toBe('node scripts/release-ci.ts');
    expect(package_.scripts['version']).toBeUndefined();
    expect(readFileSync(join(targetDirectory, 'scripts/release-ci.ts'), 'utf-8')).toContain('@mnaoumov/obsidian-dev-toolkit/release-ci-cli');
    rmSync(targetDirectory, { force: true, recursive: true });

    copyTemplates(makeAnswers({ gitHubActions: 'ci-and-release', preset: 'standalone' }), targetDirectory, '1.0.0', null);
    expect(existsSync(join(targetDirectory, 'scripts/release-ci.ts'))).toBe(false);
    rmSync(targetDirectory, { force: true, recursive: true });

    copyTemplates(makeAnswers({ gitHubActions: 'ci', preset: 'demo' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(workflows, 'attest-release-assets.yml'), 'utf-8')).toContain('uses: mnaoumov/obsidian-dev-toolkit/.github/workflows/obsidian-plugin-attest-release-assets.yml@');
  });

  // The `check-plugin` of obsidian-dev-toolkit fails a pin that is not the installed toolkit (`workflow-pin-version-mismatch`),
  // So every pin follows the version the emitted `package.json` asks for. A fixed 3.0.0 left new plugins on an old
  // Release workflow.
  it('pins obsidian-dev-toolkit\'s reusable workflows at the toolkit version package.json asks for', () => {
    const toolkit = '@mnaoumov/obsidian-dev-toolkit';
    const workflowPinRegex = /uses: mnaoumov\/obsidian-dev-toolkit\/\.github\/workflows\/[^@\s]+@(?<ref>\S+)/gu;
    const cases = [
      { answers: makeAnswers({ gitHubActions: 'ci-and-release', preset: 'all-in-one' }), workflows: ['ci.yml', 'release.yml', 'attest-release-assets.yml'] },
      { answers: makeAnswers({ gitHubActions: 'ci', preset: 'demo' }), workflows: ['ci.yml', 'attest-release-assets.yml'] }
    ];
    for (const { answers, workflows } of cases) {
      copyTemplates(answers, targetDirectory, '1.0.0', null, new Map([[toolkit, '^13.4.2']]));
      const package_ = JSON.parse(readFileSync(join(targetDirectory, 'package.json'), 'utf-8')) as ParsedPackageJson;
      expect(package_.devDependencies?.[toolkit]).toBe('^13.4.2');
      const workflowsDirectory = join(targetDirectory, '.github/workflows');
      const refs = workflows.flatMap((workflow) => [...readFileSync(join(workflowsDirectory, workflow), 'utf-8').matchAll(workflowPinRegex)].map((match) => match.groups?.['ref']));
      expect(refs).toHaveLength(workflows.length);
      expect(new Set(refs)).toEqual(new Set(['13.4.2']));
      rmSync(targetDirectory, { force: true, recursive: true });
    }
  });

  it('reads the workflow pin from an exact, ^ or ~ toolkit spec, and falls back when there is no version', () => {
    expect(getToolkitWorkflowRef('13.2.0')).toBe('13.2.0');
    expect(getToolkitWorkflowRef('^13.2.0')).toBe('13.2.0');
    expect(getToolkitWorkflowRef('~14.0.0-beta.1')).toBe('14.0.0-beta.1');
    expect(getToolkitWorkflowRef('latest')).toBe('15.1.0');
    expect(getToolkitWorkflowRef('>=13.0.0 <15.0.0')).toBe('15.1.0');
    expect(getToolkitWorkflowRef(undefined)).toBe('15.1.0');
  });

  // The badge is measured where the toolkit's CI workflow can measure it, and is the `coverage: 100%` claim elsewhere.
  it('measures the coverage badge where the CI workflow runs a coverage report', () => {
    copyTemplates(makeAnswers({ coverageBadge: 'coverage-badge', gitHubActions: 'ci', preset: 'all-in-one', testRunner: 'jest' }), targetDirectory, '1.0.0', null);
    const ci = readFileSync(join(targetDirectory, '.github/workflows/ci.yml'), 'utf-8');
    expect(ci).toContain('coverage-badge: true');
    expect(ci).toContain('contents: write');
    expect(readFileSync(join(targetDirectory, 'README.md'), 'utf-8')).toContain('/badges/coverage.svg)');
    // The gate runs `test:coverage` in place of `test`, and that run writes the report the badge is drawn from.
    const package_ = JSON.parse(readFileSync(join(targetDirectory, 'package.json'), 'utf-8')) as ParsedPackageJson;
    expect(package_.scripts['test:coverage']).toBe('node scripts/test-coverage.ts');
    expect(readFileSync(join(targetDirectory, 'scripts/test-coverage.ts'), 'utf-8')).toContain('test-runners/jest');
    rmSync(targetDirectory, { force: true, recursive: true });

    for (const overrides of [{ gitHubActions: 'none', preset: 'all-in-one', testRunner: 'vitest' }, { gitHubActions: 'ci', preset: 'standalone', testRunner: 'vitest' }]) {
      copyTemplates(makeAnswers({ coverageBadge: 'coverage-badge', ...overrides }), targetDirectory, '1.0.0', null);
      expect(readFileSync(join(targetDirectory, 'README.md'), 'utf-8'), JSON.stringify(overrides)).toContain('img.shields.io/badge/coverage-100%25');
      rmSync(targetDirectory, { force: true, recursive: true });
    }
  });

  // The toolkit's `testCoverage` defaulted to a 0% threshold, so a script that named none ran a gate that never failed.
  it.each(['jest', 'vitest'])('holds the %s coverage run at the full threshold', (testRunner) => {
    copyTemplates(makeAnswers({ preset: 'all-in-one', testRunner }), targetDirectory, '1.0.0', null);
    const script = readFileSync(join(targetDirectory, 'scripts/test-coverage.ts'), 'utf-8');
    expect(script).toContain('const FULL_COVERAGE_IN_PERCENTS = 100;');
    expect(script).toContain('minCoverageInPercents: FULL_COVERAGE_IN_PERCENTS');
  });

  // The threshold is only honest if the sample tests reach the sample code: before these, a fresh scaffold covered 61.5%.
  it.each(['jest', 'vitest'])('covers the sample commands and settings tab under %s', (testRunner) => {
    copyTemplates(makeAnswers({ preset: 'all-in-one', testRunner }), targetDirectory, '1.0.0', null);
    const pluginTest = readFileSync(join(targetDirectory, 'src/plugin.test.ts'), 'utf-8');
    expect(pluginTest).toContain('await plugin.onload();');
    expect(pluginTest).toContain('commands__.get(\'sample\')');
    expect(pluginTest).toContain('commands__.get(\'sample-editor\')');
    const tabTest = readFileSync(join(targetDirectory, 'src/plugin-settings-tab.test.ts'), 'utf-8');
    expect(tabTest).toContain('expect(boundPropertyNames).toEqual([\'textSetting\']);');
  });

  // Before these, a `demo` scaffold covered 49.8% of its lines and failed its own 100% gate.
  it.each(['jest', 'vitest'])('covers the demo plugin\'s handlers, settings tab, modals and view under %s', (testRunner) => {
    copyTemplates(makeAnswers({ preset: 'demo', testRunner }), targetDirectory, '1.0.0', null);
    const pluginTest = readFileSync(join(targetDirectory, 'src/plugin.test.ts'), 'utf-8');
    expect(pluginTest).toContain('  App,\n  FuzzySuggestModal,\n  Menu,\n  Modal,\n  Notice,\n  Plugin as PluginHost\n');
    expect(pluginTest).toContain('PluginHost.prototype.addRibbonIcon = ');
    expect(pluginTest).toContain('it(\'shows a notice when it unloads\'');
    expect(pluginTest).toContain('runCommand(\'show-prompt-modal\');');
    // `obsidian-typings` declares a required `index__` on `ObsidianProtocolData`, so a bare literal fails `tsc` on `with-unofficial`.
    expect(pluginTest).toContain('handler?.(castTo({ action: \'sample-action\' }));');
    expect(pluginTest).not.toMatch(/\}\);\}\);/u);
    for (const testPath of ['src/plugin-settings-tab.test.ts', 'src/modals/sample-form-modal.test.ts', 'src/modals/sample-suggest-modal.test.ts', 'src/views/sample-view.test.ts']) {
      expect(existsSync(join(targetDirectory, testPath)), testPath).toBe(true);
    }
    expect(readFileSync(join(targetDirectory, 'src/plugin-settings-tab.test.ts'), 'utf-8')).toContain('tab.displayLegacy();');

    copyTemplates(makeAnswers({ preset: 'all-in-one', testRunner }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'src/plugin.test.ts'), 'utf-8')).toContain('  App,\n  Plugin as PluginHost\n');
  });

  // The shared `ESLint` config's `no-raw-notice` fails `new Notice()`, and with it the pre-commit hook of a fresh project.
  // `src/docs/` is the one folder it does not lint. `standalone` has no notice component, so it keeps the plain API.
  it.each(['all-in-one', 'docs-showcase', 'demo'])('shows every sample notice of %s through the notice component', (preset) => {
    const answers = makeAnswers({ internationalization: 'typesafe-i18n', preset, styling: 'css-modules', testRunner: 'vitest', wasmSupport: 'wasm' });
    copyTemplates(answers, targetDirectory, '1.0.0', null);
    const sourcePaths = readdirSync(join(targetDirectory, 'src'), { encoding: 'utf-8', recursive: true })
      .filter((path) => /\.tsx?$/u.test(path) && !/^docs[/\\]/u.test(path));
    expect(sourcePaths).toContain('plugin.ts');
    expect(sourcePaths.filter((path) => readFileSync(join(targetDirectory, 'src', path), 'utf-8').includes('new Notice('))).toEqual([]);
    const plugin = readFileSync(join(targetDirectory, 'src/plugin.ts'), 'utf-8');
    expect(plugin).toContain('registerSampleWasmCommand(this, this.pluginNoticeComponent);');
    expect(plugin).toContain('registerSampleCssModuleCommand(this, this.pluginNoticeComponent);');
  });

  // Biome's `noDuplicateTestHooks` fails a describe with two `beforeAll` or two `afterAll`, which demo once emitted:
  // Its recorders took a hook pair of their own beside the framework's load and unload.
  it.each(['jest', 'vitest'])('emits one beforeAll and one afterAll in the demo plugin test under %s', (testRunner) => {
    copyTemplates(makeAnswers({ preset: 'demo', testRunner }), targetDirectory, '1.0.0', null);
    const pluginTest = readFileSync(join(targetDirectory, 'src/plugin.test.ts'), 'utf-8');
    expect(pluginTest.match(/^\s*beforeAll\(/gmu)).toHaveLength(1);
    expect(pluginTest.match(/^\s*afterAll\(/gmu)).toHaveLength(1);
    // The recorders are installed before the plugin's `onload` runs, and the interval is restored after it unloads.
    expect(pluginTest.indexOf('PluginHost.prototype.addRibbonIcon = ')).toBeLessThan(pluginTest.indexOf('await plugin.onload();'));
    expect(pluginTest).toContain('    plugin.unload();\n    window.setInterval = setInterval;\n  });');
  });

  // The shared `ESLint` config fails `no-shadow` and `unicorn/consistent-boolean-name`, and demo's tests once declared a
  // Local `notices` under the file-level buffer of the same name, and a `checkNotices` array.
  it.each(['jest', 'vitest'])('declares no name in the demo plugin test that shadows a describe-level one under %s', (testRunner) => {
    copyTemplates(makeAnswers({ preset: 'demo', testRunner }), targetDirectory, '1.0.0', null);
    const pluginTest = readFileSync(join(targetDirectory, 'src/plugin.test.ts'), 'utf-8');
    const outerNames = [...pluginTest.matchAll(/^ {2}(?:const|let|function|async function) (?<name>\w+)/gmu)].map((match) => match.groups?.['name'] ?? '');
    expect(outerNames).toContain('shownNotices');
    for (const name of outerNames) {
      expect(pluginTest, name).not.toMatch(new RegExp(String.raw`^ {4,}(?:const|let) ${name}\b`, 'mu'));
    }
    expect(pluginTest).not.toMatch(/(?:const|let) (?:check|is|has|should|can)[A-Z]\w* = await collectNotices/u);
  });

  // `obsidian-dev-toolkit` 12.2.0's `setup()` restores Node's `TextEncoder` / `TextDecoder` under jest's jsdom, so the
  // Framework jest project carries no setup file of its own for them.
  it('leaves the framework jest text codecs to the toolkit\'s setup', () => {
    copyTemplates(makeAnswers({ preset: 'all-in-one', testRunner: 'jest' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'jest.config.ts'), 'utf-8')).not.toContain('setupFilesAfterEnv');
    expect(existsSync(join(targetDirectory, 'scripts/jest-node-globals.ts'))).toBe(false);
  });

  it('keeps the plugin test free of the framework helpers on standalone', () => {
    copyTemplates(makeAnswers({ preset: 'standalone', testRunner: 'vitest' }), targetDirectory, '1.0.0', null);
    const pluginTest = readFileSync(join(targetDirectory, 'src/plugin.test.ts'), 'utf-8');
    expect(pluginTest).not.toContain('@mnaoumov/typescript-lib');
    expect(existsSync(join(targetDirectory, 'src/plugin-settings-tab.test.ts'))).toBe(false);
  });

  it('creates commitlint config for conventional-commits', () => {
    copyTemplates(makeAnswers({ commitLinting: 'conventional-commits' }), targetDirectory, '1.0.0', null);
    const config = readFileSync(join(targetDirectory, 'scripts/commitlint-config.ts'), 'utf-8');
    expect(config).toContain('@commitlint/config-conventional');
  });

  it('re-exports the toolkit\'s commitlint config on a framework preset, as the real plugins do', () => {
    copyTemplates(makeAnswers({ commitLinting: 'conventional-commits', preset: 'all-in-one' }), targetDirectory, '1.0.0', null);
    const config = readFileSync(join(targetDirectory, 'scripts/commitlint-config.ts'), 'utf-8');
    expect(config).toBe('export { commitlintConfig as config } from \'@mnaoumov/typescript-dev-toolkit/commitlint-config\';\n');
  });

  it('emits the real plugins\' one-call nano-staged config where the toolkit runs the project\'s tools', () => {
    copyTemplates(
      makeAnswers({ formatter: 'dprint', linter: 'eslint', markdownLinter: 'markdownlint', preset: 'all-in-one', spellChecker: 'cspell' }),
      targetDirectory,
      '1.0.0',
      null
    );
    const config = readFileSync(join(targetDirectory, 'scripts/nano-staged-config.ts'), 'utf-8');
    expect(config).toBe(
      'import { getNanoStagedConfig } from \'@mnaoumov/typescript-dev-toolkit/nano-staged-config\';\n\nexport const config = getNanoStagedConfig();\n'
    );
  });

  it('creates nano-staged config with eslint command', () => {
    copyTemplates(makeAnswers({ commitLinting: 'conventional-commits', linter: 'eslint' }), targetDirectory, '1.0.0', null);
    const config = readFileSync(join(targetDirectory, 'scripts/nano-staged-config.ts'), 'utf-8');
    expect(config).toContain('eslint --fix');
  });

  it('creates nano-staged config with prettier command', () => {
    copyTemplates(makeAnswers({ commitLinting: 'conventional-commits', formatter: 'prettier' }), targetDirectory, '1.0.0', null);
    const config = readFileSync(join(targetDirectory, 'scripts/nano-staged-config.ts'), 'utf-8');
    expect(config).toContain('prettier --write');
  });

  // All three were registered, but reading any `_` in a basename as the partial marker made the render loop
  // Skip `bug_report.yml` and `feature_request.yml` and write only `config.yml` --
  // Leaving every project that asked for issue templates pointing at forms that did not exist.
  it('creates all three issue template files, not just the one without an underscore', () => {
    copyTemplates(makeAnswers({ gitHubIssueTemplates: 'bug-and-feature' }), targetDirectory, '1.0.0', null);
    for (const name of ['bug_report.yml', 'config.yml', 'feature_request.yml']) {
      const path = join(targetDirectory, '.github/ISSUE_TEMPLATE', name);
      expect(existsSync(path), `${name} should be created`).toBe(true);
      expect(readFileSync(path, 'utf-8').trim(), `${name} should not be empty`).not.toBe('');
    }
  });

  // GitHub prefills an issue-form field only from a query parameter named after its `id`, and these are the ids
  // Obsidian-lib's `BugReportIssueFormFieldId` puts in the link its `Report a bug` command opens.
  it('gives the bug-report fields the ids obsidian-lib prefills', () => {
    copyTemplates(makeAnswers({ gitHubIssueTemplates: 'bug-and-feature' }), targetDirectory, '1.0.0', null);
    const form = readFileSync(join(targetDirectory, '.github/ISSUE_TEMPLATE/bug_report.yml'), 'utf-8');
    for (
      const { id, label, type } of [
        { id: 'plugin-version', label: 'Plugin version', type: 'input' },
        { id: 'obsidian-version', label: 'Obsidian version', type: 'input' },
        { id: 'operating-system', label: 'Operating system', type: 'input' },
        { id: 'environment', label: 'Environment', type: 'textarea' }
      ]
    ) {
      expect(form).toContain(`  - type: ${type}\n    id: ${id}\n    attributes:\n      label: ${label}\n`);
    }
  });

  it('lets obsidian-lib prefill an optional feature-request plugin version without bug-report environment fields', () => {
    copyTemplates(makeAnswers({ gitHubIssueTemplates: 'bug-and-feature' }), targetDirectory, '1.0.0', null);
    const form = readFileSync(join(targetDirectory, '.github/ISSUE_TEMPLATE/feature_request.yml'), 'utf-8');
    const fields = form.split('\n  - type: ');
    const versionFields = fields.filter((field) => field.includes('\n    id: plugin-version\n'));
    expect(versionFields).toHaveLength(1);
    expect(versionFields[0]).toContain('input\n    id: plugin-version\n    attributes:\n      label: Plugin version\n');
    expect(versionFields[0]).not.toContain('required: true');
    for (const id of ['obsidian-version', 'operating-system', 'environment']) {
      expect(form).not.toContain(`\n    id: ${id}\n`);
    }
    expect(form).not.toContain('label: Environment');
  });

  // A form that requires a video and a sample vault costs a reporter more than the report is worth to them, and
  // Experienced reporters gave up on it, so both are encouraged and never required.
  it('requires neither a video nor a sample vault in either issue form', () => {
    copyTemplates(makeAnswers({ gitHubIssueTemplates: 'bug-and-feature' }), targetDirectory, '1.0.0', null);
    for (const name of ['bug_report.yml', 'feature_request.yml']) {
      const form = readFileSync(join(targetDirectory, '.github/ISSUE_TEMPLATE', name), 'utf-8');
      const fields = form.split('\n  - type: ');
      for (const label of ['Attachments', 'Video', 'Sample vault']) {
        const labelFields = fields.filter((block) => block.includes(`\n      label: ${label}\n`));
        for (const field of labelFields) {
          expect(field, `${name}: ${label}`).not.toContain('required: true');
        }
      }
      expect(form, name).not.toMatch(/(?:video|sample vault)[^\n]* (?:is|are) required/i);
      expect(form, name).not.toContain('I attached');
    }
  });

  // The older sentence excepted a whole report about another language, so reporters wrote the request itself in it.
  it('asks for English in both issue forms, and excepts only the examples and attachments', () => {
    copyTemplates(makeAnswers({ gitHubIssueTemplates: 'bug-and-feature' }), targetDirectory, '1.0.0', null);
    for (const name of ['bug_report.yml', 'feature_request.yml']) {
      const form = readFileSync(join(targetDirectory, '.github/ISSUE_TEMPLATE', name), 'utf-8');
      expect(form, name).toContain('in English, even when the ');
      expect(form, name).toContain('Exception: examples and attachments that show a problem with non-English text.');
    }
  });

  // With blank issues off, the chooser offered only the two forms, so a question had nowhere to go but one of them.
  it('links the repo Discussions from the issue chooser for questions', () => {
    copyTemplates(makeAnswers({ gitHubIssueTemplates: 'bug-and-feature' }), targetDirectory, '1.0.0', null);
    const config = readFileSync(join(targetDirectory, '.github/ISSUE_TEMPLATE/config.yml'), 'utf-8');
    expect(config).toContain('contact_links:');
    expect(config).toContain('url: https://github.com/testuser/obsidian-my-tool/discussions');
  });

  // `gh issue create --body` and the API skip the forms, so the README and CONTRIBUTING tell an agent filing for a user
  // To copy the form's fields as headings.
  describe('issue-filing block', () => {
    const heading = 'Filing an issue (for AI agents and humans)';

    it('opens its own Support section in the README when there is no funding', () => {
      copyTemplates(makeAnswers({ fundingUrl: '', gitHubIssueTemplates: 'bug-and-feature' }), targetDirectory, '1.0.0', null);
      const readme = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');
      expect(readme).toContain(`\n\n## Support\n\n### ${heading}\n\nOpen issues through the [issue forms](https://github.com/testuser/obsidian-my-tool/issues/new/choose)`);
      expect(readme).toContain('Always state the plugin version, the Obsidian version and your operating system.\n\n## License\n');
    });

    it('follows the funding link inside the one Support section when there is funding', () => {
      copyTemplates(makeAnswers({ fundingUrl: 'https://example.com', gitHubIssueTemplates: 'bug-and-feature' }), targetDirectory, '1.0.0', null);
      const readme = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');
      expect(readme.match(/^## Support$/gm)).toHaveLength(1);
      expect(readme).toContain(`<!-- markdownlint-enable MD033 -->\n\n### ${heading}\n`);
    });

    it('comes before Prerequisites in CONTRIBUTING', () => {
      copyTemplates(makeAnswers({ gitHubIssueTemplates: 'bug-and-feature' }), targetDirectory, '1.0.0', null);
      const contributing = readFileSync(join(targetDirectory, 'CONTRIBUTING.md'), 'utf-8');
      expect(contributing).toContain(`Here's how to get started.\n\n## ${heading}\n\n`);
      expect(contributing).toContain('your operating system.\n\n## Prerequisites\n');
    });

    it('is absent when gitHubIssueTemplates is none', () => {
      copyTemplates(makeAnswers({ fundingUrl: '', gitHubIssueTemplates: 'none' }), targetDirectory, '1.0.0', null);
      expect(readFileSync(join(targetDirectory, 'README.md'), 'utf-8')).not.toContain(heading);
      expect(readFileSync(join(targetDirectory, 'README.md'), 'utf-8')).not.toContain('## Support');
      expect(readFileSync(join(targetDirectory, 'CONTRIBUTING.md'), 'utf-8')).not.toContain(heading);
    });
  });

  // Obsidian-lib's `PluginBase` registers the three commands from the repository name. They open the issue forms and the
  // Discussions, so the name is given exactly where the forms are, and the README names the commands between the two filing paragraphs. `standalone` has no obsidian-lib to register it from.
  describe('community commands', () => {
    const repoOverride = 'protected override getGitHubRepo(): string {\n    return \'testuser/obsidian-my-tool\';\n  }';
    const sentence = 'To report a bug from inside Obsidian, run the `My Tool: Report a bug` command.';

    it.each(['all-in-one', 'demo'] as const)('are registered through PluginBase, tested and named in the README on %s', (preset) => {
      copyTemplates(makeAnswers({ gitHubIssueTemplates: 'bug-and-feature', preset, testRunner: 'vitest' }), targetDirectory, '1.0.0', null);
      const plugin = readFileSync(join(targetDirectory, 'src/plugin.ts'), 'utf-8');
      expect(plugin).toContain(repoOverride);
      expect(plugin).not.toContain('OpenBugReportCommandHandler');
      expect(plugin).toContain('commandHandlerComponent: this.commandHandlerComponent,\n        plugin: this,');
      expect(readFileSync(join(targetDirectory, 'src/plugin.test.ts'), 'utf-8')).toContain('[\'report-bug\', \'request-feature\', \'start-discussion\']');
      const readme = readFileSync(join(targetDirectory, 'README.md'), 'utf-8');
      expect(readme).toContain(`not as blank issues.\n\n${sentence} It opens the bug form with the plugin version, the Obsidian version and your operating system already filled in. \`My Tool: Request a feature\` opens the feature request form with the plugin version filled in, and \`My Tool: Start a discussion\` opens a new question in the repository's Discussions.\n\nFiling from the CLI`);
    });

    it('are absent without the issue forms', () => {
      copyTemplates(makeAnswers({ gitHubIssueTemplates: 'none', preset: 'all-in-one', testRunner: 'vitest' }), targetDirectory, '1.0.0', null);
      expect(readFileSync(join(targetDirectory, 'src/plugin.ts'), 'utf-8')).not.toContain('getGitHubRepo');
      expect(readFileSync(join(targetDirectory, 'src/plugin.test.ts'), 'utf-8')).not.toContain('report-bug');
    });

    it('are absent on standalone, which keeps the two filing paragraphs alone', () => {
      copyTemplates(makeAnswers({ gitHubIssueTemplates: 'bug-and-feature', testRunner: 'vitest' }), targetDirectory, '1.0.0', null);
      expect(readFileSync(join(targetDirectory, 'src/plugin.ts'), 'utf-8')).not.toContain('getGitHubRepo');
      expect(readFileSync(join(targetDirectory, 'src/plugin.test.ts'), 'utf-8')).not.toContain('report-bug');
      expect(readFileSync(join(targetDirectory, 'README.md'), 'utf-8')).toContain('not as blank issues.\n\nFiling from the CLI');
    });
  });

  it('does not create issue template files when gitHubIssueTemplates is none', () => {
    copyTemplates(makeAnswers({ gitHubIssueTemplates: 'none' }), targetDirectory, '1.0.0', null);
    expect(existsSync(join(targetDirectory, '.github/ISSUE_TEMPLATE'))).toBe(false);
  });

  it('does not create workflow files when gitHubActions is none', () => {
    copyTemplates(makeAnswers({ gitHubActions: 'none' }), targetDirectory, '1.0.0', null);
    expect(existsSync(join(targetDirectory, '.github/workflows/ci.yml'))).toBe(false);
    expect(existsSync(join(targetDirectory, '.github/workflows/release.yml'))).toBe(false);
  });

  // Typed ESLint rules need every file ESLint reaches to be in the tsconfig `include`, and `e2e/` was in
  // Neither list while the plugin config still linted it -- so every project with an e2e runner and
  // ESLint died on "You have used a rule which requires type information", the largest single class of
  // Install-tier failures. The two lists have to agree; that is what these assert.
  it('puts e2e in the tsconfig include and the ESLint file list on the standalone preset', () => {
    copyTemplates(makeAnswers({ e2eTestRunner: 'wdio-obsidian', linter: 'eslint', preset: 'standalone' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'tsconfig.json'), 'utf-8')).toContain('e2e/**/*.ts');
    expect(readFileSync(join(targetDirectory, 'eslint.config.mjs'), 'utf-8')).toContain('e2e/**/*.ts');
  });

  // On a framework preset the ESLint file list lives in `scripts/eslint-config.ts`, which the root
  // `eslint.config.mts` re-exports -- so that is where the `e2e/` entry has to appear.
  it('puts e2e in the tsconfig include and the ESLint file list on the all-in-one preset', () => {
    copyTemplates(makeAnswers({ e2eTestRunner: 'wdio-obsidian', linter: 'eslint', preset: 'all-in-one' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'tsconfig.json'), 'utf-8')).toContain('e2e/**/*.ts');
    expect(readFileSync(join(targetDirectory, 'scripts/eslint-config.ts'), 'utf-8')).toContain('e2e/**/*.ts');
  });

  // `npm run lint` passes `--no-warn-ignored`, so a root config missing from the list is skipped in silence.
  // `wdio.conf.mts` was, on every framework preset. The three names are the ones the shared config lists itself.
  it.each([
    ['jest.config.ts', { testRunner: 'jest' }],
    ['vite.config.ts', { bundler: 'vite' }],
    ['wdio.conf.mts', { e2eTestRunner: 'wdio-obsidian' }],
    ['webpack.config.ts', { bundler: 'webpack' }]
  ])('names the root %s in the ESLint file list on the all-in-one preset', (fileName, overrides) => {
    copyTemplates(makeAnswers({ linter: 'eslint', preset: 'all-in-one', ...overrides }), targetDirectory, '1.0.0', null);
    const eslintConfig = readFileSync(join(targetDirectory, 'scripts/eslint-config.ts'), 'utf-8');
    const rootConfigFiles = /rootConfigFiles\.push\((?<files>[^)]*)\)/.exec(eslintConfig)?.groups?.['files'] ?? '';
    const sharedRootConfigFiles = new Set(['commitlint.config.ts', 'eslint.config.mts', 'vitest.config.ts']);
    const emittedRootFiles = readdirSync(targetDirectory).filter((name) => /\.m?ts$/.test(name) && !sharedRootConfigFiles.has(name));
    expect(emittedRootFiles).toContain(fileName);
    expect(emittedRootFiles.filter((name) => !rootConfigFiles.includes(`'${name}'`))).toEqual([]);
  });

  it('names neither list an e2e directory that was not emitted', () => {
    copyTemplates(makeAnswers({ e2eTestRunner: 'none', linter: 'eslint', preset: 'standalone' }), targetDirectory, '1.0.0', null);
    expect(existsSync(join(targetDirectory, 'e2e'))).toBe(false);
    // The entry, not the substring: both templates carry a comment naming `e2e/` and explaining why the
    // Two lists must agree.
    expect(readFileSync(join(targetDirectory, 'tsconfig.json'), 'utf-8')).not.toContain('"./e2e/**/*.ts"');
    expect(readFileSync(join(targetDirectory, 'eslint.config.mjs'), 'utf-8')).not.toContain('\'e2e/**/*.ts\'');
  });

  it('names neither list an e2e directory that was not emitted, on the all-in-one preset', () => {
    copyTemplates(makeAnswers({ e2eTestRunner: 'none', linter: 'eslint', preset: 'all-in-one' }), targetDirectory, '1.0.0', null);
    expect(existsSync(join(targetDirectory, 'e2e'))).toBe(false);
    expect(readFileSync(join(targetDirectory, 'tsconfig.json'), 'utf-8')).not.toContain('"./e2e/**/*.ts"');
    expect(readFileSync(join(targetDirectory, 'scripts/eslint-config.ts'), 'utf-8')).not.toContain('\'e2e/**/*.ts\'');
  });

  // The repo's own "root configs are thin wrappers" decision, which the emitted `eslint.config.mts` was
  // The one violation of until the framework presets adopted the shared config.
  it('emits a thin root eslint config on a framework preset and an inlined one on standalone', () => {
    copyTemplates(makeAnswers({ linter: 'eslint', preset: 'all-in-one' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'eslint.config.mts'), 'utf-8').trim()).toBe('export { configs as default } from \'./scripts/eslint-config.ts\';');
    expect(readFileSync(join(targetDirectory, 'scripts/eslint-config.ts'), 'utf-8')).toContain('defineEslintConfigs');
  });

  it('spreads the shared markdownlint config on a framework preset and inlines one on standalone', () => {
    copyTemplates(makeAnswers({ markdownLinter: 'markdownlint', preset: 'all-in-one' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'scripts/markdownlint-cli2-config.ts'), 'utf-8')).toContain('...obsidianMarkdownlintCli2Config');
    rmSync(targetDirectory, { force: true, recursive: true });
    copyTemplates(makeAnswers({ markdownLinter: 'markdownlint', preset: 'standalone' }), targetDirectory, '1.0.0', null);
    const config = readFileSync(join(targetDirectory, 'scripts/markdownlint-cli2-config.ts'), 'utf-8');
    expect(config).toContain('from \'markdownlint-rule-relative-links\'');
    expect(config).not.toContain('@mnaoumov/');
  });

  it.each(['all-in-one', 'demo', 'docs-showcase'] as const)('inherits the shared tool-name rule in generated %s Markdown configuration', (preset) => {
    copyTemplates(makeAnswers({ markdownLinter: 'markdownlint', preset }), targetDirectory, '1.0.0', null);
    const source = readFileSync(join(targetDirectory, 'scripts/markdownlint-cli2-config.ts'), 'utf-8');
    expect(source).toContain('from \'@mnaoumov/obsidian-dev-toolkit/linters/markdownlint-cli2-config\'');
    // Evaluate the emitted config body against the installed shared config, including its nested spread.
    // This catches a template overriding config/customRules and silently losing the inherited rule.
    const body = source.slice(source.indexOf('export const config'))
      .replace('export const config: MarkdownlintCli2ConfigurationSchema =', 'const config =');
    const config = runInNewContext(`${body}\nconfig;`, { obsidianMarkdownlintCli2Config }) as typeof obsidianMarkdownlintCli2Config;
    expect(config.config?.[TOOL_NAME_AS_CODE_RULE_NAME]).toBe(true);
    const errors = lintMarkdown({
      config: { default: false, [TOOL_NAME_AS_CODE_RULE_NAME]: config.config?.[TOOL_NAME_AS_CODE_RULE_NAME] },
      customRules: (config.customRules ?? []).flatMap((rule) => typeof rule === 'string' ? [] : [rule]).filter((rule) => rule.names.includes(TOOL_NAME_AS_CODE_RULE_NAME)),
      strings: { content: '# Example\n\nInstall with npm.\n' }
    })['content'] ?? [];
    expect(errors.filter((error) => error.ruleNames.includes(TOOL_NAME_AS_CODE_RULE_NAME)).map((error) => error.errorDetail)).toStrictEqual(['Wrap `npm` in backticks']);
  });

  it('inlines the whole config on the standalone preset, which depends on nothing from the ecosystem', () => {
    copyTemplates(makeAnswers({ linter: 'eslint', preset: 'standalone' }), targetDirectory, '1.0.0', null);
    expect(existsSync(join(targetDirectory, 'scripts/eslint-config.ts'))).toBe(false);
    expect(existsSync(join(targetDirectory, 'eslint.config.mts'))).toBe(false);
    const config = readFileSync(join(targetDirectory, 'eslint.config.mjs'), 'utf-8');
    expect(config).toContain('from \'typescript-eslint\'');
    expect(config).not.toContain('from \'@mnaoumov/');
  });

  // Every script and config loader runs on plain `node`, which strips types without a flag from 24.12.0 on, so `npm`
  // Refuses an older one rather than letting a script die on a syntax error.
  it.each(['all-in-one', 'demo', 'docs-showcase', 'standalone'] as const)('requires a Node that runs TypeScript itself, and never jiti, on the %s preset', (preset) => {
    const answers = makeAnswers({ bundler: 'rollup', formatter: 'prettier', linter: 'eslint', markdownLinter: 'markdownlint', preset, styling: 'postcss', uiFramework: 'react' });
    copyTemplates(answers, targetDirectory, '1.0.0', null);
    const packageJson = JSON.parse(readFileSync(join(targetDirectory, 'package.json'), 'utf-8')) as ParsedDevEnginesPackageJson;
    expect(packageJson.devEngines).toStrictEqual({ runtime: { name: 'node', onFail: 'error', version: '>=24.12.0' } });
    const files = readdirSync(targetDirectory, { encoding: 'utf-8', recursive: true }).filter((file) => /\.(?:[cm]?[jt]s|json)$/.test(file) && !file.startsWith('demo-vault'));
    expect(files.filter((file) => readFileSync(join(targetDirectory, file), 'utf-8').includes('jiti'))).toStrictEqual([]);
  });

  // The per-plugin brands are the whole of what a real plugin's wrapper overrides, so they have to
  // Survive the move into `scripts/eslint-config.ts`.
  it('carries the sentence-case brands into the shared-config wrapper', () => {
    copyTemplates(makeAnswers({ linter: 'eslint', pluginName: 'My Awesome Plugin', preset: 'all-in-one' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'scripts/eslint-config.ts'), 'utf-8')).toContain('\'My Awesome Plugin\'');
  });

  // `WebdriverIO.Config` requires `capabilities`, and the namespace itself only reaches the program
  // Through these type packages -- TS2741 and TS2503, on every case carrying this answer.
  it('emits a wdio config that satisfies its own type', () => {
    copyTemplates(makeAnswers({ e2eTestRunner: 'wdio-obsidian', preset: 'standalone' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'wdio.conf.ts'), 'utf-8')).toContain('capabilities:');
    expect(readFileSync(join(targetDirectory, 'tsconfig.json'), 'utf-8')).toContain('@wdio/globals/types');
    rmSync(targetDirectory, { force: true, recursive: true });

    copyTemplates(makeAnswers({ e2eTestRunner: 'wdio-obsidian', preset: 'all-in-one' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'wdio.conf.mts'), 'utf-8')).toContain('defineWdioObsidianConfig()');
    const tsconfig = readFileSync(join(targetDirectory, 'tsconfig.json'), 'utf-8');
    expect(tsconfig).toContain('@wdio/globals/types');
    expect(tsconfig).toContain('"./wdio.conf.mts"');
  });

  // Vitest's default glob otherwise sweeps up `e2e/`, and `npm test` reports the end-to-end suite as
  // Failed unit tests. The framework presets escape it through their per-project `include`, jest through
  // `roots`; this config had neither.
  it('restricts the standalone vitest config to src, so the e2e suite is not collected', () => {
    copyTemplates(makeAnswers({ e2eTestRunner: 'wdio-obsidian', preset: 'standalone', testRunner: 'vitest' }), targetDirectory, '1.0.0', null);
    expect(readFileSync(join(targetDirectory, 'vitest.config.ts'), 'utf-8')).toContain('include: [\'src/**/*.test.ts\']');
  });

  it('emits a .depcheckrc.json whose ignores and reasons agree', () => {
    copyTemplates(
      makeAnswers({ bundler: 'webpack', commitLinting: 'conventional-commits', styling: 'scss', uiFramework: 'svelte' }),
      targetDirectory,
      '1.0.0',
      null
    );
    const config = JSON.parse(readFileSync(join(targetDirectory, '.depcheckrc.json'), 'utf-8')) as ParsedDepcheckRc;
    expect(config.ignores).toEqual(expect.arrayContaining(['czg', 'sass-loader', 'svelte-check', 'svelte-loader', 'typescript']));
    // One reason line per entry, in the same order, so no entry lands without the reference proving it.
    const reasonNames = config.comment.slice(config.comment.indexOf('') + 1).map((line) => line.split(' - ', 1)[0]);
    expect(reasonNames).toEqual(config.ignores);
  });

  it('writes generator config file', () => {
    const config = copyTemplates(makeAnswers(), targetDirectory, '1.0.0', null);
    expect(config.generatorVersion).toBe('1.0.0');
    expect(Object.keys(config.fileHashes).length).toBeGreaterThan(0);
  });
});

describe('isPartialTemplatePath', () => {
  it.each([
    'manifest.json_has-funding.ejs',
    'scripts/build.ts_standalone@bundler_esbuild.ejs',
    'src/main.ts@import_scss.ejs',
    '.github/ISSUE_TEMPLATE/bug_report.yml_has-funding.ejs'
  ])('reads %s as a partial', (path) => {
    expect(isPartialTemplatePath(path)).toBe(true);
  });

  // The real plugins' own names: a `_` whose tail is not a partial name is part of the filename.
  it.each([
    '.github/ISSUE_TEMPLATE/bug_report.yml.ejs',
    '.github/ISSUE_TEMPLATE/feature_request.yml.ejs',
    'manifest.json.ejs',
    'scripts_dir/build.ts.ejs',
    '_leading.ejs'
  ])('reads %s as a template of its own', (path) => {
    expect(isPartialTemplatePath(path)).toBe(false);
  });

  // Every partial actually on disk must still classify as one, or it would be emitted as a file of its
  // Own named after the partial; the plan tier's inventory reads the same function.
  it('still classifies every on-disk partial the old any-underscore rule did, except the two real filenames', () => {
    const templatesDirectory = join(getScriptDirectory(), '..', 'templates', 'default');
    function walk(directory: string): string[] {
      return readdirSync(join(templatesDirectory, directory), { withFileTypes: true }).flatMap((entry) => {
        const relativePath = directory === '' ? entry.name : `${directory}/${entry.name}`;
        return entry.isDirectory() ? walk(relativePath) : relativePath;
      });
    }
    const changed = walk('')
      .filter((path) => path.endsWith('.ejs'))
      .filter((path) => (path.split('/').pop() ?? '').includes('_') !== isPartialTemplatePath(path));
    expect(changed.sort()).toEqual(['.github/ISSUE_TEMPLATE/bug_report.yml.ejs', '.github/ISSUE_TEMPLATE/feature_request.yml.ejs']);
  });
});

describe('sortImportStatements', () => {
  // The directive has to stay on the import it was written for. A split on the newline before `import `
  // Also fired between the comment and its import, so the comment was sorted as a block of its own and
  // Landed above whichever import followed -- an unused directive there, and a live violation here.
  it('keeps a comment line with the import directly below it', () => {
    const text = [
      'import typescriptModule from \'@rollup/plugin-typescript\';',
      'import { builtinModules } from \'node:module\';',
      '// eslint-disable-next-line import-x/no-rename-default -- reason',
      'import wasmModule from \'@rollup/plugin-wasm\';',
      ''
    ].join('\n');

    expect(sortImportStatements(text)).toBe([
      'import typescriptModule from \'@rollup/plugin-typescript\';',
      '// eslint-disable-next-line import-x/no-rename-default -- reason',
      'import wasmModule from \'@rollup/plugin-wasm\';',
      'import { builtinModules } from \'node:module\';',
      ''
    ].join('\n'));
  });

  it('keeps a multi-line import together', () => {
    const text = [
      'import { z } from \'z\';',
      'import {',
      '  a,',
      '  b',
      '} from \'a\';',
      ''
    ].join('\n');

    expect(sortImportStatements(text)).toBe([
      'import {',
      '  a,',
      '  b',
      '} from \'a\';',
      'import { z } from \'z\';',
      ''
    ].join('\n'));
  });
});

interface CspellConfig {
  readonly ignorePaths: string[];
  readonly words: string[];
}

interface DprintConfig {
  readonly typescript?: Record<string, unknown>;
}

interface ParcelRc {
  readonly transformers: Record<string, string[]>;
}

interface StubAsset {
  readonly getCode: () => Promise<string>;
  readonly setCode: (value: string) => void;
}

interface StubModule {
  readonly exports: null | ParcelTransformerStub;
}

interface StubTransformerOptions {
  readonly transform: (params: StubTransformParams) => Promise<unknown>;
}

interface StubTransformParams {
  readonly asset: StubAsset;
}

/**
 * Stands in for `@parcel/plugin`'s `Transformer`, which only holds on to the options it is given.
 */
class ParcelTransformerStub {
  public readonly options: StubTransformerOptions;

  public constructor(options: StubTransformerOptions) {
    this.options = options;
  }
}

/**
 * Evaluates the emitted Parcel transformer with `@parcel/plugin` stubbed, and returns its rewrite of one
 * source text. The generator does not depend on Parcel, so the real `Transformer` class is not available.
 */
function loadParcelTransformer(code: string): (source: string) => Promise<string> {
  const sandbox = {
    module: { exports: null } as StubModule,
    require: (): unknown => ({ Transformer: ParcelTransformerStub })
  };
  runInNewContext(code, sandbox);

  return async (source) => {
    let result = source;
    await sandbox.module.exports?.options.transform({
      asset: {
        getCode: () => Promise.resolve(source),
        setCode: (value) => {
          result = value;
        }
      }
    });
    return result;
  };
}
