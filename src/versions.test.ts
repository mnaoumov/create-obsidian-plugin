import { subset } from 'semver';
import {
  afterEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { VersionNote } from './versions.ts';

import { makeAnswers } from './answers/answer-space.ts';
import { STYLING_OPTIONS } from './features/styling/index.ts';
import { Dependency } from './template-builder.ts';
import { buildTemplate } from './templates.ts';
import {
  ADVISORY_OVERRIDES,
  buildDependencyCheckExceptionsJson,
  buildOverrides,
  buildPinnedVersionsJson,
  buildPnpmOverrides,
  buildResolutions,
  PEER_OVERRIDES,
  PINNED_VERSIONS,
  resolveVersions,
  UNPATCHED_ADVISORIES
} from './versions.ts';

interface ParsedPin {
  readonly check: null | string;
  readonly expect?: string;
  readonly manualCheck?: string;
  readonly section: string;
  readonly why: string;
}

interface ParsedPinnedVersions {
  readonly pins: Record<string, ParsedPin>;
}

function stubRegistry(versions: Record<string, string>): void {
  vi.stubGlobal('fetch', (url: string) => {
    const packageName = decodeURIComponent(url.replace('https://registry.npmjs.org/', '').replace(/\/latest$/, ''));
    const version = versions[packageName];
    if (!version) {
      return Promise.resolve({ ok: false } as Response);
    }
    return Promise.resolve({
      json: () => Promise.resolve({ version }),
      ok: true
    } as Response);
  });
}

describe('resolveVersions', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('resolves an unconstrained package to a caret range', async () => {
    stubRegistry({ esbuild: '0.28.1' });
    const resolved = await resolveVersions([new Dependency('esbuild')]);
    expect(resolved.get('esbuild')).toBe('^0.28.1');
  });

  it('pins a package in the pin table instead of resolving it', async () => {
    // The registry answer is deliberately the one that breaks the build -- typescript 7 is outside
    // Typescript-eslint's peer range, which is the whole reason the pin exists.
    stubRegistry({ typescript: '7.0.2' });
    const resolved = await resolveVersions([new Dependency('typescript')]);
    expect(resolved.get('typescript')).toBe(PINNED_VERSIONS['typescript']?.version);
  });

  it('keeps an explicit version over both the pin table and the registry', async () => {
    stubRegistry({ typescript: '7.0.2' });
    const resolved = await resolveVersions([new Dependency('typescript', '5.9.2')]);
    expect(resolved.get('typescript')).toBe('5.9.2');
  });

  it('falls back to latest when the lookup fails', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    const resolved = await resolveVersions([new Dependency('esbuild')]);
    expect(resolved.get('esbuild')).toBe('latest');
  });

  it('resolves every dependency it is given', async () => {
    stubRegistry({ esbuild: '0.28.1', jiti: '2.7.0' });
    const resolved = await resolveVersions([new Dependency('esbuild'), new Dependency('jiti'), new Dependency('typescript')]);
    expect([...resolved.keys()].sort((a, b) => a.localeCompare(b))).toStrictEqual(['esbuild', 'jiti', 'typescript']);
  });
});

