import { log } from '@clack/prompts';
import {
  maxSatisfying,
  minVersion,
  satisfies,
  subset,
  validRange
} from 'semver';

import type { Dependency } from './template-builder.ts';

/**
 * A dependency whose version cannot float, and the condition that justifies holding it there.
 *
 * Mirrors the shape of the `pinned-versions.json` the generated project ships, which is what makes an
 * otherwise invisible pin re-checkable on every dependency sweep.
 */
export interface PinnedVersion {
  /**
   * Command whose trimmed stdout is compared against `expect`, or `null` when no mechanical test exists.
   */
  readonly check: null | string;
  /**
   * The package `check` reads from. When it is absent from the project, `manualCheck` is emitted instead.
   */
  readonly checkRequires: null | string;
  /**
   * The value `check` is expected to print while the pin is still required.
   */
  readonly expect: null | string;
  /**
   * How to settle the pin by hand when `check` cannot run.
   */
  readonly manualCheck: null | string;
  /**
   * Whether the pin also needs an `overrides` entry to reach nested copies in the tree.
   */
  readonly needsOverride: boolean;
  /**
   * The `package.json` section the pin lives in.
   */
  readonly section: string;
  /**
   * The exact version to pin to.
   */
  readonly version: string;
  /**
   * The condition that justifies the pin, in enough detail to judge whether it still holds.
   */
  readonly why: string;
}

/**
 * Every version the generator refuses to let float, keyed by package name.
 *
 * A package listed here is pinned to `version` instead of being resolved from the registry, and gets an
 * entry in the generated `pinned-versions.json`.
 */
export const PINNED_VERSIONS: Record<string, PinnedVersion> = {
  '@babel/core': {
    check: 'node -e "const fs=require(\'node:fs\');process.stdout.write(JSON.parse(fs.readFileSync(\'node_modules/@rollup/plugin-babel/package.json\',\'utf8\')).peerDependencies[\'@babel/core\'])"',
    checkRequires: '@rollup/plugin-babel',
    expect: '^7.0.0',
    manualCheck: null,
    needsOverride: false,
    section: 'devDependencies',
    version: '^7.29.7',
    why: '@babel/core is only ever added alongside @rollup/plugin-babel, whose newest release still peers on `^7.0.0` while the registry tags 8.x as latest. Resolving latest therefore produced an `npm install` that fails outright with ERESOLVE for rollup with preact, react or solid. The check reads the peer range @rollup/plugin-babel itself declares, so the pin retires itself when that widens to ^8.'
  },
  '@babel/plugin-transform-react-jsx': {
    check: 'node -e "const fs=require(\'node:fs\');process.stdout.write(JSON.parse(fs.readFileSync(\'node_modules/@rollup/plugin-babel/package.json\',\'utf8\')).peerDependencies[\'@babel/core\'])"',
    checkRequires: '@rollup/plugin-babel',
    expect: '^7.0.0',
    manualCheck: null,
    needsOverride: false,
    section: 'devDependencies',
    version: '^7.29.7',
    why: 'Held on 7.x for the same reason as @babel/core, and it has to move as one set: 8.0.1 peers on `@babel/core@^8.0.0`, so pinning core to 7 without pinning this one just moves the ERESOLVE. Only ever added for rollup + preact, which is exactly where @rollup/plugin-babel forces 7.'
  },
  '@babel/preset-react': {
    check: 'node -e "const fs=require(\'node:fs\');process.stdout.write(JSON.parse(fs.readFileSync(\'node_modules/@rollup/plugin-babel/package.json\',\'utf8\')).peerDependencies[\'@babel/core\'])"',
    checkRequires: '@rollup/plugin-babel',
    expect: '^7.0.0',
    manualCheck: null,
    needsOverride: false,
    section: 'devDependencies',
    version: '^7.29.7',
    why: 'Held on 7.x for the same reason as @babel/core, and it has to move as one set: 8.0.1 peers on `@babel/core@^8.0.0`. Only ever added for rollup + react, which is exactly where @rollup/plugin-babel forces 7.'
  },
  '@babel/preset-typescript': {
    check: 'node -e "const fs=require(\'node:fs\');process.stdout.write(JSON.parse(fs.readFileSync(\'node_modules/@rollup/plugin-babel/package.json\',\'utf8\')).peerDependencies[\'@babel/core\'])"',
    checkRequires: '@rollup/plugin-babel',
    expect: '^7.0.0',
    manualCheck: null,
    needsOverride: false,
    section: 'devDependencies',
    version: '^7.29.7',
    why: 'Held on 7.x for the same reason as @babel/core, and it has to move as one set: 8.0.1 peers on `@babel/core@^8.0.0`. Only ever added for rollup + vue, which is exactly where @rollup/plugin-babel forces 7.'
  },
  '@codemirror/language': {
    check: null,
    checkRequires: null,
    expect: null,
    manualCheck: 'Must be the @codemirror/language release built against the @codemirror/state version Obsidian peers on. Bump it only together with @codemirror/state.',
    needsOverride: false,
    section: 'devDependencies',
    version: '6.12.4',
    why: 'Obsidian bundles its own CodeMirror. A @codemirror/language built against a different @codemirror/state duplicates the state package at runtime, and two copies of a CodeMirror facet do not interoperate.'
  },
  '@codemirror/state': {
    check: 'node -e "process.stdout.write(require(\'obsidian/package.json\').peerDependencies[\'@codemirror/state\'])"',
    checkRequires: 'obsidian',
    expect: '6.7.6',
    manualCheck: null,
    needsOverride: true,
    section: 'devDependencies',
    version: '6.7.6',
    why: 'obsidian peers on this exact version. Anything else fails npm install with ERESOLVE, and a second copy in the tree breaks editor extensions at runtime.'
  },
  '@codemirror/view': {
    check: 'node -e "process.stdout.write(require(\'obsidian/package.json\').peerDependencies[\'@codemirror/view\'])"',
    checkRequires: 'obsidian',
    expect: '6.43.13',
    manualCheck: null,
    needsOverride: true,
    section: 'devDependencies',
    version: '6.43.13',
    why: 'obsidian peers on this exact version. Anything else fails npm install with ERESOLVE, and a second copy in the tree breaks editor extensions at runtime.'
  },
  'moment': {
    check: 'node -e "process.stdout.write(require(\'obsidian/package.json\').dependencies[\'moment\'])"',
    checkRequires: 'obsidian',
    expect: '2.31.0',
    manualCheck: null,
    needsOverride: false,
    section: 'devDependencies',
    version: '2.31.0',
    why: 'Obsidian re-exports the moment it bundles, and the obsidian package depends on this exact version. Another version adds a second copy to the tree and type-checks against an API the running app does not have.'
  },
  'sass': {
    check: 'node -e "const fs=require(\'node:fs\');process.stdout.write(JSON.parse(fs.readFileSync(\'node_modules/vite/package.json\',\'utf8\')).peerDependencies.sass)"',
    checkRequires: 'vitest',
    expect: '^1.70.0',
    manualCheck: 'Held for vite, which vitest brings. A project without either can take sass 2, which sass-loader already accepts.',
    needsOverride: false,
    section: 'devDependencies',
    version: '^1.109.0',
    why: 'vite, which vitest depends on, peers on sass 1 only, so sass 2 beside it fails npm install with ERESOLVE. Move it together with sass-embedded.'
  },
  'sass-embedded': {
    check: 'node -e "const fs=require(\'node:fs\');const held=[\'esbuild-sass-plugin\',\'vite\'].map((name)=>\'node_modules/\'+name+\'/package.json\').filter((path)=>fs.existsSync(path)).some((path)=>!JSON.parse(fs.readFileSync(path,\'utf8\')).peerDependencies[\'sass-embedded\'].includes(\'^2.\'));process.stdout.write(held?\'sass-embedded 1 only\':\'sass-embedded 2 accepted\')"',
    checkRequires: null,
    expect: 'sass-embedded 1 only',
    manualCheck: null,
    needsOverride: false,
    section: 'devDependencies',
    version: '^1.109.0',
    why: 'vite and esbuild-sass-plugin both peer on sass-embedded 1 only, so sass-embedded 2 beside either fails npm install with ERESOLVE. The check reads the peer range of whichever of the two is installed.'
  },
  'solid-js': {
    check: 'node -e "const fs=require(\'node:fs\');process.stdout.write(JSON.parse(fs.readFileSync(\'node_modules/babel-preset-solid/package.json\',\'utf8\')).peerDependencies[\'solid-js\'])"',
    checkRequires: null,
    expect: '^1.9.16',
    manualCheck: null,
    needsOverride: false,
    section: 'devDependencies',
    version: '^1.9.21',
    why: 'Solid 2 moved the JSX types, solid-js/web and solid-js/jsx-runtime out of the package, and the released compilers still build for Solid 1: babel-preset-solid, which every bundler path reaches, peers on the range below, and so does vite-plugin-solid. The check reads that peer range, so the pin retires itself when a babel-preset-solid for Solid 2 is released as latest.'
  },
  'ts-loader': {
    check: 'node -e "process.stdout.write(require(\'typescript/package.json\').version)"',
    checkRequires: 'typescript',
    expect: '6.0.3',
    manualCheck: null,
    needsOverride: false,
    section: 'devDependencies',
    version: '^9.6.2',
    why: 'ts-loader 10 runs on the native TypeScript compiler API and peers on typescript 7.1.2 or later, while this project holds typescript on 6. ts-loader 9 is the last major that supports it. Move the two pins together.'
  },
  'typescript': {
    check: 'node -e "process.stdout.write(require(\'typescript-eslint/package.json\').peerDependencies.typescript)"',
    checkRequires: 'typescript-eslint',
    expect: '>=4.8.4 <6.1.0',
    manualCheck: 'TypeScript 7 (tsgo) is a native rewrite much of this toolchain has not migrated to. Re-check that every type-aware tool in the project supports 7 before lifting the pin.',
    needsOverride: true,
    section: 'devDependencies',
    version: '6.0.3',
    why: 'TypeScript 7 (tsgo) breaks this toolchain: typescript-eslint\'s parser crashes on the native API, so type-aware ESLint cannot run on 7. typescript-eslint peer-requires the range below, so 6.x is the last usable major.'
  }
};

