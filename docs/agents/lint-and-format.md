# Lint, format and the TypeScript program

## Root configs are thin wrappers

The generator's `ESLint` helper is `scripts/eslint-config.ts`, a call to `@mnaoumov/typescript-dev-toolkit`'s `defineEslintConfigs`, never a copy of it: until 2026-12-27 it was a hand copy, and it had fallen 29 settings behind. It is the generic toolkit's config and not `obsidian-dev-toolkit`'s, because this package is a command-line program and its source never runs in Obsidian. The file holds only what differs here, each with its reason: the ignored `templates/`, a ban on `import()`, the predicate verbs a boolean name may start with, the rules that are off because the source runs in Node, and the three `src/` files that may import a dev dependency because the bundle leaves them out. Its options replace the shared ones rather than merge, so an entry restates the shared part it keeps. Keep helper names outside `ESLint`'s `eslint.config.*` discovery pattern: under `ESLint` 10 a nested helper with that name shadows the root config and silently excludes scripts from linting. `scripts/eslint-config.test.ts` checks discovery for every script and requires a deliberate script violation to be reported.

The generator checks unused local bindings and imports with `@typescript-eslint/no-unused-vars`;
it intentionally does not check cross-module unused exports. The shared config turns `import-x/no-unused-modules` off:
[upstream #457](https://github.com/un-ts/eslint-plugin-import-x/pull/457) makes it a no-op on `ESLint` 10
because `FileEnumerator` was removed, including in the current 4.17.1 release. The former bare
`error` setting enabled neither `missingExports` nor `unusedExports`, so it provided no such check
before `ESLint` 10 either. Do not add the warning-suppression option and mistake it for validation.
The config suite verifies the unsupported rule stays off and unused bindings still fail while used
bindings pass. A future whole-program export check needs an explicit entry-point policy for the CLI,
config files and scripts, rather than treating this binding check as an equivalent.

The shared config's `typescript-dev-toolkit/no-keyword-identifiers` applies here too. Owned bindings use the `$`-prefixed spelling while import names and property keys keep their contracts. The docs showcase's upstream code blocks remain verbatim under the existing template exclusion; its hand-written host follows the rule in both `host/` and the synchronized `files/` copy.

All actual logic lives in `scripts/`. Root config files (`eslint.config.mts`, `commitlint.config.ts`, `vitest.config.ts`) are minimal re-exports from `scripts/`. Root `package.json` scripts all use `node scripts/*.ts`, here and in every generated project: Node 24.12 or newer strips the types itself, and `devEngines.runtime` makes `npm` refuse an older one. So whatever a script runs, the `src/` files it imports included, uses erasable syntax only: no `enum`, parameter property or value `namespace`. A root `.mjs` or `.cjs` loader imports or requires its `scripts/*.ts` directly.

The one exception is `standalone`'s `eslint.config.mjs`, which inlines the whole config. It is plain JavaScript because `ESLint` loads a TypeScript config through `jiti` unless an unstable flag is set, and an editor sets no flag; the framework presets' `.mts` is loaded by the toolkit's lint, which sets it. That preset may not depend on anything from the ecosystem, so it has no shared config to wrap. The framework presets emit a one-line root `eslint.config.mts` that re-exports `scripts/eslint-config.ts`, and that file wraps `obsidian-dev-toolkit`'s `defineEslintConfigs` the way every real plugin does.

**An entry for another plugin's rule names its `files`, on `standalone` too.** `eslint-plugin-obsidianmd` 0.6.0 lints
`manifest.json` and `LICENSE` and registers `depend` only for JavaScript, TypeScript and `package.json`, so the unscoped
`depend/ban-dependencies` entry stopped `ESLint` from starting on every `standalone` project.

**`package.json` carries no `description`, on any preset.** A plugin is never published to `npm`, so the one description is
`manifest.json`'s, and the toolkit's `plugin-package-json-description` rule refuses a second copy.

`scripts/markdownlint-cli2-config.ts` splits the same way. The framework presets spread `obsidian-dev-toolkit`'s `obsidianMarkdownlintCli2Config` and turn `no-soft-break-in-paragraph` on, as the real plugins do. One key differs from theirs: `plugin-readme-shape`, default-on from `obsidian-dev-toolkit` 15, takes `requiresSkeleton: false`. Its four-audience skeleton wants a hero picture, a feature tour with demo films and a docs site at `mnaoumov.dev/<repo>/`, which no fresh project of any author has, so every generated README failed its own `lint:md`. The demo-film markup is still checked once a film appears. `standalone` inlines its rules and is the only preset that declares `markdownlint` and `markdownlint-rule-relative-links`.

**The shared config is much stricter than the inlined one.** It adds unicorn, perfectionist, `@stylistic`, import-x, eslint-comments and the two toolkits' own rules (`typescript-dev-toolkit/*`, `obsidian-dev-toolkit/*`), and the templates are written to pass it. A sample that is red under its own `npm run lint` means the project has not really adopted the config. Two things were structural:

- **Sample views `return super.onOpen()` / `super.onClose()`** rather than `await Promise.resolve()`. The shared config's `prefer-noop-async` rejects the latter, and its fleet answer, `noopAsync()`, cannot be imported on `standalone`, which shares three of the view templates.
- **`sortImports(text)`** (`src/templates.ts`) re-sorts an import group whose lines come from per-answer partials. Partials contribute in question-registration order, which `perfectionist/sort-imports` rejects. A run of `//` comment lines directly above an import moves with that import, so an `eslint-disable-next-line` stays on the line it was written for.

`scripts/eslint-config.ts` re-states four things the shared config does not carry: `dot-notation` with `allowIndexSignaturePropertyAccess` (see "Where the linters and the compiler disagree"), `depend/ban-dependencies` allowing `moment`, the `sentence-case` brands, and the global ignores that `.gitignore` does not cover. It does not re-state the `no-console` / `no-nodejs-modules` exemption outside `src/`. The shared config scopes every obsidianmd rule to `context.sourceFiles`, so those rules never reach `scripts/`.

It also carries two categorical exemptions, so that no template needs an inline directive for them. `import-x/no-default-export` is off for `**/*.d.ts`, the three `scripts/*-stub.ts` and `typesafe-i18n`'s locale files, because each of those has its default export dictated from outside. `import-x/no-rename-default` is off for `scripts/rollup.config.ts`, where every plugin is imported as `<name>Module` for `asPluginFactory` to unwrap and which plugins are imported depends on the answers.

## A lint directive for the shared config goes in an `_framework` section

Most templates are shared by all three presets, but only the framework presets load import-x, unicorn, perfectionist and the other plugins the shared config registers. On `standalone`, a directive naming one of those rules is `Definition for rule ... was not found`, which is an error. A directive for a core rule that only the shared config enables, such as `no-void`, is an unused directive there, which is also an error. So such a directive is written as `<%- render('lint-<what>') -%>` and lives in `<template>@lint-<what>_framework.ejs`. The `framework` partial is carried by both framework presets and by nothing else. Inside a JavaScript template literal (the `sortImports` blocks, `rollup`'s plugin list) the same section is `${render('lint-<what>')}`.

Two options come before adding a section: change the code so that neither config complains, or exempt a whole category in `scripts/eslint-config.ts`. The wasm sample's command callback became `async` for the first reason, and `i18next`'s `init` / `t` became named imports for the same reason. A foreign member name (`outDir`, `rootDir`, `emptyOutDir`) stays an inline disable, which is what the toolkits' own source does for `unicorn/name-replacements`. The render tier's `foreign-lint-directive` check catches a directive written straight into a shared template.

## Three lists have to agree about which files are in the program

Typed `ESLint` rules need every file `ESLint` reaches to be in the tsconfig `include`, so the `ESLint` file
list, the emitted `tsconfig.json`'s `include`, and the set of files actually written have to say the
same thing. The `ESLint` file list is `typeScriptFiles` in `standalone`'s inlined `eslint.config.mjs`, and
on the framework presets it is `obsidian-dev-toolkit`'s own context, which `scripts/eslint-config.ts` widens through
`editContext` — the root wrappers for `jest`, `vite`, `wdio` and `webpack`, and `e2e/`. A root file missing there is skipped in silence, because the toolkit's lint passes `--no-warn-ignored`; to see it, run `eslint` on that one file without the flag. `e2e/` was in neither list while
`obsidianmd.configs.recommended` still linted it, which is the whole of "You have used a rule which
requires type information" — the largest single class of install-tier failures. It reaches both lists
through the shared `has-e2e` partial, and only when an end-to-end runner was chosen.

Putting a directory into the program is not free: it starts being type-checked. That is what exposed
`wdio.conf.ts` never having compiled, and both sample specs asserting over `app.plugins` /
`app.commands` regardless of the `apiSubset` answer — so those assertions now sit behind an
`unofficial` section. The framework presets' config is `wdio.conf.mts` (`obsidian-dev-toolkit`'s
`defineWdioObsidianConfig`), which the root `./*.ts` glob misses, so the `wdio-obsidian` answer names it in
the `include` itself.

The `wdio-obsidian` answer resolves `@wdio/*` and `expect-webdriverio` to the latest `wdio`, 10 with `expect-webdriverio` 8,
with no pin. It was held on `wdio` 9 while `wdio-obsidian-service` peered on `webdriverio ^9.18.1`, and its 3.5.0 peers on
`>=9.18.1`. The move was verified on 2026-11-25 with one `gate:case` per preset kind: `standalone` passed install, audit,
compile, build and bundle, and `all-in-one` with `ESLint` and `vitest` passed install, build, lint, test and audit, with
`e2e/` and `wdio.conf.mts` in the type-checked and linted program. On a framework preset the tree then holds two `wdio`
versions: the answer's 10 at the top, and the `webdriverio` 9.27.0 that `obsidian-integration-testing` pins exactly, nested
under it. That is why the `@puppeteer/browsers` and `deepmerge-ts` advisory overrides read the nested `@wdio/utils` first
and are emitted only for `obsidian-integration-testing`: `wdio` 10 declares the patched ranges itself. The same move retired
the `puppeteer-core` and `serialize-javascript` overrides, which only `wdio` 9 needed. `wdio` 10 declares
`node >=22.23.4 <23 || >=24.22.1 <25 || >=26.12.1`, so an older Node minor only warns `EBADENGINE` under `npm`. `yarn` 1 enforces it and fails the install, even when only a nested `@wdio/logger` carries the floor, as on every framework preset. That floor is a security release, so it is never pinned away: a `yarn` case that fails on it needs a newer Node on the machine. The
emitted `.nvmrc` gives CI the current release of the major.

## Where the linters and the compiler disagree, the compiler wins

`@tsconfig/strictest` turns on `noPropertyAccessFromIndexSignature`, which the toolkit
presets inherit, and it REJECTS `process.env.BUILD`. `ESLint`'s `dot-notation` and `biome`'s
`useLiteralKeys` both ask for exactly that form. The compiler's complaint is an error and the linters'
is a preference, so `dot-notation` is configured with `allowIndexSignaturePropertyAccess` and
`useLiteralKeys` is turned off — each with the reason written where the rule is silenced, not here.

The `biome` config is `biome.jsonc` so it can carry those reasons. `Biome` parses its own config as JSONC
whatever the extension, but it rejects a `"//"` key as unknown, and real comments in a file named
`.json` would fail the render tier's JSON check. It also turns `noUnusedVariables` off for `.svelte`
and `.vue`, where `biome` reads the script block but not the markup and reports every binding the
template uses as unused. That is `standalone`'s file. The framework presets' `biome.jsonc` extends
`typescript-dev-toolkit`'s `assets/biome.json`, which makes the same two choices, and keeps only the
project's excludes; their `prettier.config.mjs` spreads the toolkit's `getPrettierConfig()`.

## The chosen formatter runs once at generation time

The templates are authored in one style, the real plugins'. `dprint` is configured to match it; `prettier` and
`biome` cannot be configured to reproduce it — `biome` collapses an empty object onto one line whatever the
settings say. So a project that picked either would be committed already failing its own
`format:check`. `runInitialFormat` (`src/main.ts`) runs the chosen formatter after install and before
the initial commit, which settles it in that tool's own style. Do not try to make the templates satisfy
all three.

**`dprint` is told to keep JSX attributes double-quoted (`jsx.quoteStyle: preferDouble`).** Its
`quoteStyle: alwaysSingle` reaches JSX attributes too, and the shared `ESLint` config's `@stylistic/jsx-quotes`
demands double quotes there, so on a framework preset the two tools rewrote each other's `type="button"`.
`standalone` inlines the option. The framework presets extend `obsidian-dev-toolkit`'s `dprint.json`, which
sets it from 2.1.0, so their `dprint.json` does not restate it and stays byte for byte the real plugins' file.

**`--yes` installs nothing, so it formats nothing, and its `Next steps` say so.** Measured: a `--yes`
scaffold on `prettier` fails `format:check` on 44 files and one on `biome` on 17. `--yes` stays out of the
install on purpose — it is what exported scripts and CI run, and the README promises it skips the
post-scaffold steps — so the closing `Next steps` line puts `<pm> run format` between the install and
`dev` whenever `needsInitialFormat` (`src/features/formatter/index.ts`) names the formatter and the format
did not run. The gate tier's `checkFormat` reads the same predicate, so the format it runs before
`format:check` is exactly the step the user is told to run. `dprint` is not in it: the templates already
pass its check, and formatting first under `dprint` is what hid a template it rejected. `src/templates.test.ts`
holds them to that: it renders eight cases across the four presets, both unit test runners, both i18n answers and
both linters, and runs the real `dprint check` over each.

Their configs still carry the project's excludes, because a formatter that actually runs will otherwise
rewrite `demo-vault/` — including `.obsidian/community-plugins.json`, which the demo-vault coverage
suite compares exactly. `.prettierignore` and `biome.json`'s `files.includes` mirror what `dprint.json`
already excluded. `biome.json` points `$schema` at the copy in `node_modules` rather than a pinned URL:
`Biome` refuses to start when the schema version does not match the CLI, and a pinned one goes stale on
the next major.