describe('resolveVersions under the toolkits\' own ranges', () => {
  const OBSIDIAN_DEV_TOOLKIT = '@mnaoumov/obsidian-dev-toolkit';
  const TYPESCRIPT_DEV_TOOLKIT = '@mnaoumov/typescript-dev-toolkit';

  interface FakeManifest {
    readonly dependencies?: Record<string, string>;
    readonly peerDependencies?: Record<string, string>;
  }

  interface FakePackage {
    readonly latest: string;
    readonly manifests?: Record<string, FakeManifest>;
    readonly versions: readonly string[];
  }

  // The shape of 2026-10-30: typescript-dev-toolkit 6.0.0 is out, obsidian-dev-toolkit 7.4.0 still declares ^5.4.0.
  const SKEWED_REGISTRY: Record<string, FakePackage> = {
    '@mnaoumov/obsidian-dev-toolkit': {
      latest: '7.4.0',
      manifests: {
        '7.4.0': {
          dependencies: { '@mnaoumov/typescript-dev-toolkit': '^5.4.0', '@mnaoumov/typescript-lib': '^1.0.0 || ^2.0.0' },
          peerDependencies: { vitest: '^5.0.1' }
        }
      },
      versions: ['7.3.0', '7.4.0']
    },
    '@mnaoumov/typescript-dev-toolkit': {
      latest: '6.0.0',
      manifests: { '5.4.2': { peerDependencies: { eslint: '^10.0.0' } } },
      versions: ['5.4.0', '5.4.1', '5.4.2', '6.0.0']
    },
    '@mnaoumov/typescript-lib': { latest: '2.1.0', versions: ['1.0.0', '2.0.0', '2.1.0'] },
    'esbuild': { latest: '0.28.1', versions: ['0.28.1'] },
    'eslint': { latest: '11.0.0', versions: ['9.0.0', '10.12.0', '11.0.0'] },
    'vitest': { latest: '6.0.0', versions: ['5.0.1', '5.0.7', '6.0.0'] }
  };

  function stubPackages(packages: Record<string, FakePackage>): void {
    vi.stubGlobal('fetch', (url: string) => {
      const path = decodeURIComponent(url.replace('https://registry.npmjs.org/', ''));
      const packageName = Object.keys(packages).find((name) => path === name || path.startsWith(`${name}/`));
      const fakePackage = packageName === undefined ? undefined : packages[packageName];
      if (packageName === undefined || fakePackage === undefined) {
        return Promise.resolve({ ok: false } as Response);
      }
      const rest = path.slice(packageName.length + 1);
      let body: unknown;
      if (rest === 'latest') {
        body = { version: fakePackage.latest };
      } else if (rest === '') {
        body = { versions: Object.fromEntries(fakePackage.versions.map((version) => [version, {}])) };
      } else {
        body = fakePackage.manifests?.[rest] ?? {};
      }
      return Promise.resolve({ json: () => Promise.resolve(body), ok: true } as Response);
    });
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('holds typescript-dev-toolkit inside the range obsidian-dev-toolkit declares', async () => {
    stubPackages(SKEWED_REGISTRY);
    const resolved = await resolveVersions([new Dependency(TYPESCRIPT_DEV_TOOLKIT), new Dependency(OBSIDIAN_DEV_TOOLKIT)]);
    const toolkitRange = SKEWED_REGISTRY[OBSIDIAN_DEV_TOOLKIT]?.manifests?.['7.4.0']?.dependencies?.[TYPESCRIPT_DEV_TOOLKIT] ?? '';
    const emitted = resolved.get(TYPESCRIPT_DEV_TOOLKIT) ?? '';
    expect(emitted).toBe('^5.4.2');
    // The property that matters, whatever the numbers: every version the emitted spec admits is one
    // Obsidian-dev-toolkit accepts, so npm can never install a second copy for it.
    expect(subset(emitted, toolkitRange)).toBe(true);
    expect(resolved.get(OBSIDIAN_DEV_TOOLKIT)).toBe('^7.4.0');
  });

  it('holds a peer of obsidian-dev-toolkit inside its peer range', async () => {
    stubPackages(SKEWED_REGISTRY);
    const resolved = await resolveVersions([new Dependency('vitest'), new Dependency(OBSIDIAN_DEV_TOOLKIT)]);
    expect(resolved.get('vitest')).toBe('^5.0.7');
  });

  it('takes the newest version of a range with alternatives, and its caret when that stays inside', async () => {
    stubPackages(SKEWED_REGISTRY);
    const resolved = await resolveVersions([new Dependency('@mnaoumov/typescript-lib'), new Dependency(OBSIDIAN_DEV_TOOLKIT)]);
    expect(resolved.get('@mnaoumov/typescript-lib')).toBe('^2.1.0');
  });

  it('holds a package by the range of the typescript-dev-toolkit version it chose', async () => {
    stubPackages(SKEWED_REGISTRY);
    const resolved = await resolveVersions([new Dependency('eslint'), new Dependency(TYPESCRIPT_DEV_TOOLKIT), new Dependency(OBSIDIAN_DEV_TOOLKIT)]);
    expect(resolved.get('eslint')).toBe('^10.12.0');
  });

  it('writes the range itself when no caret range fits inside it', async () => {
    stubPackages({
      ...SKEWED_REGISTRY,
      '@mnaoumov/obsidian-dev-toolkit': { latest: '7.4.0', manifests: { '7.4.0': { dependencies: { esbuild: '>=0.27.0 <0.28.1' } } }, versions: ['7.4.0'] },
      'esbuild': { latest: '0.28.1', versions: ['0.27.3', '0.28.0', '0.28.1'] }
    });
    const resolved = await resolveVersions([new Dependency('esbuild'), new Dependency(OBSIDIAN_DEV_TOOLKIT)]);
    expect(resolved.get('esbuild')).toBe('>=0.27.0 <0.28.1');
  });

  it('holds a package inside every range obsidian-dev-toolkit and obsidian-lib declare for it', async () => {
    // The shape of 2026-11-19: the toolkit admits obsidian-integration-testing 17 or 18, obsidian-lib only 17.
    stubPackages({
      ...SKEWED_REGISTRY,
      '@mnaoumov/obsidian-dev-toolkit': {
        latest: '12.2.0',
        manifests: {
          '12.2.0': {
            peerDependencies: { '@mnaoumov/obsidian-lib': '^10.0.0 || ^11.0.0', 'obsidian-integration-testing': '^17.8.0 || ^18.0.0' }
          }
        },
        versions: ['12.2.0']
      },
      '@mnaoumov/obsidian-lib': {
        latest: '11.0.0',
        manifests: { '11.0.0': { peerDependencies: { 'obsidian-integration-testing': '^17.7.4' } } },
        versions: ['10.0.0', '11.0.0']
      },
      'obsidian-integration-testing': { latest: '18.1.0', versions: ['17.7.4', '17.10.0', '18.0.0', '18.1.0'] }
    });
    const resolved = await resolveVersions([
      new Dependency('obsidian-integration-testing'),
      new Dependency('@mnaoumov/obsidian-lib'),
      new Dependency(OBSIDIAN_DEV_TOOLKIT)
    ]);
    expect(resolved.get('@mnaoumov/obsidian-lib')).toBe('^11.0.0');
    expect(resolved.get('obsidian-integration-testing')).toBe('^17.10.0');
  });

  it('leaves a package unconstrained when no toolkit is in the project', async () => {
    stubPackages(SKEWED_REGISTRY);
    const resolved = await resolveVersions([new Dependency(TYPESCRIPT_DEV_TOOLKIT), new Dependency('vitest')]);
    expect(resolved.get(TYPESCRIPT_DEV_TOOLKIT)).toBe('^6.0.0');
    expect(resolved.get('vitest')).toBe('^6.0.0');
  });

  it('sends a held package\'s note to the reporter rather than logging it', async () => {
    stubPackages(SKEWED_REGISTRY);
    const notes: VersionNote[] = [];
    await resolveVersions([new Dependency(TYPESCRIPT_DEV_TOOLKIT), new Dependency(OBSIDIAN_DEV_TOOLKIT)], (note) => {
      notes.push(note);
    });
    expect(notes).toStrictEqual([{
      level: 'info',
      message: `Holding ${TYPESCRIPT_DEV_TOOLKIT} on ^5.4.2, inside the range declared by ${OBSIDIAN_DEV_TOOLKIT}, rather than the latest 6.0.0.`
    }]);
  });
});

describe('resolveVersions reporting', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends a failed lookup\'s warning to the reporter', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    const notes: VersionNote[] = [];
    await resolveVersions([new Dependency('esbuild')], (note) => {
      notes.push(note);
    });
    expect(notes).toStrictEqual([{ level: 'warn', message: 'Could not look up the latest version of esbuild. Falling back to "latest".' }]);
  });
});

