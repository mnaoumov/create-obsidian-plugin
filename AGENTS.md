# AGENTS.md

## Filing an issue (for AI agents and humans)

Open issues through the [issue forms](https://github.com/mnaoumov/create-obsidian-plugin/issues/new/choose), not as blank issues.

Filing from the CLI or the API (`gh issue create --body`, or an AI agent filing for you) skips the form, and `gh issue create --template` cannot load an issue form. In that case, open the matching form in [`.github/ISSUE_TEMPLATE/`](https://github.com/mnaoumov/create-obsidian-plugin/tree/HEAD/.github/ISSUE_TEMPLATE), copy every field as a `### <label>` heading in the form's order, and fill in each one. Always state the version you used and your operating system.

## Project Overview

`@mnaoumov/create-obsidian-plugin` — an `npm` scaffolding CLI that generates Obsidian plugin projects from modern templates. Uses `EJS` for templating with a partial-based composition system.

## Topic Files: Read One Before the Work It Names

This file holds only what every edit here needs. The rest is in `docs/agents/`, which neither the docs site (`docs/src/`) nor the `npm` package includes. When a line below matches your work, read its file before you start:

1. **A template under `templates/default/scripts/`, or what `build`, `dev`, `format`, `gate` or `check` runs on a preset**, and `.env.example`: [scripts.md](docs/agents/scripts.md)
2. **A bundler config or its dependencies, a styling or `WebAssembly` answer, or a UI framework that a bundler compiles**: [bundlers.md](docs/agents/bundlers.md)
3. **What a preset emits or which partials it carries, `DEMO_OVERRIDES`, a UI framework answer, or a sample command or code block**: [presets.md](docs/agents/presets.md)
4. **The `official-sample` preset, `templates/official-sample/` or `src/official-sample.ts`**: [official-sample.md](docs/agents/official-sample.md)
5. **The `docs-showcase` preset, `templates/docs-showcase/`, `src/docs-showcase/` or its sync**: [docs-showcase.md](docs/agents/docs-showcase.md)
6. **The generated `demo-vault/`: a note, a button, `demoSetup.ts` or its suites**: [demo-vault.md](docs/agents/demo-vault.md)
7. **`upstreams.json`, a `sync:*` command, or a pull request the upstream sync opened**: [upstreams.md](docs/agents/upstreams.md)
8. **The generated project's unit tests, mocks, `jest` or `vitest` config or coverage**, and an answer that emits a module of its own: [unit-tests.md](docs/agents/unit-tests.md)
9. **An `ESLint`, `biome`, `dprint`, `prettier` or `markdownlint` config, this repo's or an emitted one, a lint directive in a template, or a `tsconfig.json` `include`**: [lint-and-format.md](docs/agents/lint-and-format.md)
10. **New prose in a template (the emitted `cspell.json` has to know its words), a package `depcheck` cannot see used, or a link `lint:md` checks**: [spelling-depcheck-links.md](docs/agents/spelling-depcheck-links.md)
11. **`addPackage`, `src/versions.ts`, a pin, an override, an audit advisory, or an install that fails in a generated project**: [dependencies.md](docs/agents/dependencies.md)
12. **A prompt, a CLI flag, the answers file, a `confirm()`, or how an update treats the files on disk**: [answers-and-updates.md](docs/agents/answers-and-updates.md)
13. **`--customTemplate` or `src/overlay.ts`**: [custom-templates.md](docs/agents/custom-templates.md)
14. **The plugin `id`, `name` or `description`, `minAppVersion`, or `src/directory/`**: [manifest.md](docs/agents/manifest.md)
15. **A pre-commit or commit-msg hook, the default branch, the first commit, or a workflow the generator emits**: [git-and-workflows.md](docs/agents/git-and-workflows.md)
16. **A badge or a section of the generated README, or a funding platform**: [readme-and-funding.md](docs/agents/readme-and-funding.md)
17. **A binary template, `ASSET_EXTENSIONS`, or the template engine itself**: [template-assets.md](docs/agents/template-assets.md)
18. **`src/verification/`, a `verify:*` command, a new question or answer value, or a check that passes on a broken project**: [verification.md](docs/agents/verification.md)
19. **A release, `prepublishOnly`, `verify:tarball` or `verify:upstream-links`**: [releasing.md](docs/agents/releasing.md)

**To verify one combination of answers, never write a scratch renderer:** `npm run render:case -- <question>=<answer> … --show=<paths>` prints what it emits, and `npm run gate:case -- <question>=<answer> …` generates, installs and builds it. [verification.md](docs/agents/verification.md) says what each tier covers.

**New text goes into a topic file, never here.** A new topic gets a line above in the same commit. AI coding tools load this whole file into every session, so it stays under 40000 characters.

## Architecture

- `src/` — Core generator logic (`main.ts`, `templates.ts`, `TemplateBuilder`, versions, overlay), with the `vitest` unit tests co-located as `foo.test.ts` beside what they test. Grouped by subject: `answers/` (the `Answers` type, the answer space, CLI flags, the exporter), `prompts/` (the interactive questions and their clack wrappers), `directory/` (the Community directory checks) and `verification/` (the plan, render, gate and drift tiers, the covering arrays they sweep, toolkit parity and upstream links)
- `src/features/` — One kebab-case directory per question (`preset/`, `bundler/`, `ui-framework/`, `linter/`, `formatter/`, `test-runner/`, `styling/`, …), each holding one file per answer plus an `index.ts` exporting its options array. `FEATURE_REGISTRIES` in `src/templates.ts` is the list of them, and its order is the order partials are concatenated in.
- `templates/default/` — `EJS` template files (all must have `.ejs` extension), sorted into group folders such as `scripts/(build)/(esbuild)/` that the engine drops from every path (see "A parenthesized folder groups templates and is not part of their path"), plus the one declared exception: a file whose extension is in `ASSET_EXTENSIONS` carries no `.ejs` and is copied byte for byte (see [template-assets.md](docs/agents/template-assets.md))
- `templates/official-sample/files/` — the vendored snapshot the `official-sample` preset copies, pinned in `upstreams.json` (see [official-sample.md](docs/agents/official-sample.md))
- `templates/docs-showcase/` — the `docs-showcase` preset's `src/docs/`: `host/` is hand-written, `files/` and `snippets.json` are what `npm run sync:docs-showcase` generated from the pinned obsidian-developer-docs commit (see [docs-showcase.md](docs/agents/docs-showcase.md))
- `scripts/` — All build/lint/test logic lives here
- `dist/` — Built output (published to `npm`, not tracked in `git`)
- `plugin-drift-baseline.json` — the differences between the emitted framework presets and the real plugins that are deliberate, each with the reason it is (see [verification.md](docs/agents/verification.md))

## Design Decisions

### No obsidian ecosystem dependencies in the generator

The generator's runtime must NOT depend on `obsidian`, `obsidian-typings` or the `@mnaoumov/obsidian-*` packages (nor on `obsidian-dev-utils`, which they replaced). These are only used in the *generated* plugin projects. The one development-only exception is `@mnaoumov/obsidian-dev-toolkit`: the repository's Markdown checks consume its shared tool-name rule and list, so they stay consistent with generated framework projects without maintaining a private checker.

### No aliases, no migrations

The project is new and has no users to keep working, so it carries no backward compatibility. When an answer value, an answer key, a flag, a file, a partial or a field of `.create-obsidian-plugin.json` is renamed or removed, the old form goes with it: no alias table, no deprecation warning, no `migrate*` step in `loadConfig`, no branch keyed on an older `generatorVersion`. An old value then fails the ordinary validation like any unknown one. Do not add one without the owner's explicit approval. This does not cover the update-in-place feature: comparing each file with the hash the generator recorded is how an update keeps the user's edits, not a compatibility path.

### The user docs are a site; the README is a landing page

The full reference (options, prompts, presets, the generated project, updating, custom templates, issue forms, agent notes) lives in `docs/`, an `Astro` + `Starlight` site served as the [documentation site](https://mnaoumov.dev/create-obsidian-plugin/). It uses the same docs-site stack as `obsidian-lib`, from `typescript-dev-toolkit`'s `docs-site`, except that `scripts/docs-site.ts` skips its API reference: `src/` is the generator's internals, not an API anyone imports. The README keeps only what a newcomer needs on the `npm` page and links out for the rest, so document a new option or generated file in `docs/src/content/docs/guides/`, not in the README. `npm` shows the README, so a README change ships in a release.

**Every `npm create` example writes the separator as `"--"`, quoted, and links to `guides/powershell-separator/`.** `PowerShell`'s binder swallows a bare `--` on its way into `npm.ps1`, so the flags reach `npm` instead of the generator (`EUNKNOWNCONFIG`, or `npm`'s own `--help`). `"--"` is the one spelling that works in `PowerShell`, `cmd.exe` and POSIX shells alike; `'--'` reaches `npm` with its quotes from `cmd.exe`. Measured 2026-11-01. The exported `.cmd` / `.sh` recipe keeps a bare `--`, because `cmd` or `sh` runs it, never `PowerShell`. The `--help` usage line and the answers-file note the wizard prints use `"--"`.

## Templates

### Partial template composition

- A template on disk is a partial when the tail after the LAST `_` in its basename (minus `.ejs`) is a partial name. Partial names are kebab-case, which `addPartial` enforces (`PARTIAL_NAME_PATTERN`), so a real filename keeps its underscores: `bug_report.yml.ejs` ends in `report.yml` and is a template of its own. `isPartialTemplatePath` (`src/templates.ts`) is the one classifier, and only on-disk paths are classified. A registered path is the emitted file's path and is never a partial. Reading any `_` as the marker used to skip `bug_report.yml` and `feature_request.yml` silently.
- `render(section)` auto-discovers partials by convention: `{basePath}_{section}_{partial}.ejs` — always use a section name
- A nested `render(section)` resolves against the first-level partial it sits under: each partial of a registered file's loop is its own base, and a deeper partial (`scripts/build.ts@bundler_esbuild@preset_standalone`) keeps its first-level ancestor's (`scripts/build.ts@bundler_esbuild`). The base used to be the loop's FIRST partial, held for every later one, so a later partial's sections rendered nothing. The plan tier's `unreachable-render-section` checks each call site at that base, which is what found `plugin.ts_all-in-one`'s dead `import` seam.
- `buildTemplate()` auto-adds each feature option's `partialName` as a partial after `configure()`
- Virtual templates: if no file exists on disk, `render()` composes from partials

**Partial names are one flat namespace, shared across every question.** `partialName` defaults to the
option's `settingValue`, which is right until two registries use the same value — `biome` answers both
`linter` and `formatter`. Choosing it for one pulled in the other's partials, so `scripts/lint.ts` came
out as the `eslint` script with the `biome` one concatenated onto it (`TS2300`), and `ci.yml` got its lint
step twice. A section name does not help: `render('tool')` still iterates every partial. The two `biome`
options therefore set `partialName: 'biome-formatter'` / `'biome-linter'` explicitly. Any future option
whose value collides needs the same.

### Logicless templates

Templates must be logicless — no `<% if %>` conditionals. Use the partial system for conditional content. Loops (`<% for %>`) are acceptable for iterating data. All conditional logic is handled by which partials are included, not by branching in templates.

### `<%=` escapes for HTML, so no free-text answer goes through it

`EJS`'s `<%=` HTML-escapes its value. That is wrong in every file the templates emit: a funding URL with two query parameters reached `manifest.json` as `&amp;`, which Obsidian reads verbatim, and a free-text description with `&` or `"` did the same to `package.json`. So a JSON template writes a value as `<%- JSON.stringify(value) %>`, never inside quotes — `<%-` alone would leave a `"` or `\` to break the JSON. A plain-text file such as `.env` or `LICENSE` takes `<%-`. `src/templates.test.ts` fails any JSON template that interpolates inside a string literal.

Markdown is not HTML here either. `<%=` wrote a description's apostrophe into the README as `&#39;`, which shows as itself inside a code span and fails the project's own `plugin-readme-description` rule. A Markdown, YAML or `LICENSE` template therefore uses `<%-` only, and a test fails a `<%=` in one. A free-text answer goes into Markdown through `toMarkdownText` (`_pluginDescriptionMarkdown`, `_authorNameMarkdown`), which writes `\<` where a `<` would open a tag, and into a YAML list through `toYamlFlowScalar` (`_defaultBranchYaml`). The one piece of HTML, the funding link, is escaped where it is built (`escapeHtml` in `funding-platform-option.ts`).

### A parenthesized folder groups templates and is not part of their path

A partial is found by its name beside the file it composes, so `templates/default/scripts` once held 216 variants of some 60 target files side by side, and `src` and the root over 100 each. A folder whose whole name is in parentheses, such as `scripts/(build)/(esbuild)/`, is a **group folder**: `getLogicalTemplatePath` (`src/template-index.ts`) drops it, so `scripts/(build)/(esbuild)/build.ts@bundler_esbuild.ejs` is still the partial `scripts/build.ts@bundler_esbuild.ejs`. It is the route-group convention of Next.js and SvelteKit. `indexTemplateDir` maps every logical path to its file once per root, and every reader goes through it: `copyTemplates`' `findTemplate`, the plan tier's inventory and the overlay's stray-file check. Two files at one logical path are refused rather than resolved by walk order. An overlay may use group folders too, or none: it is indexed the same way.

The groups are by subject (build, `rollup`, `webpack`, `vite`, format, lint, test, plugin per preset, settings, tsconfig per preset, contributing, ...), and a subject over about 20 files splits by its next variant axis. A real folder (`src/wasm/`, `.github/workflows/`) stays a real folder, because it is a folder of the emitted project. A new template goes into the group of its target file, or stays at the top when no group fits.

**The emitted project's `scripts/` stays flat** (decided on 2026-10-26): one file per `npm` script, named by the script, so `package.json` is the index a reader looks it up in, and a folder whose files a tool names is not one a reader browses. This repo's own `scripts/` follows the same rule.

### addScript single-arg convention

`addScript(name)` defaults to `node scripts/{name.replaceAll(':', '-')}.ts`. Each `npm` script maps 1:1 to a script file. Only pass a second arg for non-standard commands.

### addFiles uses array syntax, no .ejs suffix

`addFiles(['file1', 'file2'])` — registered paths never include `.ejs`. Resolution happens at template level: check `{path}.ejs` on disk, or auto-render from partials.

### A list that partials would end with a trailing comma belongs on the builder

A partial can only emit `'<item>',`, so the last one always leaves a trailing comma — which the formatter
config strips, meaning the generated file fails its own `format:check`. Anything shaped like a list is
therefore collected on `TemplateBuilder` and rendered with a `forEach` that knows which element is last:
`addScript`, `addPackage`, `addLintStagedCommand`, `addSentenceCaseBrand`, `addDepcheckIgnore`. Partials stay for content that
is a block, not an item.

### A line that is not really per-answer gets ONE partial, named for what it is

The sibling of the trailing-comma rule, and the more dangerous one. Writing the same line into one
partial per answer looks harmless while only one answer can be active — and then a preset forces a
**second** answer in the same question (`demo` does, with `scss` for styling and `react` for uiFramework)
and both copies render into one file. That is a duplicate declaration, not a duplicate line: TS2300 for
an import, TS2451 for a `const`.

So a line every answer needs is contributed by every answer that needs it, through one partial named
for the line rather than for any answer — `webpack-css-extract`, `rollup-babel`, `has-e2e`. `partials`
is a `Set`, so it renders exactly once however many answers asked for it. Where the per-answer
contributions genuinely differ (each framework's `babel` presets, each styling answer's `webpack` `rule`),
they stay per-answer; only what is identical is hoisted. `scripts/babel.config.ts` shows the third
shape: three whole-file partials each declaring `export const config` became one file composed from
`babel-preset` and `babel-plugin` list sections.

`render-checks.ts` carries this as `duplicate-declaration`, which is what found the `babel.config.ts`
case — the install tier's 56 cases never reach it. Its JSON twin is `duplicate-json-key`: `JSON.parse`
accepts a repeated key silently and keeps the last, so `invalid-json` cannot see the same failure in a
`.json` file.

## Workflow

- Commit after each logical step. Do not batch unrelated changes into a single commit.
- `.github/workflows/ci.yml` runs `check:dependencies`, `lint`, `format:check`, `spellcheck` and `docs:build` on every push to `main` and every pull request. Run the first four before pushing: before it existed no workflow ran them, and a `dprint` finding and an unknown word sat on `main` unnoticed.
- `check:dependencies` is `typescript-dev-toolkit`'s dependency check: it fails on any `npm audit` advisory and any `npm warn` from `npm ci --dry-run`, such as an install script that `allowScripts` does not cover. `package.json`'s `allowScripts` denies the install scripts of `@parcel/watcher`, `dprint` and `esbuild`, because each runs from its prebuilt platform package. A finding with no fix yet goes in `dependency-check-exceptions.json` with its reason and an expiry date.

## Code Style

Interface and object type alias properties are readonly by default, enforced by `typescript-dev-toolkit`'s `readonly-interface-members` rule. A property reassigned by the implementation keeps an explained per-property exception; readonly properties do not make their arrays immutable.

- TypeScript strict mode
- `ESLint` with `@mnaoumov/typescript-dev-toolkit`'s shared config
- Conventional commits (`commitlint`)
- Tests with `vitest`, co-located next to the source they test — `foo.ts` → `foo.test.ts` (G10h); no `__tests__/` or `test/` directories

### A tool name in Markdown prose is code

Write "`pnpm`, `yarn` and `bun` work too", never the bare names: a reader has to tell a name they would type from an ordinary word, and `bun`, `yarn` and `node` are ordinary words. The same holds for every command, shell, library, framework, package and service: `esbuild`, `React`, `Vitest`, `ESLint`, `PostCSS`, `EJS`, `PowerShell`, `GitHub`, `GitHub Actions`, `Discord`.

The names come from `TOOL_NAMES` in `@mnaoumov/obsidian-dev-toolkit/linters/tool-names`, and the shared `tool-name-as-code` rule owns all matching and fixes. `scripts/bare-tool-names.test.ts` runs that rule over the README, `CONTRIBUTING.md`, this file, the changelog, the docs site, the showcase README, and every Markdown template and issue form under `templates/default/`, plus the repository's own issue forms. Issue-form strings are decoded from YAML first so quoting and block indentation cannot hide prose. The shared parser skips non-prose, headings, code fence labels, quoted text, `EJS` tags, URLs, handles and path/package fragments. Each spelling matches exactly, longest first; ordinary lowercase words such as "solid" stay prose. `TypeScript` is not listed because it also names the language; mark it by hand where it means the compiler. Add spellings in the toolkit's shared list, never a private copy here. Generated framework projects inherit the default-on rule through their existing shared Markdown configuration.

A generated framework project's own `lint:md` runs the toolkit's shared rule too. `standalone` retains its self-contained configuration, and `official-sample` retains upstream's tooling.
