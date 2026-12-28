# The bundlers and the styling: what each has to be told

## On the framework presets every bundler is an obsidian-dev-toolkit adapter

`esbuild` and `parcel` call the toolkit's `build()` and `dev()` (`bundlers/esbuild`, `bundlers/parcel`). `vite`, `rollup` and
`webpack` keep their own config file, which holds the toolkit's plugin and little else: `obsidianPluginVite()`,
`obsidianPluginRollup()` with the `rollup` command line's `input` and `output.dir`, and
`new ObsidianPluginWebpackPlugin()` with the TypeScript loader rule. The adapter does the Obsidian layout: the
externals, one CommonJS `main.js` with every dynamic import inlined, `styles.css`, the banner, the manifest copy and
the deployment into the vault. So none of the plugin files, `.parcelrc`, `targets` block or bundler-specific workarounds
in the sections below reach a framework project. Those sections describe `standalone`, which keeps its own config for
every bundler.

**The answers become one option set, `scripts/build-options.ts`**, which every builder reads: `framework` (`react`,
`preact`, `solid`, `svelte`, `vue`), `styles` (`{}` for plain CSS, plus `postcss`, `tailwind` or `cssModules`), `wasm` and
`reload` (`false` for `hotReload: none`, `'obsidian-cli'` for that answer). Each answer registers its part through
`TemplateBuilder.addBuildFramework` / `addBuildStyles` / `addBuildOption`. A project with no option gets no file and
calls the builders bare, which is exactly what every real plugin's `scripts/build.ts` does. The JSX settings come from
the toolkit's tsconfig preset (`TemplateBuilder.addTsconfigExtends`, `@mnaoumov/obsidian-dev-toolkit/tsconfig/<name>.json`;
`vue` has none, its components carry no TSX), and the stylesheet and `.wasm` import types from its `types/styles` and
`types/wasm`. `Sass` is the one styling answer the `styles` option does not compile, so `rollup` and `webpack` keep their
own `scss` plugin and rule, and the toolkit merges what they emit into `styles.css`.

**The TypeScript step is esbuild-based on `rollup` and `webpack`** (`rollup-plugin-esbuild`, `esbuild-loader`), because
`@rollup/plugin-typescript` and `ts-loader` call TypeScript's JavaScript API, which TypeScript 7 no longer has. So
neither type-checks, and the `vite`, `rollup` and `webpack` `build` scripts run `build:compile` first, as the toolkit's
`esbuild` and `parcel` builds do.

## The PostCSS config must be named `postcss.config.cjs`, and Tailwind is v4

**This is `standalone`'s.** On the framework presets `obsidian-dev-toolkit`'s adapters do it; see "On the framework presets every bundler is an obsidian-dev-toolkit adapter".

Two silent failures, stacked. Every consumer finds the config through `postcss-load-config`, and the
copy `esbuild-postcss` bundles is v3, whose search places stop at `postcss.config.cjs`. An `.mjs` name
matched nothing — and finding nothing is not an error there, it just runs with no plugins — so on
`standalone` + `esbuild` neither `autoprefixer` nor `Tailwind` had ever run, with the build green
throughout. `.cjs` is the one name every version of the loader, plus `parcel`, `vite`, `webpack` and `rollup`,
agree on; it still loads the real config from `scripts/postcss.config.ts`, with a plain `require`.

`Tailwind` is configured for **4**, which is what gets installed: the `PostCSS` plugin is
`@tailwindcss/postcss`, the stylesheet says `@import "tailwindcss"` rather than the three `@tailwind`
directives, and there is no JavaScript config at all — v4 detects its sources itself. `tailwindcss`'
own default export is now a stub that warns you reached for the wrong package, and its return type is
`void`, which is why the v3-shaped config failed `no-confusing-void-expression`. The lint error was the
compiler pointing at a real fault, not a style complaint.

## Every bundler has to be told to name the stylesheet `styles.css`

**This is `standalone`'s.** On the framework presets `obsidian-dev-toolkit`'s adapters do it; see "On the framework presets every bundler is an obsidian-dev-toolkit adapter".

`src/main.ts` imports the stylesheet purely for its side effect, so the bundler emits one — that is what
every `src/main.ts@import_*.ejs` comment means by "if you want to have a styles.css file in your build
output". Obsidian loads a plugin's stylesheet from **`styles.css` and nothing else**, and no bundler
picks that name on its own. Three of the six paths shipped a stylesheet the app never opened, with a
green build the whole time:

| path | emitted before | what names it now |
| --- | --- | --- |
| `webpack` | `styles.css` | `MiniCssExtractPlugin({ filename: 'styles.css' })` — always did |
| `rollup` | `styles.css` (`postcss`); `assets/output-<hash>.css` (`scss`) | `postcss({ extract: … })` / `scss({ fileName: … })` — rollup-plugin-scss 4 ignores a string `output` |
| `esbuild` (framework) | `styles.css` | `obsidian-dev-toolkit`'s own `renameCssPlugin` — always did |
| `esbuild` (standalone) | `main.css` | a local `renameCssPlugin`; the CSS lands beside `outfile` |
| `vite` | `<pluginId>.css` | `build.lib.cssFileName`; lib mode names it after the package |
| `parcel` | `main.<hash>.css` | `parcel-namer-obsidian.cjs`; sibling bundles are content-hashed |

**Each fix is config-level, and a shared post-build rename would have been wrong.** `dev` runs the four
CLI bundlers under `--watch` (`build.ts@bundler_cli-bundler.ejs`), so a rename after `execSync` returns
fires once and never again on a rebuild — and `dist/dev` is copied wholesale into the vault, so the
name has to be right there too. The two `esbuild` paths use `build.onEnd`, which does run per rebuild;
the standalone one is registered **before** `copyToObsidianPluginsFolderPlugin`, since `esbuild` runs
`onEnd` callbacks in plugin order and the copy has to see the renamed file.

`Rollup` differs from the rest in one more way: it has no CSS handling at all, so a styling answer that
gives it no plugin fails the build outright, parsing the stylesheet as JavaScript. Plain `css` did
exactly that. Every styling answer except `none` and `scss` therefore adds the one shared
`rollup-postcss` partial (import, unwrap and `post-plugin`), which with no `PostCSS` config passes the
CSS through and extracts it to `styles.css`.

`Parcel` needed a second plugin file for the same reason it needed the first: every other bundler takes an
output name as an option, and `Parcel` takes a namer — as it takes a resolver where the others take an
`external` list.

**The gate tier asserts the artifact, not the exit code.** `npm run build` exiting 0 is what let this
live: `checkStyles` (`src/verification/generated-project-checks.ts`) now runs after `build` and, when an emitted
`src/` module imports a stylesheet, insists that `dist/build/styles.css` exists, is non-empty, and is
the only `.css` in the folder — the last clause being what catches a half-fix that writes `styles.css`
and leaves the misnamed original beside it. The trigger is read out of the generated modules, `src/main.ts`
first and `src/docs/` excluded, rather than from `answers.styling`, for the reason `runScriptStep` gives
about scripts: `DEMO_OVERRIDES` forces `styling: 'scss'` on the demo preset whatever was answered.

## A CSS module is reached through its class names, never a bare import

**This holds on every preset.** A CSS module is a JavaScript module that exports its scoped class names,
and `vite` gives it `moduleSideEffects: false`, so a bare `import './styles/main.module.css'` is dropped
together with its CSS: `vite` + css-modules emitted no `styles.css` on `standalone` and `all-in-one`, with
the build green. So `src/main.ts` imports nothing for `css-modules`. The answer ships
`src/styles/sample-css-module-command.ts` instead, a `Sample CSS module` command whose Notice carries the
module's `sampleNotice` class, reached from each preset's `plugin.ts` through its `import` / `onload`
seams the way the wasm sample is. The rule needs a declaration too: every minifier drops an empty one,
which is how `esbuild` emitted an empty `styles.css` before.

**`src/styles/css-modules.d.ts` is emitted on the framework presets too.** TypeScript takes the first of
two patterns with equally long prefixes, so a `*.css` declaration read before `*.module.css` types the
module `any` and the typed lint rules reject every use of its class names. `obsidian-dev-toolkit`'s
`types/styles` declared them in that order until 3.4.1, and the project's own file, which is in the
program before any `types` entry, is what kept the class names typed. From 3.4.1 the toolkit types them
itself and the file is redundant there, but harmless: it is spelled `*module.css` because the same
pattern string would merge with the toolkit's into a duplicate default export.

## Every bundler has to be told to INLINE the WebAssembly module into `main.js`

**This is `standalone`'s.** On the framework presets `obsidian-dev-toolkit`'s adapters do it; see "On the framework presets every bundler is an obsidian-dev-toolkit adapter".

The stylesheet rule's twin, and it cost two of the five bundler plugins their place. `wasmSupport: wasm`
used to emit a `.d.ts`, a README telling the user to go build a module, and a bundler integration — and
**nothing that imported a `.wasm`**, so none of the five integrations had ever run. The answer now ships
one: `src/wasm/module.wasm`, 39 bytes, one export `answer()` returning 42, taken from CodeScript
Toolkit's demo vault, with its WAT source beside it as documentation and `src/wasm/answer.ts` loading it.