/**
 * A package name the registry does not serve, and what came back when it was asked for.
 */
export interface MissingPackage {
  readonly packageName: string;
  readonly reason: string;
}

/**
 * An `overrides` entry for a package the project never declares, which {@link PINNED_VERSIONS} cannot express
 * because it pins versions of packages the project depends on directly. It clears an npm audit advisory
 * ({@link ADVISORY_OVERRIDES}) or steps back from a broken release ({@link REGRESSION_OVERRIDES}).
 */
export interface TransitiveOverride {
  /**
   * Command whose trimmed stdout is compared against `expect`, or `null` when no mechanical test exists.
   */
  readonly check: null | string;
  /**
   * The value `check` is expected to print while the override is still required.
   */
  readonly expect: null | string;
  /**
   * How to read the `check` result, and what would make the override droppable.
   */
  readonly manualCheck: null | string;
  /**
   * The direct dependencies whose subtree carries the package; the override is emitted when the project
   * declares ANY of them, and omitted entirely when it declares none.
   *
   * A list, not one name, because a vulnerable subtree can be reachable through more than one direct
   * dependency. While the `wdio-obsidian` answer was held on wdio 9, the wdio 9 subtree was reachable both
   * through `obsidian-integration-testing` and through `wdio-obsidian-service`, and naming only the first left
   * every `standalone` + wdio project with a permanently red `npm audit`.
   */
  readonly requires: readonly string[];
  /**
   * The spec to force every copy in the tree onto.
   */
  readonly spec: string;
  /**
   * The advisory or the breakage, why it cannot be fixed by bumping a direct dependency, and why this spec is safe.
   */
  readonly why: string;
}

/**
 * Overrides that clear an advisory reached only transitively, keyed by package name.
 *
 * `@puppeteer/browsers`, `deepmerge-ts` and `glob` hang off the webdriverio 9.27.0 that `obsidian-integration-testing`
 * pins exactly. The `wdio-obsidian` end-to-end answer brings its own wdio 10 tree, whose @wdio/utils declares
 * `@puppeteer/browsers ^3.2.1` and `deepmerge-ts ^8.0.0`, so it needs neither. It does need `css-what`, `parse5`,
 * `minimatch@^10.2.2` and `tar`, which wdio 10 and `wdio-obsidian-service` still reach. The same move retired the
 * `puppeteer-core` and `serialize-javascript` overrides that wdio 9 needed, because webdriverio 10's optional
 * `puppeteer-core` peer admits 25 and @wdio/mocha-framework 10's mocha 12 declares `serialize-javascript ^7.1.1`.
 *
 * `eslint-plugin-n` and `katex` hang off the linters: the first off `eslint-plugin-obsidianmd`, the second off
 * `markdownlint`, each declared by the matching answer and by `obsidian-dev-toolkit`. The real plugins carry all
 * five, and a framework project needs them because its `check:dependencies` fails on an advisory at any severity,
 * where the gate's own `npm audit` stops at `high`.
 */
