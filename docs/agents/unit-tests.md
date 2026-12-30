# The generated project's unit tests

## Unit tests import the plugin, which is what forces every piece of the mock wiring

The emitted `src/plugin.test.ts` imports `./plugin.ts` and asserts the class extends Obsidian's `Plugin`.
It used to import nothing and assert `1 + 1 === 2`, which passed on every combination while proving
nothing — the gate tier's non-zero collected-test count only means something once the sample test
actually loads the code under test. Everything below exists because that import has to work; none of it
is optional decoration, and each piece was found by a combination that failed without it.

- **`obsidian` is types-only** (`"main": ""`, a tarball of `.d.ts` files), so it must be aliased to
  `obsidian-test-mocks/obsidian` in every runner. The framework presets get that free from
  `defineObsidianPluginVitestConfig`'s `unit-tests` project; `standalone`'s own `vitest.config.ts` and
  `jest.config.ts` declare it themselves. `obsidian-test-mocks` is therefore added by the **test-runner**
  answer, not the preset — `standalone`'s premise is "no @mnaoumov packages", which this does not breach,
  and a project on `testRunner: 'none'` gets none of it.
- **The alias is not enough on its own for `vitest`, and the setup file is not enough either.**
  `obsidian-test-mocks/vitest-setup` calls `vi.mock('obsidian')`, but `vite` has to *resolve* the specifier
  before the mock is consulted. Both halves ship.
- **`jsdom`, not `node`.** `obsidian-test-mocks`' `setup()` writes to `Document.prototype`,
  `Element.prototype` and `window`. `Jest` needs `jest-environment-jsdom` installed by name.
- **Single-file components are stubbed, not compiled** (`scripts/framework-component-stub.ts`).
  Compiling a `.svelte` / `.vue` needs a plugin that is a dependency only of the chosen bundler, and
  `preset: demo` forces `svelte` in whatever was answered, so its `plugin.ts` always imports the `svelte`
  view and this is not a svelte-answer-only concern. The mapping is emitted for every `jest` project and every `vitest` project, `standalone` included since its
  `plugin.ts` registers the answered view, rather than through partials: the pattern does not depend on any answer, which keeps the two configs
  identical across the matrix and avoids the partial-built-list trailing comma trap ("A list that partials would end with a trailing comma belongs on the builder" in `AGENTS.md`).
- **A `vite` alias built from a RegExp replaces only what the pattern MATCHED.** `/\.svelte$/` rewrites the
  extension and leaves the rest of the specifier glued to the front of the replacement path — a failure
  that reports as "Failed to resolve import … Does the file exist?" on a file that plainly does. Hence
  `^.+` in `scripts/vitest-config.ts`. It is set through `editContext`, which hands over the live
  `unitTests` object; `test.alias` works there, and project-level `resolve.alias` is not reachable from
  that seam.
- **`jest` additionally stubs the whole `svelte` package.** `Svelte` reaches its own runtime through Node
  subpath imports (`#client/constants`), and `jest`'s ESM resolver hands back the *types* entry for those,
  so any suite that loads `svelte` dies on a missing `COMMENT_NODE` export before it runs. The stub exports
  the `mount` / `unmount` the generated view uses; another `svelte` import needs adding there. `Vitest`
  resolves the subpath imports correctly and stubs only the component.
- **`Solid` needs a JSX runtime in both runners.** Its tsconfig sets `jsx: 'preserve'` for
  `babel-preset-solid`, which `ts-jest` emits untouched (`Unexpected token '<'`) and `vite` refuses to parse
  at all. Both configs override it to the automatic runtime from **`solid-js/h`** — the entry point that
  publishes a `jsx-runtime`; plain `solid-js` does not. These two are per-answer and so DO go through
  partials (`jest.config.ts@ts-jest-tsconfig_solid`, `vitest.config.ts_standalone@jsx_solid`,
  `scripts/vitest-config.ts@post-config_solid`).
- **Stylesheets are stubbed in every runner** (`scripts/stylesheet-stub.ts`), because `src/main.test.ts`
  imports `src/main.ts`, which imports the stylesheet. `Jest` parses a `.css` as JavaScript, and on
  `tailwind` the file `main.ts` names does not exist until the first build, so `npm test` on a fresh
  clone would fail to resolve it under `vitest` too.

## The sample unit tests ship; the screenshot and integration harness does not

Beside `src/plugin.test.ts`, `src/features/test-runner/sample-unit-tests.ts` registers the sample tests
the real plugins carry, and only those with something true to assert: `src/main.test.ts` on every preset
(the default export Obsidian loads is the plugin class), `src/plugin-settings-component.test.ts` on the
framework presets (driven through `loadWithPromises()`, the lifecycle Obsidian runs, with the data handler a
`strictProxy`, so every framework preset declares `@mnaoumov/typescript-test-toolkit` and a project's first test
of its own can mock the same way without installing anything), and
`src/plugin-settings.test.ts` on `demo` only. `all-in-one`'s settings class is one default value, and a
test of it would only restate the source. `src/plugin-settings-tab.test.ts` ships on every framework preset:
it renders each row and records the `bind` calls. It replaces `bind` on the instance
rather than spying on it, because the real `bind` throws on the test-mocks components and `jest` under ES
modules has no `jest` global to spy with. On `demo` it also runs what each row wires up itself: the buttons, the
file pickers, and the converters and change handlers it handed `bind`. `demo` adds a test for each sample modal and
for the sample view. The per-runner difference is only the `vitest` import, which each
template takes from a `test-imports` section.