**Obsidian ships `main.js`, `styles.css` and `manifest.json` and nothing else.** A bundler that emits the
module as a separate `.wasm` produces a plugin that works in the repo and is broken everywhere it is
installed, with `npm run build` exiting 0 throughout. Three of the five did exactly that by default.

**And an Obsidian bundle is `cjs`, which rules out the WebAssembly/ESM-integration proposal entirely.**
Every plugin implementing it — `esbuild-plugin-wasm` and `vite-plugin-wasm`, both of which were installed
here — reaches the module through a **top-level `await`**, which `esbuild` supports only for `esm` output
and which `vite` needs `vite-plugin-top-level-await` for. Neither could ever have worked in a plugin, and
nothing said so because nothing imported a `.wasm`.

| bundler | emitted before | what inlines it now |
| --- | --- | --- |
| `esbuild` | `wasmLoader()`, deferred: a sibling `.wasm` fetched at runtime | `esbuild`'s own `loader: { '.wasm': 'binary' }` — no plugin, no await |
| `rollup` | inlined under `maxFileSize`, by luck of the size | `wasm({ targetEnv: 'auto-inline' })` — always inlined, and no `fs` branch |
| `vite` | `vite-plugin-wasm` | `./module.wasm?url` plus `build.assetsInlineLimit` |
| `webpack` | `experiments.asyncWebAssembly`: a `.wasm` chunk | a `module.rules` entry with `type: 'asset/inline'` |
| `parcel` | native `.wasm` resolution: a sibling bundle | the `data-url:` scheme |

So the import yields something different under each — bytes, a loader function, or a `data:` URL — and
`src/wasm.d.ts` and `src/wasm/answer.ts` are therefore **per-bundler whole-file partials** behind one
signature, `getWasmAnswer(): Promise<number>`. Two details in there were each a compile error first:
`WebAssembly.Module` is declared as an EMPTY interface, so `WebAssembly.instantiate(bytes)` in one call
resolves to the already-compiled-module overload and returns a bare `Instance` (TS2339) — hence `compile`
then `instantiate`; and `parcel` percent-encodes its data URL payload, so `/` arrives as `%2F` and `atob`
throws without a `decodeURIComponent` first.

**Something has to CALL it.** A bundler tree-shakes an export nothing uses, so an unimported or unused
module drops out of the bundle with the build still green — which is the original defect wearing a
different hat. `src/wasm/sample-command.ts` registers a `Sample WASM answer` command, and all three
preset `plugin.ts` partials gained `import` / `onload` seams to reach it. The gate's `wasm` step asserts
the artifact rather than the exit code: no `.wasm` beside `main.js`, and the module's bytes present
inside it in one of the four encodings the five bundlers produce.

**The rule is general: every answer that emits a module of its own reaches it from each preset's
`plugin.ts`, through that preset's `import` / `onload` seams.** `i18next` and `typesafe-i18n` were emitted and
never imported on `standalone` and `demo`, CodeMirror on `standalone`, and `lit` / `preact` / `solid` on `demo`,
all with every tier green, because an unreached module is not even parsed. `demo` wires its forced
frameworks through the same per-framework partials as everything else rather than naming them in the
whole file: `demo + preact|solid` drops the forced `react` for the JSX runtime, and a hard-coded `react`
import then named a file that was never emitted. `src/templates.test.ts` pins both directions under all
three presets: each answer's entry module is imported, and `plugin.ts` imports nothing that was not
emitted. A new answer with a module of its own goes into its `ENTRY_MODULES` table.

Both unit runners alias every `.wasm` import to `scripts/wasm-module-stub.ts`, exactly as they alias
`.svelte` / `.vue` to the component stub: the emitted `src/plugin.test.ts` imports `plugin.ts`, which now
reaches the module, and neither runner can load one — `vitest` fetches it from a dev-server URL that does
not exist, `jest` has no transform for the extension.

## Every bundler has to resolve the `browser` export condition

**This is `standalone`'s.** On the framework presets `obsidian-dev-toolkit`'s adapters do it; see "On the framework presets every bundler is an obsidian-dev-toolkit adapter".

A plugin runs in Obsidian's renderer, but the bundles are built for a Node-shaped target so that builtins
stay external. Resolving only the `node` condition hands `Solid` and `Svelte` their SERVER builds, where
`render` / `mount` never mount a view, and the build still exits 0. `esbuild` asks for `conditions:
['browser']`, `rollup` for `nodeResolve({ browser: true })`, and `webpack` for `resolve.conditionNames:
['browser', '...']`. `Webpack` lacked it until a `webpack` + `svelte` bundle was found carrying
`svelte/src/index-server.js`. No tier can see this, because the gate builds and never mounts a view. So
`src/templates.test.ts` pins the `webpack` line.