export const ADVISORY_OVERRIDES: Record<string, TransitiveOverride> = {
  '@puppeteer/browsers': {
    check: 'node -e "const fs=require(\'node:fs\');const path=[\'node_modules/obsidian-integration-testing/node_modules/@wdio/utils/package.json\',\'node_modules/@wdio/utils/package.json\'].find((candidate)=>fs.existsSync(candidate));process.stdout.write(JSON.parse(fs.readFileSync(path,\'utf8\')).dependencies[\'@puppeteer/browsers\'])"',
    expect: '^2.2.0',
    manualCheck: 'The check reads the range declared by the @wdio/utils that obsidian-integration-testing reaches, nested under it when the project also has the wdio-obsidian answer\'s wdio 10, not a version, because that range is what makes the override necessary. When it moves to ^3 or later, @wdio/utils no longer pulls extract-zip in and both this override and this entry can go.',
    requires: ['obsidian-integration-testing'],
    spec: '^3.2.1',
    why: 'Clears GHSA-jmr9-qjv8-65gv (extract-zip unvalidated symlink path traversal). extract-zip is vulnerable at every published version, so there is nothing to override it to, and the direct dependency cannot be bumped either: obsidian-integration-testing pins webdriverio 9.27.0 exactly, whose @wdio/utils reaches extract-zip through @puppeteer/browsers ^2.x. @puppeteer/browsers@3 replaced extract-zip with modern-tar, so forcing 3.x on @wdio/utils, the only consumer left on 2.x, removes the subtree. @wdio/utils imports only install, canDownload, resolveBuildId, detectBrowserPlatform, Browser, ChromeReleaseChannel, computeExecutablePath and the InstallOptions type, all still exported by 3.x, and both packages are ESM-only. Never take the `npm audit fix --force` remedy: it downgrades obsidian-integration-testing to 1.1.2.'
  },
  'css-select': {
    check: 'node -e "const fs=require(\'node:fs\');process.stdout.write(JSON.parse(fs.readFileSync(\'node_modules/svgo/package.json\',\'utf8\')).dependencies[\'css-select\'])"',
    expect: '^4.1.3',
    manualCheck: 'The check reads the css-select range declared by the svgo that rollup-plugin-postcss reaches, which is what forces the override. When it moves to ^7 or later, or rollup-plugin-postcss drops cssnano, the override and this entry can go.',
    requires: ['rollup-plugin-postcss'],
    spec: '^7.0.0',
    why: 'Clears GHSA-42h4-gpjh-8xhf and the other domutils advisories of 2026-12-22, patched only in domutils 4.1, and the css-what ones patched in 8.1. rollup-plugin-postcss 4.0.2, its latest release, reaches both through cssnano 5 and svgo 2, whose css-select 4 declares domutils ^2 and css-what ^6, so no direct bump reaches them. css-select 7 declares the patched majors. svgo passes css-select its own adapter, so nothing calls the isTag function that domutils 4 removed: svgo 2.8.4 inlines the styles of an SVG with class and child selectors correctly under it.'
  },
  'css-what': {
    check: 'node -e "const fs=require(\'node:fs\');process.stdout.write(JSON.parse(fs.readFileSync(\'node_modules/cheerio-select/package.json\',\'utf8\')).dependencies[\'css-what\'])"',
    expect: '^6.1.0',
    manualCheck: 'The check reads the css-what range declared by the cheerio-select that webdriverio reaches. When it moves to ^8.1 or later, the override and this entry can go.',
    requires: ['@wdio/cli', 'obsidian-integration-testing'],
    spec: '^8.1.0',
    why: 'Clears GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942 and GHSA-9j36-46c5-8qff in css-what before 8.1. webdriverio, both the 9.27.0 that obsidian-integration-testing pins and the 10 that @wdio/cli brings, reaches css-what ^6.1.0 through cheerio and cheerio-select 2.1.0, its latest release, so no direct bump reaches it. css-what 8 is an ES module only, which Node loads through require, and the real plugins carry the same override.'
  },
  'deepmerge-ts': {
    check: 'node -e "const fs=require(\'node:fs\');const path=[\'node_modules/obsidian-integration-testing/node_modules/@wdio/utils/package.json\',\'node_modules/@wdio/utils/package.json\'].find((candidate)=>fs.existsSync(candidate));process.stdout.write(JSON.parse(fs.readFileSync(path,\'utf8\')).dependencies[\'deepmerge-ts\'])"',
    expect: '^7.0.3',
    manualCheck: 'The check reads the range declared by the @wdio/utils that obsidian-integration-testing reaches, nested under it when the project also has a newer wdio, which is what forces the override. When it moves to ^8 or later the override and this entry can go. Before lifting it, re-run the deepmergeCustom probe: @wdio/config passes a `mergeArrays` handler that reads `meta.key`, and that is the API 8.0.0 renamed.',
    requires: ['obsidian-integration-testing'],
    spec: '^8.0.2',
    why: 'Clears GHSA-ggr8-5vv4-36mx (stack exhaustion merging recursive object graphs), patched in 8.0.0. @wdio/utils declares ^7.0.3 up to 9.30, and obsidian-integration-testing pins webdriverio 9.27.0, so no direct bump reaches it and `npm audit fix --force` only offers a downgrade of obsidian-integration-testing to 1.1.2. The forced major is safe for these consumers: 8.0.0 breaks by renaming the mergeInfo system and aligning the customization shorthand, and both surfaces were measured to behave identically on 7.1.6 and 8.0.1 in the exact shapes the tree uses -- @wdio/config\'s `deepmergeCustom` with a `mergeArrays` handler reading `meta.key` and returning `utils.actions.defaultMerge`, and webdriver\'s `deepmergeCustom({ mergeArrays: false })`. A scan of the whole installed tree found no other binding than `deepmerge` and `deepmergeCustom`.'
  },
  'eslint-plugin-n': {
    check: 'node -e "const fs=require(\'node:fs\');const path=[\'node_modules/eslint-plugin-obsidianmd/node_modules/@microsoft/eslint-plugin-sdl/package.json\',\'node_modules/@microsoft/eslint-plugin-sdl/package.json\'].find((candidate)=>fs.existsSync(candidate));process.stdout.write(JSON.parse(fs.readFileSync(path,\'utf8\')).dependencies[\'eslint-plugin-n\'])"',
    expect: '17.10.3',
    manualCheck: 'The check reads the exact eslint-plugin-n version that @microsoft/eslint-plugin-sdl pins, which is what forces the override. When it reaches 17.24.0 or later, the override and this entry can go.',
    requires: ['@mnaoumov/obsidian-dev-toolkit', 'eslint-plugin-obsidianmd'],
    spec: '^17.24.0',
    why: 'Clears GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4 (minimatch regular expression denial of service) on the minimatch 9 that eslint-plugin-n 17.10.3 reaches. eslint-plugin-obsidianmd depends on @microsoft/eslint-plugin-sdl, which pins eslint-plugin-n 17.10.3 exactly, so no direct bump reaches it. eslint-plugin-n 17.24.0 is the same major and no longer depends on minimatch, and the real plugins carry the same override.'
  },
  'glob': {
    check: 'node -e "const fs=require(\'node:fs\');const path=[\'node_modules/obsidian-integration-testing/node_modules/@wdio/config/package.json\',\'node_modules/@wdio/config/package.json\'].find((candidate)=>fs.existsSync(candidate));process.stdout.write(JSON.parse(fs.readFileSync(path,\'utf8\')).dependencies.glob)"',
    expect: '^10.2.2',
    manualCheck: 'The check reads the glob range declared by the @wdio/config that obsidian-integration-testing reaches, which is what forces the override. When it moves to ^11 or later, check archiver-utils too, the other consumer still on ^10, before the override and this entry go.',
    requires: ['obsidian-integration-testing'],
    spec: '^15.0.0',
    why: 'Clears GHSA-3g3m-2fjr-6pw4 and GHSA-c6wh-w8c3-cv3g in glob 10, and with them the minimatch 9 advisories that glob 10 reaches. obsidian-integration-testing pins webdriverio 9.27.0 exactly, whose @wdio/config and archiver-utils both declare glob ^10, so no direct bump reaches it. glob 15 still exports the glob and sync functions both consumers call, from a CommonJS build as well as an ES module one, and the real plugins carry the same override.'
  },
  'katex': {
    check: 'node -e "const fs=require(\'node:fs\');const path=[\'node_modules/markdownlint/node_modules/micromark-extension-math/package.json\',\'node_modules/micromark-extension-math/package.json\'].find((candidate)=>fs.existsSync(candidate));process.stdout.write(JSON.parse(fs.readFileSync(path,\'utf8\')).dependencies.katex)"',
    expect: '^0.16.0',
    manualCheck: 'The check reads the katex range that micromark-extension-math declares, which is what forces the override. When it admits 0.19 or later, the override and this entry can go.',
    requires: ['@mnaoumov/obsidian-dev-toolkit', 'markdownlint'],
    spec: '^0.19.1',
    why: 'Clears GHSA-238p-pmpm-9mq7 (low) in katex 0.16. markdownlint reaches it through micromark-extension-math, which declares ^0.16.0, a range that on a 0.x package excludes every later minor. Forcing 0.19 is safe because markdownlint uses only the math syntax extension and never calls the katex renderer, and the real plugins carry the same override.'
  },
  'minimatch@^10.2.2': {
    check: 'node -e "const fs=require(\'node:fs\');const path=[\'node_modules/test-exclude/package.json\',\'node_modules/mocha/package.json\'].find((candidate)=>fs.existsSync(candidate));process.stdout.write(JSON.parse(fs.readFileSync(path,\'utf8\')).dependencies.minimatch)"',
    expect: '^10.2.2',
    manualCheck: 'The check reads the minimatch range declared by the first consumer the project has: the test-exclude that jest reaches through babel-plugin-istanbul, or the mocha of @wdio/mocha-framework. When it moves to ^11 or later, check the other one and the readdir-glob that webdriverio reaches through archiver, and then the override and this entry can go.',
    requires: ['@wdio/cli', '@wdio/mocha-framework', 'jest'],
    spec: '^11.0.22',
    why: 'Clears GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4 in minimatch 10, patched only in 11.0.8. jest 30.5 reaches it through babel-plugin-istanbul 8 and test-exclude 7, @wdio/mocha-framework 10 through mocha 12, and @wdio/cli 10 through the readdir-glob 3 of archiver. Each declares ^10.2.2, so no direct bump reaches it. The key names that range, because a plain minimatch override would also replace the 3 and 5 copies, whose consumers call the default export that later majors dropped. test-exclude calls only the named minimatch function, and matches the same files under 11. mocha and readdir-glob use only the named minimatch and Minimatch exports too, which 11 keeps.'
  },
  'parse5': {
    check: 'node -e "const fs=require(\'node:fs\');const path=[\'node_modules/cheerio/package.json\',\'node_modules/babel-plugin-jsx-dom-expressions/package.json\',\'node_modules/jest-environment-jsdom/node_modules/jsdom/package.json\',\'node_modules/jsdom/package.json\'].find((candidate)=>fs.existsSync(candidate));process.stdout.write(JSON.parse(fs.readFileSync(path,\'utf8\')).dependencies.parse5.match(/[0-9]+/)[0])"',
    expect: '7',
    manualCheck: 'The check reads the parse5 major declared by the first consumer the project has: the cheerio that webdriverio reaches, the JSX compiler of babel-preset-solid, or the jsdom of jest-environment-jsdom. When it reads 8, check the other two, and then the override and this entry can go.',
    requires: ['@wdio/cli', 'jest-environment-jsdom', 'obsidian-integration-testing', 'solid-js'],
    spec: '^8.1.1',
    why: 'Clears GHSA-wp8c-jm64-5g84 (high, denial of service through incorrect low-surrogate pairing) in parse5 7, patched in 8.1.1. Every consumer declares parse5 ^7 in its latest usable release, so no direct bump reaches it. parse5 8 is an ES module only, which Node loads through require, and it keeps the parse, parseFragment and serialize functions they call. The real plugins carry the same override.'
  },
  'tar': {
    check: 'node -e "const fs=require(\'node:fs\');process.stdout.write(JSON.parse(fs.readFileSync(\'node_modules/wdio-obsidian-service/package.json\',\'utf8\')).dependencies.tar)"',
    expect: '^7.5.3',
    manualCheck: 'The check reads the tar range declared by wdio-obsidian-service, the only consumer of tar in the project. When it moves to ^8 or later, the override and this entry can go.',
    requires: ['wdio-obsidian-service'],
    spec: '^8.2.3',
    why: 'Clears GHSA-7c32-79xj-j3jp and the other tar advisories, most of them high, patched only in tar 8. wdio-obsidian-service 3.5.0, its latest release, declares ^7.5.3, and no tar 7 release is patched, so no direct bump reaches it. tar 8 is a new API, but the service makes one call, create without a file, to upload files to an Android device, and it only iterates over the result. tar 8 returns a web stream there, which iterates the same way: the upload loop of 3.5.0, run on tar 7.5.24 and on tar 8.2.3, gave archives that extract to the same files.'
  }
};