**`demo`'s `src/plugin.test.ts` drives every handler the plugin registers**, through the `demo` partial in its
`answer-tests` section, and imports the extra mocks it needs through a `mock-names` section inside the `framework`
mock import. Notices and modals are recorded by pointing the mocks' `constructor__` hooks at two lists for the whole
file, and the notice recorder drops the plugin-name line `PluginNoticeComponent` puts above each message. The tests of the
settings and the modals hand their class a `strictProxy` notice component that records instead.
The ribbon icon's callback and the interval's handler are kept by nothing the mocks expose, so one test loads a
second plugin into its own app with `addRibbonIcon` and `window.setInterval` replaced. The unload test marks the plugin
loaded before it calls `unload`, because a plugin loaded through an awaited `onload` rather than `load` is one the mock's
`unload` skips. The `alert` / `confirm` / `prompt` / `selectItem` commands return before their modal closes, which the mocks
do on a zero-delay timeout, so the tests wait one more timeout before asserting.

**On the framework presets those tests hold the generated `test:coverage` at its 100% threshold.** Both
runners' `src/plugin.test.ts` take a `framework` partial that loads the plugin once in `beforeAll` and runs
the `Sample` and `Sample editor` commands. A scaffold of the default answers then covers every line it emits.
One `onload` per file, not one per test: under coverage on a loaded machine the first cold `onload` took
over `vitest`'s 5 s test timeout. `beforeAll` takes a named `async` function, because `jest` types its hooks as
returning `any` and the shared config rejects an inline `async` callback there. Running `onload` under `jest`
encodes text, and `jest`'s `jsdom` environment has no `TextEncoder`, unlike `vitest`'s. `obsidian-dev-toolkit`'s
`setup()`, which `defineObsidianPluginJestConfig` loads, restores Node's codecs from 12.2.0, which generated projects
resolve to, so the project carries no setup file of its own for them.

**An answer that emits a module of its own also emits its test.** It calls `addAnswerUnitTests`
(`src/features/test-runner/sample-unit-tests.ts`) from its `configure`, which registers the tests on a framework preset
with a test runner, beside the modules they test. `codemirror`, `i18next`, `typesafe-i18n`, `wasm`, `css-modules` and `lit`
do this today. Some answers run code from `plugin.ts` itself. Their cases go in `src/plugin.test.ts` through an
`answer-tests` section nested in its `framework` partial: the `typesafe-i18n` Greeting command, and the `ui-view` reveal,
which records `ensureSideLeaf` instead of opening the view and builds each revealed view through its registered creator.
Two of these tests stand in for the bundler. The `wasm` test hands `WebAssembly.compile` the real `module.wasm` bytes,
because the runners stub the import, and checks that the command shows 42. The `css-modules` test writes a scoped class
name into the empty map that the stylesheet stub exports. Both runners count only `src/**/*.ts`, so the `.tsx` views of
`react`, `preact` and `solid` are outside the gate. The `svelte` and `vue` views are left out too, because the component
stub throws at their `mount` and that contract is deliberate, and so is `docs-showcase`'s `src/docs/`, which the desktop
integration suite runs. Each is registered with its reason by `TemplateBuilder.addCoverageExclude` beside the files it
names, and both runners' configs render the list: one `context.coverageExclude.push` call in `scripts/vitest-config.ts`
(two in a row fail `unicorn/prefer-single-call`), and a `coveragePathIgnorePatterns` property in `jest.config.ts` that
exists only with entries and restates jest's `/node_modules/` default, which the option replaces.

## jest owns its own compiler and module settings — the emitted `tsconfig.json` must stay `rootDir`-free

`ts-jest` compiles **with** emit whatever the tsconfig says, so TypeScript 6 raises **TS5011** ("the `rootDir`
setting must be explicitly set") against a config that infers its common source directory. The fix belongs in
`jest.config.ts`, as a `transform`-level `tsconfig: { rootDir: '.' }` — **not** in the emitted
`tsconfig.json`. That file declares `noEmit: true` and is read by more than `tsc`: `scripts/rollup.config.ts`
hands it to `@rollup/plugin-typescript`, and the framework presets run `buildCompileTypeScript` over it. Putting an
emit-layout option there changes what those tools see, for the sake of the one tool that ignores `noEmit`.
(`.` and not `./src`: the tsconfig's `include` also covers `./*.ts` and `./scripts/**/*.ts`.) `ts-jest` merges
the inline object over the discovered tsconfig rather than replacing it, which is what keeps this narrow.

**`rootDir` alone only gets to the second blocker.** Generated projects are `"type": "module"` with
`module: node16`, so `ts-jest` emits ESM, and `jest` treats `.ts` as CommonJS unless told otherwise — every suite
then dies on "Must use import to load ES Module". So the `jest` answer runs in ESM mode throughout:
`extensionsToTreatAsEsm: ['.ts']` plus `useESM: true`, and `scripts/test.ts` / `scripts/test-watch.ts` append
`--experimental-vm-modules` to `NODE_OPTIONS` because `jest`'s ESM loader is built on `vm.SyntheticModule`,
which Node exposes only under that flag. All four pieces are load-bearing; drop any one and **zero tests run
while the exit code stays green**, which is why `src/templates.test.ts` asserts each of them.

On the framework presets the toolkits supply those pieces. `jest.config.ts` is
`defineObsidianPluginJestConfig` (`obsidian-dev-toolkit`), which turns on ESM for a `"type": "module"` project,
and `scripts/test.ts` is `typescript-dev-toolkit`'s `jest` runner, which appends the flag. The config keeps only
the stub mappings and `tsJestOptions.tsconfig`, which carries `rootDir` and replaces the toolkit's
`isolatedModules: true`, so it restates that. `standalone` keeps all four pieces inline.

The CommonJS alternative is a dead end, not an untried option: forcing `module: CommonJS` drags
`moduleResolution` down to `node10`, which TypeScript 6 rejects outright (TS5107, deprecated) and TypeScript 7
removes.