`Parcel` takes the condition from its target's `context`, not from an option, and its `node` context did the
`webpack` defect and a worse one: it also bundled NO package, so `main.js` required `svelte` / `solid-js` from a
`node_modules` no installed plugin has. That hid the first defect, and it hid that `parcel` had never compiled
`Solid` at all — its own transformer emits a React-style runtime import that `solid-js` does not export, and
nothing resolved the import. The target is now `electron-renderer`, which `Parcel` treats as both a browser
context (the `browser` condition) and a `node` one (builtins stay external, and the resolver may exclude
`obsidian`), plus `includeNodeModules: true` and `@parcel/resolver-default.packageExports`, all in
`package.json@targets_parcel.ejs`. `Parcel` + `Solid` gets a static `babel.config.json` carrying
`babel-preset-solid`. `Vite`'s lib build was measured and resolves the browser builds already.

**The gate tier now sees the bundling half.** The `bundle` step fails `unbundled-dependency` when `main.js`
`require()`s anything but a Node builtin, `obsidian`, `electron`, `@codemirror/*` or `@lezer/*`
(`findUnbundledRequires`). The condition half stays test-pinned only: no tier mounts a view.

`Webpack` + `Solid` also needs a `babel` pass of its own: `jsx: preserve` makes ts-loader emit the JSX
untouched and rewrite `./view.tsx` imports to `./view.jsx`. A post-enforced `babel-loader` rule
(`webpack.config.ts@rule_solid.ejs`, `babel-preset-solid` only) compiles it after ts-loader, and
`extensionAlias` maps `.jsx` back to `.tsx`.

## On rollup, a Vue SFC's TypeScript is stripped by a babel pass of its own

**This is `standalone`'s.** On the framework presets `obsidian-dev-toolkit`'s adapters do it; see "On the framework presets every bundler is an obsidian-dev-toolkit adapter".

`rollup-plugin-vue` hands a `<script lang="ts">` block on as a virtual module (`…vue?vue&type=script…lang.ts`)
and compiles none of it, and `@rollup/plugin-typescript` compiles only files in the tsconfig program, which a
virtual module never is. So the `vue` answer on `rollup` adds a `babel` pass right after `vue()` carrying only
`@babel/preset-typescript`, scoped to those modules, with `configFile: false` so a JSX preset another
framework configures cannot reach them first. On `demo` it was exactly that `react` pass that died on the
TypeScript; on `all-in-one` `rollup`'s own parser did.

It stayed hidden because nothing imported the component: `plugin.ts_demo.ejs` registered only the `react` and
`svelte` views, and a bundler never compiles a module nothing reaches, so `demo` + `rollup` built green while
claiming `Vue`. A forced framework needs its view registered, which `src/templates.test.ts` now asserts.
`standalone` had the same hole for every framework: `plugin.ts_standalone.ejs` had no seam for a view, so
whichever framework was answered, its component was written and never compiled. It now registers the
answered view like `all-in-one` does, and the same test covers both presets over every framework. The
`openViewOnLayoutReady` helper both need is one `ui-view` partial per preset, not one copy per framework.

## On rollup, the TypeScript plugin is handed a TypeScript that knows each file's module format

**This is `standalone`'s.** On the framework presets `obsidian-dev-toolkit`'s adapters do it; see "On the framework presets every bundler is an obsidian-dev-toolkit adapter".

`@rollup/plugin-typescript` (12.3.0, the latest) asks `ts.getModeForResolutionAtIndex` for each import's
resolution mode without passing the compiler options, and TypeScript answers `undefined` without them. So the
plugin's program resolves every import in `src/` under the `require` condition, while `tsc` resolves them as
`import`. A dual package then loads twice: `obsidian-lib`'s `.d.cts` pins `@codemirror/state` with
`resolution-mode: import`, the sample's own import gets `index.d.cts`, and the codemirror sample's
`implements StateFieldSpec` printed TS2416 three times on every `rollup` build while plain `tsc` passed.
`scripts/rollup.config.ts` therefore passes the plugin's `typescript` option a copy of TypeScript whose
`getModeForResolutionAtIndex` supplies `module: Node16`. It is fixed there rather than in the sample, because
any user code that mixes `obsidian-lib`'s codemirror types with its own `@codemirror/*` imports meets the
same split. Turning the plugin's type check off was the other option and was refused: on `standalone` it is
the `rollup` build's only type check.

The same `typescript({...})` block also overrides `inlineSourceMap` / `inlineSources` to follow `isProduction`.
The emitted `tsconfig.json` inlines a source map, and a production build writes none, so every production build
warned that nothing would output the map. No tier fails on a build warning, so `src/templates.test.ts` is what
pins both fixes.