/**
 * Overrides that hold a package reached only transitively below a release that breaks its consumer, keyed by
 * package name.
 *
 * Like {@link ADVISORY_OVERRIDES} the spec is literal, because the project declares no spec of its own to reuse.
 */
export const REGRESSION_OVERRIDES: Record<string, TransitiveOverride> = {
  '@lezer/lr': {
    check: 'node -e "const fs=require(\'node:fs\');process.stdout.write(JSON.parse(fs.readFileSync(\'node_modules/@mischnic/json-sourcemap/package.json\',\'utf8\')).version)"',
    expect: '0.1.1',
    manualCheck: 'The check reads the installed @mischnic/json-sourcemap version. A newer one is expected to stop passing the undefined dialect: remove the override, run the build, and drop this entry if it passes. See https://github.com/mischnic/json-sourcemap/issues/2.',
    requires: ['@parcel/config-default'],
    spec: '1.4.13',
    why: '@lezer/lr 1.4.14 throws on a dialect the grammar does not define, where 1.4.13 ignored it. Parcel reads package.json through @mischnic/json-sourcemap 0.1.1, its latest release, which always asks for a json dialect its grammar lacks, so every parcel build fails with "Undefined dialect json specified". 1.4.13 is the last release without the check. Nothing here bundles it: Obsidian supplies @lezer/lr at runtime.'
  }
};