describe('buildOverrides', () => {
  it('overrides only the pins that need to reach nested copies', () => {
    const overrides = buildOverrides([new Dependency('typescript'), new Dependency('@codemirror/state'), new Dependency('@codemirror/language')]);
    expect(overrides).toStrictEqual({
      '@codemirror/state': '$@codemirror/state',
      'typescript': '$typescript'
    });
  });

  it('never overrides a package the project does not depend on', () => {
    // `@codemirror/*` is only present when the codemirror editor extensions are selected; an override for
    // An absent package makes npm resolve a package the project never asked for.
    const overrides = buildOverrides([new Dependency('typescript')]);
    expect(overrides).toStrictEqual({ typescript: '$typescript' });
  });

  it('forces a literal spec for an advisory reached only through obsidian-integration-testing', () => {
    // These two are never declared by the project, so there is no spec for `$<name>` to reuse -- which is
    // Exactly why they cannot live in the pin table.
    const overrides = buildOverrides([new Dependency('typescript'), new Dependency('obsidian-integration-testing')]);
    expect(overrides['@puppeteer/browsers']).toBe('^3.2.1');
    expect(overrides['deepmerge-ts']).toBe('^8.0.2');
  });

  // A framework project's `check:dependencies` fails on an advisory at any severity, so the moderate and low ones the
  // Linters reach are overridden wherever the toolkit or the linter answer brings them.
  it('overrides the linters\' advisories wherever the toolkit or the linter answer reaches them', () => {
    for (const dependency of ['@mnaoumov/obsidian-dev-toolkit', 'eslint-plugin-obsidianmd', 'markdownlint']) {
      const overrides = buildOverrides([new Dependency(dependency)]);
      expect(dependency === 'markdownlint' ? overrides['eslint-plugin-n'] : overrides['eslint-plugin-n']).toBe(dependency === 'markdownlint' ? undefined : '^17.24.0');
      expect(overrides['katex']).toBe(dependency === 'eslint-plugin-obsidianmd' ? undefined : '^0.19.1');
    }
    expect(buildOverrides([new Dependency('obsidian-integration-testing')])['glob']).toBe('^15.0.0');
  });

  // eslint-plugin-obsidianmd's nested plugins peer on eslint 9 while the project resolves 10, and every such edge is an
  // `npm warn` that fails a framework project's `check:dependencies`.
  it('points the linter plugins\' eslint peer at the project\'s own eslint wherever the toolkit or the answer reaches them', () => {
    for (const dependency of ['@mnaoumov/obsidian-dev-toolkit', 'eslint-plugin-obsidianmd']) {
      expect(buildOverrides([new Dependency('eslint'), new Dependency(dependency)])['eslint']).toBe('$eslint');
    }
  });

  it('never writes the $eslint shorthand into a project that does not declare eslint', () => {
    // The npm CLI refuses `$<name>` for a package the root does not declare, so the whole install would fail.
    expect(buildOverrides([new Dependency('@mnaoumov/obsidian-dev-toolkit')])).not.toHaveProperty('eslint');
    expect(buildOverrides([new Dependency('eslint')])).not.toHaveProperty('eslint');
  });

  it('records each peer override in pinned-versions.json and leaves it out of resolutions', () => {
    const dependencies = [new Dependency('eslint'), new Dependency('eslint-plugin-obsidianmd')];
    const parsed = JSON.parse(buildPinnedVersionsJson(dependencies)) as ParsedPinnedVersions;
    expect(parsed.pins['eslint']).toMatchObject({ expect: PEER_OVERRIDES['eslint']?.expect, section: 'overrides' });
    expect(buildResolutions(dependencies)).not.toHaveProperty('eslint');
  });

  it('emits no dependency check exception for an advisory the project does not reach', () => {
    expect(buildDependencyCheckExceptionsJson([new Dependency('typescript')], new Date('2026-12-06'))).toBe('[]\n');
  });

  it('leaves a project that reaches no advisory free of advisory overrides', () => {
    const overrides = buildOverrides([new Dependency('typescript')]);
    for (const packageName of Object.keys(ADVISORY_OVERRIDES)) {
      expect(overrides).not.toHaveProperty([packageName]);
    }
  });

  // The answer brings its own wdio 10 tree, so a standalone project reaches these advisories without
  // `obsidian-integration-testing`, and without the jest and jsdom that need two of the same overrides.
  it('clears the advisories the wdio-obsidian answer reaches by itself', () => {
    const { dependencies } = buildTemplate(makeAnswers({ e2eTestRunner: 'wdio-obsidian', preset: 'standalone', testRunner: 'none' }));
    const advisoryOverrides = Object.entries(buildOverrides(dependencies)).filter(([packageName]) => Object.hasOwn(ADVISORY_OVERRIDES, packageName));
    expect(Object.fromEntries(advisoryOverrides)).toMatchObject({
      'css-what': '^8.1.0',
      'minimatch@^10.2.2': '^11.0.22',
      'parse5': '^8.1.1',
      'tar': '^8.2.3'
    });
    const withoutWdio = buildTemplate(makeAnswers({ e2eTestRunner: 'none', preset: 'standalone', testRunner: 'none' })).dependencies;
    expect(buildOverrides(withoutWdio)).not.toHaveProperty('tar');
  });

  // Yarn ignores `overrides` outright, so a yarn project got no forcing at all and `@codemirror/view`
  // Brought a second `@codemirror/state` -- two copies of a CodeMirror facet, which do not interoperate.
  it('states the same forcing as literal resolutions, which is what yarn reads', () => {
    const dependencies = [new Dependency('@codemirror/state'), new Dependency('obsidian-integration-testing')];
    const resolutions = buildResolutions(dependencies);
    expect(resolutions['@codemirror/state']).toBe(PINNED_VERSIONS['@codemirror/state']?.version);
    expect(resolutions['deepmerge-ts']).toBe('^8.0.2');
    expect(Object.keys(resolutions)).toEqual(Object.keys(buildOverrides(dependencies)).filter((packageName) => !Object.hasOwn(PEER_OVERRIDES, packageName)));
  });

  it('resolves npm\'s $-shorthand, which means nothing to yarn', () => {
    for (const spec of Object.values(buildResolutions([new Dependency('@codemirror/view')]))) {
      expect(spec.startsWith('$'), `"${spec}" is npm-only shorthand`).toBe(false);
    }
  });
});