/**
 * An `overrides` entry that points a package's peer edges at the project's own copy, with npm's `$<name>` shorthand.
 */
export interface PeerOverride {
  /**
   * Command whose trimmed stdout is compared against `expect`, or `null` when no mechanical test exists.
   */
  readonly check: null | string;
  /**
   * The value `check` is expected to print while the override is still required.
   */
  readonly expect: null | string;
  /**
   * How to read the `check` result, and what would make the override droppable.
   */
  readonly manualCheck: null | string;
  /**
   * The direct dependencies whose subtree carries the stale peer range, as in {@link TransitiveOverride.requires}.
   *
   * The override is emitted only when the project also declares the overridden package itself, because `$<name>`
   * names the project's own spec and npm refuses the shorthand for a package the project does not declare.
   */
  readonly requires: readonly string[];
  /**
   * The stale peer range, why no direct bump clears it, and why the project's own version is safe there.
   */
  readonly why: string;
}

/**
 * Overrides that make a nested package accept the project's own copy of a peer, keyed by the peer's name.
 *
 * Unlike {@link ADVISORY_OVERRIDES}, these clear no advisory: they clear the `npm warn ERESOLVE overriding peer
 * dependency` lines that `npm ci` prints when a nested package peers on an older major than the project resolves.
 * A framework project's `check:dependencies` fails on any `npm warn` from `npm ci --dry-run`, so each of those
 * warnings is a red gate on a fresh project. The real plugins carry the same `$eslint` override.
 *
 * Yarn and pnpm do not warn about a peer range this way, and the `$<name>` shorthand means nothing to yarn, so these
 * are restated neither in `resolutions` nor in `pnpm-workspace.yaml`.
 */
export const PEER_OVERRIDES: Record<string, PeerOverride> = {
  eslint: {
    check: 'node -e "const fs=require(\'node:fs\');const path=[\'node_modules/eslint-plugin-obsidianmd/node_modules/@microsoft/eslint-plugin-sdl/package.json\',\'node_modules/@microsoft/eslint-plugin-sdl/package.json\'].find((candidate)=>fs.existsSync(candidate));process.stdout.write(JSON.parse(fs.readFileSync(path,\'utf8\')).peerDependencies.eslint)"',
    expect: '^9',
    manualCheck: 'The check reads the eslint peer range of the @microsoft/eslint-plugin-sdl that eslint-plugin-obsidianmd reaches. When it admits the project\'s eslint major, check the eslint peer ranges of eslint-plugin-import and eslint-plugin-react in the same subtree too, and then the override and this entry can go.',
    requires: ['@mnaoumov/obsidian-dev-toolkit', 'eslint-plugin-obsidianmd'],
    why: 'eslint-plugin-obsidianmd 0.6.0 depends on eslint-plugin-import 2.32.0 and @microsoft/eslint-plugin-sdl 1.1.0, which brings eslint-plugin-react 7.37.3, and all three peer on eslint 9 at most, while the project resolves eslint 10. npm installs them anyway and prints an ERESOLVE warning per edge, which fails check:dependencies. No release of the three admits eslint 10, so the override points their peer edge at the project\'s own eslint. The shared ESLint config loads all three under eslint 10 in every real plugin, and the real plugins carry the same override.'
  }
};

/**
 * An advisory with no patched release, which the gate lets through and a framework project lists as an exception.
 */
export interface UnpatchedAdvisory {
  /**
   * The package with the advisory, how the project reaches it, and why nothing can clear it.
   */
  readonly reason: string;
  /**
   * The direct dependencies whose subtree carries the advisory, as in {@link TransitiveOverride.requires}.
   *
   * `typescript-dev-toolkit`'s dependency check fails a live exception that covers no finding, so an exception is
   * emitted only into a project that reaches its advisory.
   */
  readonly requires: readonly string[];
}

const UNPATCHED_DOMUTILS: UnpatchedAdvisory = {
  reason: 'domutils 3 has no patched release; the fix is only in 4.1.0. The copies come from a dev dependency alone (obsidian-integration-testing -> webdriverio -> cheerio). Overriding them to 4 breaks cheerio: cheerio-select 2.1.0, its latest, calls isTag, which 4.0.0 removed.',
  requires: ['obsidian-integration-testing']
};

/**
 * Advisories that no override can clear, keyed by GHSA id.
 *
 * The gate tier fails `npm audit` at `high`, and an advisory with no patched release is high in every
 * project that reaches it: npm then reports each package between it and the project as high too, so one
 * advisory reads as seven. Listing it here lets the gate pass on it while still failing on any other
 * high advisory, and puts an exception for it in a framework project's `dependency-check-exceptions.json`.
 * Remove an entry once a patched release exists, and add the override for it to {@link ADVISORY_OVERRIDES} instead.
 *
 * The six are the `domutils` advisories of 2026-12-22, which share one cause and one way out.
 */
export const UNPATCHED_ADVISORIES: Record<string, UnpatchedAdvisory> = {
  'GHSA-42h4-gpjh-8xhf': UNPATCHED_DOMUTILS,
  'GHSA-5pwf-qwq7-cwxj': UNPATCHED_DOMUTILS,
  'GHSA-67qx-9g9r-35qr': UNPATCHED_DOMUTILS,
  'GHSA-f3vc-4w2g-4762': UNPATCHED_DOMUTILS,
  'GHSA-pvqx-4ghw-x6gp': UNPATCHED_DOMUTILS,
  'GHSA-qx47-vpjg-465w': UNPATCHED_DOMUTILS
};

/**
 * How long an emitted dependency check exception covers its advisory, counted from the day the project is generated.
 *
 * `typescript-dev-toolkit`'s dependency check fails an expired exception's advisory again, so the date is when the
 * project's owner re-checks whether a patched release has shipped. Ninety days is a quarter: long enough that a fresh
 * project does not turn red within its first weeks, short enough that the advisory is not forgotten.
 */
const DEPENDENCY_CHECK_EXCEPTION_DAYS = 90;
const MILLISECONDS_PER_DAY = 86_400_000;
const ISO_DATE_LENGTH = 10;

/**
 * Builds the emitted `dependency-check-exceptions.json`: one entry per advisory in {@link UNPATCHED_ADVISORIES} that
 * `dependencies` reach, each expiring {@link DEPENDENCY_CHECK_EXCEPTION_DAYS} days after `today`.
 *
 * @param dependencies - The project's declared dependencies.
 * @param today - The day the project is generated.
 * @returns The file's content, ending in a newline.
 */
export function buildDependencyCheckExceptionsJson(dependencies: readonly Dependency[], today: Date): string {
  const expires = new Date(today.getTime() + DEPENDENCY_CHECK_EXCEPTION_DAYS * MILLISECONDS_PER_DAY).toISOString().slice(0, ISO_DATE_LENGTH);
  const exceptions = Object.entries(UNPATCHED_ADVISORIES)
    .filter(([, unpatched]) => unpatched.requires.some((packageName) => hasPackage(dependencies, packageName)))
    .map(([advisory, unpatched]) => ({ advisory, expires, reason: unpatched.reason }));
  return `${JSON.stringify(exceptions, null, JSON_INDENT_SPACES)}
`;
}

// The same source `@mnaoumov/obsidian-dev-toolkit/version` reads when it stamps `minAppVersion` on a
// Release, so the scaffold and the project's first `npm run release` agree on where the number comes from.
const DESKTOP_RELEASES_JSON_URL = 'https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/desktop-releases.json';
/**
 * The `minAppVersion` used when the lookup below fails, which is the offline path.
 *
 * `1.13.0` is the lowest version the scaffolded code runs on: the `standalone` settings tab is built from
 * `getSettingDefinitions()` alone, which that release introduced. Claiming less would install the plugin where
 * its settings tab renders empty; claiming more would invent a number. The project's first `npm run release`
 * overwrites it with the real latest.
 */
export const FALLBACK_MIN_APP_VERSION = '1.13.0';

const FALLBACK_VERSION = 'latest';
const JSON_INDENT_SPACES = 2;
const REGISTRY_URL = 'https://registry.npmjs.org';

/**
 * Simultaneous registry lookups during a package-existence sweep. Polite, and fast enough at this size.
 */
const REGISTRY_CONCURRENCY = 10;

const NOT_FOUND = 404;

/**
 * The registry's small packument, which lists the versions without every version's whole manifest.
 */
const ABBREVIATED_PACKUMENT_MEDIA_TYPE = 'application/vnd.npm.install-v1+json';

/**
 * The toolkits whose own declared ranges hold the project's copy of every package they share with it, first
 * one first.
 *
 * Each toolkit is released on its own, so a package's `latest` can be a major a toolkit has not adopted yet.
 * Resolving the two independently is how `@mnaoumov/typescript-dev-toolkit` 6.0.0 reached a fresh project
 * beside the 5.x that obsidian-dev-toolkit 7.4.0 declares: two copies, and `wrapCliTask` from one rejected the
 * `dev()` typed against the other, so `npm run build` failed out of the box. obsidian-dev-toolkit comes first
 * because it declares typescript-dev-toolkit, so the second toolkit's version is held by the first.
 *
 * obsidian-lib is the third: obsidian-dev-toolkit holds its version, and its own peer ranges hold the rest. On
 * 2026-11-19 obsidian-dev-toolkit 12.2.0 admitted `obsidian-integration-testing` 17 or 18 while obsidian-lib 11.0.0
 * admitted only 17, so taking the toolkit's range alone gave 18.1.0 and every npm install failed ERESOLVE. A package
 * several of them declare is held inside every range declared for it.
 */
export const CONSTRAINING_PACKAGES: readonly string[] = [
  '@mnaoumov/obsidian-dev-toolkit',
  '@mnaoumov/typescript-dev-toolkit',
  '@mnaoumov/obsidian-lib'
];

/**
 * One thing {@link resolveVersions} has to tell the user.
 */
export interface VersionNote {
  readonly level: 'info' | 'warn';
  readonly message: string;
}

/**
 * Where {@link resolveVersions} sends its {@link VersionNote}s.
 */
export type VersionNoteReporter = (note: VersionNote) => void;

interface AbbreviatedPackument {
  readonly versions?: Record<string, unknown>;
}

interface DesktopReleasesJson {
  readonly latestVersion?: string;
}

interface LatestPackument {
  readonly version: string;
}

interface PackageManifest {
  readonly dependencies?: Record<string, string>;
  readonly peerDependencies?: Record<string, string>;
}

interface Resolution {
  /**
   * The registry's `latest` when the constraint held the package below it, otherwise `null`.
   */
  readonly heldBelow: null | string;
  /**
   * The toolkit whose range held the package, otherwise `null`.
   */
  readonly heldBy: null | string;
  readonly spec: string;
  /**
   * The concrete version the spec was built from.
   */
  readonly version: string;
}

/**
 * The range a toolkit declares for a package, and which toolkit declares it.
 */
interface VersionConstraint {
  readonly by: string;
  readonly range: string;
}

/**
 * The `overrides` block for a project built from `dependencies`.
 *
 * Uses npm's `$<name>` shorthand, which reuses the spec already declared for that package, so the pin is
 * stated once and every nested copy in the tree is forced onto it.
 */
export function buildOverrides(dependencies: readonly Dependency[]): Record<string, string> {
  const overrides: Record<string, string> = {};
  for (const packageName of getPinnedPackageNames(dependencies)) {
    if (PINNED_VERSIONS[packageName]?.needsOverride) {
      overrides[packageName] = `$${packageName}`;
    }
  }
  for (const [packageName, transitiveOverride] of getTransitiveOverrides(dependencies)) {
    // A literal spec, not the `$<name>` shorthand: there is no declared spec to reuse, which is the whole
    // Reason these cannot go in the pin table.
    overrides[packageName] = transitiveOverride.spec;
  }
  for (const [packageName] of getPeerOverrides(dependencies)) {
    overrides[packageName] = `$${packageName}`;
  }
  return overrides;
}

/**
 * Renders the `pinned-versions.json` for a project built from `dependencies`.
 *
 * Only pins whose package is actually present are emitted, so the file never claims a pin the
 * `package.json` next to it does not carry.
 */