describe('buildPinnedVersionsJson', () => {
  it('emits an entry only for the pins actually present', () => {
    const parsed = JSON.parse(buildPinnedVersionsJson([new Dependency('typescript'), new Dependency('esbuild')])) as ParsedPinnedVersions;
    expect(Object.keys(parsed.pins)).toStrictEqual(['typescript']);
    expect(parsed.pins['typescript']?.section).toBe('devDependencies');
  });

  it('emits the mechanical check when the package it reads from is present', () => {
    const parsed = JSON.parse(buildPinnedVersionsJson([new Dependency('typescript'), new Dependency('typescript-eslint')])) as ParsedPinnedVersions;
    expect(parsed.pins['typescript']?.check).toContain('typescript-eslint');
    expect(parsed.pins['typescript']?.expect).toBe('>=4.8.4 <6.1.0');
  });

  it('falls back to the manual check when that package is absent', () => {
    // A biome project has no typescript-eslint, so the check command would just error -- such a pin is
    // Reported for manual review on every run, rather than silently carrying an unrunnable command.
    const parsed = JSON.parse(buildPinnedVersionsJson([new Dependency('typescript')])) as ParsedPinnedVersions;
    expect(parsed.pins['typescript']?.check).toBeNull();
    expect(parsed.pins['typescript']?.manualCheck).toBeTruthy();
  });

  it('leaves the wdio packages unpinned, so they resolve to the latest wdio as one set', () => {
    // They were held on wdio 9 while wdio-obsidian-service peered on `webdriverio ^9.18.1`. Its 3.5.0 admits
    // 10, and a gate case of both preset kinds passed on wdio 10, so they resolve like any package. A pin on
    // One of them alone would split the set: @wdio/globals 10 peers on expect-webdriverio ^8.
    for (const packageName of ['@wdio/cli', '@wdio/globals', '@wdio/local-runner', '@wdio/mocha-framework', 'expect-webdriverio']) {
      expect(PINNED_VERSIONS, packageName).not.toHaveProperty(packageName);
    }
  });

  it('clears the parse5 advisory wherever Solid, jest or the integration tests reach it', () => {
    for (const dependency of ['jest-environment-jsdom', 'obsidian-integration-testing', 'solid-js']) {
      expect(buildOverrides([new Dependency(dependency)])['parse5'], dependency).toBe('^8.1.1');
    }
  });

  // Yarn 1 fails the whole install on a range in a `resolutions` key.
  it('replaces only the minimatch 10 that jest reaches, and keeps the range key out of `resolutions`', () => {
    const dependencies = [new Dependency('jest')];
    expect(buildOverrides(dependencies)).toStrictEqual({ 'minimatch@^10.2.2': '^11.0.22' });
    expect(buildResolutions(dependencies)).toStrictEqual({});
    expect(buildPnpmOverrides(dependencies)).toStrictEqual({ 'minimatch@^10.2.2': '^11.0.22' });
  });

  // The pnpm 12 CLI deprecates `$<name>`, and it neither needs nor warns about the peer overrides.
  it('states every other override for pnpm with a literal spec', () => {
    const dependencies = [new Dependency('typescript'), new Dependency('eslint'), new Dependency('eslint-plugin-obsidianmd'), new Dependency('@parcel/config-default')];
    expect(buildPnpmOverrides(dependencies)).toStrictEqual({
      '@lezer/lr': '1.4.13',
      'eslint-plugin-n': '^17.24.0',
      'typescript': PINNED_VERSIONS['typescript']?.version
    });
  });

  // Forcing css-select 7 brings domutils 4, which breaks the cheerio that obsidian-integration-testing reaches, so the
  // Override belongs to the projects that build with rollup-plugin-postcss, and no framework project does.
  it('forces css-select only for rollup-plugin-postcss, which no framework project declares', () => {
    expect(buildOverrides([new Dependency('rollup-plugin-postcss')])['css-select']).toBe('^7.0.0');
    expect(buildOverrides([new Dependency('obsidian-integration-testing')])).not.toHaveProperty('css-select');
    for (const preset of ['all-in-one', 'demo', 'docs-showcase']) {
      for (const { settingValue } of STYLING_OPTIONS) {
        const { dependencies } = buildTemplate(makeAnswers({ bundler: 'rollup', preset, styling: settingValue }));
        expect(dependencies.map((dependency) => dependency.packageName), `${preset} ${settingValue}`).not.toContain('rollup-plugin-postcss');
      }
    }
  });

  it('excepts the domutils advisories only in a project that reaches cheerio', () => {
    const exceptions = JSON.parse(buildDependencyCheckExceptionsJson([new Dependency('obsidian-integration-testing')], new Date('2026-12-23'))) as Record<string, string>[];
    expect(exceptions.map((exception) => exception['advisory'])).toEqual(Object.keys(UNPATCHED_ADVISORIES));
    expect(exceptions[0]?.['expires']).toBe('2027-03-23');
  });

  // The `@lezer/lr` 1.4.14 release throws on the dialect parcel's package.json reader always passes.
  it('holds @lezer/lr below the release that breaks parcel, on parcel projects only, and documents it', () => {
    const dependencies = [new Dependency('@parcel/config-default')];
    expect(buildOverrides(dependencies)).toStrictEqual({ '@lezer/lr': '1.4.13' });
    expect(buildResolutions(dependencies)).toStrictEqual({ '@lezer/lr': '1.4.13' });
    const parsed = JSON.parse(buildPinnedVersionsJson(dependencies)) as ParsedPinnedVersions;
    expect(parsed.pins['@lezer/lr']).toMatchObject({ expect: '0.1.1', section: 'overrides' });
    expect(buildOverrides([new Dependency('webpack')])).not.toHaveProperty('@lezer/lr');
  });

  it('documents every advisory override it emits', () => {
    // An override and its justification correspond one to one, so an override that outlives
    // The advisory is visible rather than permanent.
    const parsed = JSON.parse(buildPinnedVersionsJson([new Dependency('obsidian-integration-testing')])) as ParsedPinnedVersions;
    for (const packageName of ['@puppeteer/browsers', 'deepmerge-ts']) {
      const pin = parsed.pins[packageName];
      expect(pin?.section, packageName).toBe('overrides');
      expect(pin?.why, packageName).toContain('GHSA-');
      expect(pin?.check, packageName).toContain('@wdio/utils');
    }
  });
});