export function buildPinnedVersionsJson(dependencies: readonly Dependency[]): string {
  const pins: Record<string, unknown> = {};

  for (const packageName of getPinnedPackageNames(dependencies)) {
    const pin = PINNED_VERSIONS[packageName];
    if (!pin) {
      continue;
    }
    const canCheck = pin.check !== null && (pin.checkRequires === null || hasPackage(dependencies, pin.checkRequires));
    pins[packageName] = canCheck
      ? {
        check: pin.check,
        expect: pin.expect,
        section: pin.section,
        why: pin.why
      }
      : {
        check: null,
        manualCheck: pin.manualCheck ?? pin.why,
        section: pin.section,
        why: pin.why
      };
  }

  for (const [packageName, transitiveOverride] of getTransitiveOverrides(dependencies)) {
    pins[packageName] = {
      check: transitiveOverride.check,
      expect: transitiveOverride.expect,
      manualCheck: transitiveOverride.manualCheck,
      section: 'overrides',
      why: transitiveOverride.why
    };
  }

  for (const [packageName, peerOverride] of getPeerOverrides(dependencies)) {
    pins[packageName] = {
      check: peerOverride.check,
      expect: peerOverride.expect,
      manualCheck: peerOverride.manualCheck,
      section: 'overrides',
      why: peerOverride.why
    };
  }

  const content = {
    comment: [
      'Release conditions for every exact-pinned version in package.json (dependencies, devDependencies and',
      'overrides), plus every override added to clear an npm audit advisory, or to step back from a broken',
      'release, in a package reached only transitively.',
      'An exact pin is invisible to a caret-range dependency sweep, so nothing would ever remind you',
      'that a pin is stale. This file is what makes that check happen: run each `check` and compare its trimmed',
      'stdout to `expect`. Equal means the pin is still required; different means the condition that justified it',
      'has changed and the pin should be re-examined. `check: null` means no mechanical test exists - follow',
      '`manualCheck` instead. Every exact pin belongs here, and every entry must name a package that is actually',
      'present in the declared section.'
    ],
    pins
  };

  return `${JSON.stringify(content, null, JSON_INDENT_SPACES)}\n`;
}

/**
 * The same forcing, spelled the way pnpm reads it, for the `overrides` map of `pnpm-workspace.yaml`.
 *
 * pnpm 12 reads neither `overrides` nor `resolutions` from `package.json`, so without this map a pnpm project
 * installs exactly the versions the overrides exist to avoid.
 *
 * Specs are literal here: pnpm still expands `$<name>`, but 12 prints a deprecation warning for it on every
 * install. A range key such as `minimatch@^10.2.2` is kept, because pnpm matches it against the range a consumer
 * declares, as npm does. The {@link PEER_OVERRIDES} are left out for the reason given there.
 */
export function buildPnpmOverrides(dependencies: readonly Dependency[]): Record<string, string> {
  const overrides: Record<string, string> = {};
  for (const [packageName, spec] of Object.entries(buildOverrides(dependencies))) {
    if (Object.hasOwn(PEER_OVERRIDES, packageName)) {
      continue;
    }
    overrides[packageName] = spec.startsWith('$') ? PINNED_VERSIONS[spec.slice(1)]?.version ?? spec : spec;
  }
  return overrides;
}

/**
 * The same forcing, spelled the way yarn reads it.
 *
 * `overrides` is npm's field and **yarn ignores it entirely**, so a yarn project got no forcing at all:
 * `@codemirror/view` brought its own nested `@codemirror/state`, and the two copies of a CodeMirror
 * facet do not interoperate -- which surfaced as `Type 'RangeSet<Decoration>' is not assignable to type
 * 'DecorationSet'` against two different `@codemirror/state` paths. Both blocks are emitted for every
 * project rather than only for the chosen package manager: which tool installs a checkout is not a
 * property of the checkout, and each manager ignores the field that is not its own.
 *
 * Specs are literal here. npm's `$<name>` shorthand means nothing to yarn, which would read it as a
 * version string.
 *
 * An override keyed by a range, such as `minimatch@^10.2.2`, is left out: yarn 1 reads the range as part of the
 * version and fails the whole install.
 */
export function buildResolutions(dependencies: readonly Dependency[]): Record<string, string> {
  return Object.fromEntries(Object.entries(buildPnpmOverrides(dependencies)).filter(([packageName]) => packageName.lastIndexOf('@') <= 0));
}

/**
 * The latest public desktop Obsidian version, for the generated `manifest.json`'s `minAppVersion`.
 *
 * Falls back to the lowest version the scaffolded code runs on when the lookup fails, so generating
 * offline still produces a valid manifest.
 */
export async function fetchLatestObsidianVersion(): Promise<string> {
  try {
    const response = await fetch(DESKTOP_RELEASES_JSON_URL);
    if (!response.ok) {
      return FALLBACK_MIN_APP_VERSION;
    }
    const desktopReleasesJson = await response.json() as DesktopReleasesJson;
    return desktopReleasesJson.latestVersion ?? FALLBACK_MIN_APP_VERSION;
  } catch {
    return FALLBACK_MIN_APP_VERSION;
  }
}

export async function fetchLatestVersion(packageName: string): Promise<null | string> {
  try {
    const response = await fetch(`${REGISTRY_URL}/${packageName}/latest`);
    if (!response.ok) {
      return null;
    }
    const packument = await response.json() as LatestPackument;
    return packument.version;
  } catch {
    return null;
  }
}

/**
 * The version the registry currently tags `latest` for `packageName`, or `null` when the lookup fails.
 */
/**
 * Reports which of the given package names the registry has no record of.
 *
 * A 404 is distinguished from a failed lookup deliberately. {@link resolveVersions} falls back to the
 * literal `latest` whenever it cannot reach the registry, so that generating offline still produces a
 * working `package.json` -- which also means a package name that resolves to nothing lands there
 * looking perfectly ordinary and fails only at `npm install`. That is exactly how
 * `esbuild-plugin-preact`, a package that has never existed on npm, reached every preact project the
 * generator produced.
 */
export async function findMissingPackages(packageNames: readonly string[]): Promise<MissingPackage[]> {
  const missing: MissingPackage[] = [];
  const queue = [...packageNames];

  async function worker(): Promise<void> {
    for (let packageName = queue.pop(); packageName !== undefined; packageName = queue.pop()) {
      const reason = await lookUpPackage(packageName);
      if (reason !== null) {
        missing.push({ packageName, reason });
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(REGISTRY_CONCURRENCY, queue.length) }, () => worker()));
  return missing.sort((a, b) => a.packageName.localeCompare(b.packageName));
}

/**
 * Logs one {@link VersionNote} through `clack` at its level.
 */
export function logVersionNote(note: VersionNote): void {
  log[note.level](note.message);
}

/**
 * Resolves every dependency to a concrete `package.json` spec.
 *
 * An explicit version passed to `addPackage` wins, then the pin table, then the registry's current
 * `latest` as a caret range. A package one of the {@link CONSTRAINING_PACKAGES} also declares is held inside
 * the range that toolkit declares for it, so the project and the toolkit share one copy. A registry lookup that
 * fails falls back to the literal `latest` so the generator still works offline.
 *
 * What it has to say about a held package or a failed lookup goes to `report`, which logs it at once by default.
 * A caller running a spinner around the call collects the notes and logs them after the spinner stops instead:
 * a log line written over a running spinner leaves the spinner's frame on the line above it.
 */
export async function resolveVersions(
  dependencies: readonly Dependency[],
  report: VersionNoteReporter = logVersionNote
): Promise<Map<string, string>> {
  const resolved = new Map<string, string>();
  const unresolved: string[] = [];

  for (const dependency of dependencies) {
    if (dependency.version !== null) {
      resolved.set(dependency.packageName, dependency.version);
      continue;
    }

    const pin = PINNED_VERSIONS[dependency.packageName];
    if (pin) {
      resolved.set(dependency.packageName, pin.version);
      continue;
    }

    unresolved.push(dependency.packageName);
  }

  const failed: string[] = [];
  const constraints = new Map<string, readonly VersionConstraint[]>();

  function record(packageName: string, resolution: null | Resolution): void {
    if (resolution === null) {
      failed.push(packageName);
      resolved.set(packageName, FALLBACK_VERSION);
      return;
    }
    resolved.set(packageName, resolution.spec);
    if (resolution.heldBelow !== null) {
      report({
        level: 'info',
        message: `Holding ${packageName} on ${resolution.spec}, inside the range declared by ${resolution.heldBy ?? ''}, rather than the latest ${resolution.heldBelow}.`
      });
    }
  }

  // The toolkits go first and one at a time, because each one's own version may be held by the one before it,
  // And the manifest of the version chosen is what holds everything after it.
  for (const constrainer of CONSTRAINING_PACKAGES) {
    if (!unresolved.includes(constrainer)) {
      continue;
    }
    const resolution = await resolveWithin(constrainer, constraints.get(constrainer));
    record(constrainer, resolution);
    if (resolution === null) {
      continue;
    }
    const manifest = await fetchManifest(constrainer, resolution.version);
    for (const [packageName, range] of Object.entries({ ...manifest?.peerDependencies, ...manifest?.dependencies })) {
      constraints.set(packageName, [...(constraints.get(packageName) ?? []), { by: constrainer, range }]);
    }
  }

  const rest = unresolved.filter((packageName) => !CONSTRAINING_PACKAGES.includes(packageName));
  const resolutions = await Promise.all(rest.map((packageName) => resolveWithin(packageName, constraints.get(packageName))));
  for (const [index, resolution] of resolutions.entries()) {
    record(rest[index] ?? '', resolution);
  }

  if (failed.length > 0) {
    report({ level: 'warn', message: `Could not look up the latest version of ${failed.join(', ')}. Falling back to "${FALLBACK_VERSION}".` });
  }

  return resolved;
}

/**
 * Fetches the `package.json` the registry serves for one published version, or `null` when the lookup fails.
 */
async function fetchManifest(packageName: string, version: string): Promise<null | PackageManifest> {
  try {
    const response = await fetch(`${REGISTRY_URL}/${packageName}/${version}`);
    return response.ok ? (await response.json() as PackageManifest) : null;
  } catch {
    return null;
  }
}

/**
 * Every version the registry has published for `packageName`, or `null` when the lookup fails.
 */
async function fetchPublishedVersions(packageName: string): Promise<null | string[]> {
  try {
    const response = await fetch(`${REGISTRY_URL}/${packageName}`, { headers: { accept: ABBREVIATED_PACKUMENT_MEDIA_TYPE } });
    if (!response.ok) {
      return null;
    }
    const packument = await response.json() as AbbreviatedPackument;
    return Object.keys(packument.versions ?? {});
  } catch {
    return null;
  }
}

function getPeerOverrides(dependencies: readonly Dependency[]): [string, PeerOverride][] {
  return Object.entries(PEER_OVERRIDES)
    .filter(([packageName, peerOverride]) => hasPackage(dependencies, packageName) && peerOverride.requires.some((required) => hasPackage(dependencies, required)))
    .sort(([a], [b]) => a.localeCompare(b));
}

function getPinnedPackageNames(dependencies: readonly Dependency[]): string[] {
  return dependencies
    .map((dependency) => dependency.packageName)
    .filter((packageName) => Object.hasOwn(PINNED_VERSIONS, packageName))
    .sort((a, b) => a.localeCompare(b));
}

function getTransitiveOverrides(dependencies: readonly Dependency[]): [string, TransitiveOverride][] {
  return Object.entries({ ...ADVISORY_OVERRIDES, ...REGRESSION_OVERRIDES })
    .filter(([, transitiveOverride]) => transitiveOverride.requires.some((packageName) => hasPackage(dependencies, packageName)))
    .sort(([a], [b]) => a.localeCompare(b));
}

function hasPackage(dependencies: readonly Dependency[], packageName: string): boolean {
  return dependencies.some((dependency) => dependency.packageName === packageName);
}

function isCaretWithin(version: null | string, range: string): boolean {
  return !(version === null || validRange(range) === null) && subset(`^${version}`, range);
}

/**
 * Asks the registry for one package, returning why it is missing or `null` when it is there.
 */
async function lookUpPackage(packageName: string): Promise<null | string> {
  try {
    const response = await fetch(`${REGISTRY_URL}/${packageName}`, { method: 'HEAD' });
    if (response.status === NOT_FOUND) {
      return 'The registry has no such package.';
    }
    if (!response.ok) {
      return `The registry answered ${String(response.status)}; this is inconclusive, not a missing package.`;
    }
    return null;
  } catch (error: unknown) {
    return `The lookup failed (${error instanceof Error ? error.message : String(error)}); this is inconclusive, not a missing package.`;
  }
}

/**
 * Resolves one package to a caret range on its latest version, or, when `constraint` is given, on the newest
 * version inside the constraint's range.
 *
 * The caret range is used only when it lies wholly inside the constraint, so a later `npm update` cannot take
 * the project out of it either. When no caret range does, the constraint's own range is written verbatim.
 */
async function resolveWithin(packageName: string, constraints: readonly VersionConstraint[] = []): Promise<null | Resolution> {
  const latest = await fetchLatestVersion(packageName);
  if (constraints.every((constraint) => isCaretWithin(latest, constraint.range))) {
    return latest === null ? null : { heldBelow: null, heldBy: null, spec: `^${latest}`, version: latest };
  }

  const heldBy = constraints.map((constraint) => constraint.by).join(' and ');
  const [first] = constraints;
  const versions = await fetchPublishedVersions(packageName);
  const satisfying = versions?.filter((version) => constraints.every((constraint) => satisfies(version, constraint.range))) ?? [];
  const newest = maxSatisfying(satisfying, '*');
  if (newest === null || first === undefined) {
    // Nothing to name a version by. The range itself still installs whatever satisfies it, which is the one
    // Thing that keeps the project and the toolkit on one copy.
    const range = first?.range ?? FALLBACK_VERSION;
    return { heldBelow: latest, heldBy, spec: range, version: minVersion(range)?.version ?? range };
  }
  if (constraints.every((constraint) => isCaretWithin(newest, constraint.range))) {
    return { heldBelow: latest, heldBy, spec: `^${newest}`, version: newest };
  }
  // No caret range fits: one declared range is written as it is, and several are held to the one version they share,
  // Because a single spec string cannot state the intersection of ranges with alternatives.
  const spec = constraints.length === 1 ? first.range : newest;
  return { heldBelow: latest, heldBy, spec, version: newest };
}
