# The emitted scripts: build, dev, format, gate and the toolkit split

## Two-tier script strategy

- **All-in-one/demo presets**: thin wrapper scripts that call the matching toolkit module — `@mnaoumov/obsidian-dev-toolkit/bundlers/esbuild`, `.../linters/eslint`, `.../version`, `@mnaoumov/typescript-dev-toolkit/test-runners/vitest`, `.../gate`, and so on, each wrapped in `typescript-dev-toolkit`'s `wrapCliTask`. The plugin code imports `@mnaoumov/obsidian-lib` (and `@mnaoumov/typescript-lib` where it needs a generic helper). Updates propagate via `npm update`. Every command has its own module.
- **Standalone preset**: fully inlined self-contained scripts with no `@mnaoumov` package dependency.

The `ESLint` *config* follows the same split. The framework presets wrap `defineEslintConfigs` in `scripts/eslint-config.ts`, and `standalone` inlines its config in the root `eslint.config.mjs`. See "Root configs are thin wrappers" in [lint-and-format.md](lint-and-format.md).

**Four scripts are the documented exceptions: they split on the TOOL first, not the preset.**

`build.ts` and `dev.ts` split on the **bundler**, and they must stay the same decision made once —
`dev` is `build` in watch mode. Splitting on the preset first is what made every framework preset run
`esbuild` whatever was answered, while still installing the chosen bundler and emitting its config for
nothing to read. `build.ts` was fixed in `9fe2d67` and `dev.ts` was left behind, which is exactly how
the two came to disagree: `npm run build` ran `webpack`, `npm run dev` ran `esbuild`, both green.

Under each, the presets split. On the framework presets every bundler is an `obsidian-dev-toolkit` adapter
(see "On the framework presets every bundler is an obsidian-dev-toolkit adapter" in [bundlers.md](bundlers.md)): `esbuild` and `parcel` call the
toolkit's `build()` / `dev()`, and `vite`, `rollup` and `webpack` run their own command line (`adapter-cli`), `build`
after `build:compile` and `dev` with `--watch`. On `standalone` `esbuild` writes its own inline, and the four
command-line bundlers share one script (`cli-bundler`). On the `dev` side that shared script is two lines:
`build.ts` already reads `dev` off `process.argv` and derives the watch flag, `dist/dev`, sourcemaps and the
`.hotreload` marker from it, so `dev` re-enters it rather than restating any of that.

**The copy into the vault is called from each bundler's own end-of-build hook, never from `build.ts`.** `build.ts` runs
the bundler with `execSync`, which returns only when the watcher ends, so a copy written after that call never ran during
`npm run dev`, and neither did the `hotReload` reload. `scripts/copy-to-obsidian-plugins-folder.ts` holds the copy and the
reload, and four hooks call it: `rollup` and `vite` from `writeBundle`, `webpack` from `afterEmit`, `parcel` from the
`bundler.watch` callback on `buildSuccess`. A production build registers no hook. No tier runs `dev`, so
`src/templates.test.ts` pins each hook, and a change to one is checked by running that bundler's `dev` by hand with
`OBSIDIAN_CONFIG_FOLDER` set and editing a source file.

**On `standalone`, `parcel` runs through its JavaScript API, in `scripts/parcel.ts`, which `build.ts` starts like the
other bundlers' commands.** Its command line could not do two things. `parcel build` has no `--watch`, so `npm run dev`
died on an unknown option. And it has no option for the project root: `parcel` takes the folder of the nearest
`yarn.lock`, `package-lock.json` or `pnpm-lock.yaml`, and does not know `bun.lock`, so a lockfile above a `bun` project
made that folder the root. `parcel` then read the `packageExports` setting from that folder's `package.json` and
`Svelte` failed to resolve. The `bun` partials pass an `inputFS` whose root lookup answers the project folder, as
`obsidian-dev-toolkit`'s `parcel-project-root.ts` does. The command line also installed any missing `@parcel/*` plugin
in the middle of a build, and the API does not, so an answer that needs one declares it (`wasm` declares the two behind
`data-url:`).

**Standalone deliberately does not gain `obsidian-dev-toolkit`'s `dev()` behavior.** That `dev()` is not
just a watcher: it also watches `node_modules` recursively and, on a change, disposes the `esbuild`
context and re-runs the whole pipeline including `build:compile`. That exists to compensate for
the toolkit's own `build:compile` step, which standalone has not got — and standalone's premise is a
self-contained script with no framework. Porting it would buy ~25 lines of debounced fs watching and
process restart for no equivalent benefit. That was asked and answered; do not re-open it.

The two format scripts split on the **formatter** for the same class of reason, and so do the two lint scripts
on the linter. What `npm run format` runs is decided by the formatter answer, and each formatter then splits by
preset: the framework presets call the toolkit's runner for it (`obsidian-dev-toolkit`'s for `dprint`, which falls back
to its bundled `dprint.json`, and `typescript-dev-toolkit`'s for `prettier` and `biome`), each taking the staged paths,
and `standalone` runs a plain `execSync`. Splitting on the preset first is what let the framework half import the
`dprint` runner whatever was chosen — installing `prettier` or `biome`, emitting its config, then running `dprint` over it,
with `dprint` not even a dependency.

## The framework presets expose the Community directory scanner locally

`npm run check` runs `check-plugin --scanner` through `scripts/check.ts`, using the CLI supplied by `@mnaoumov/obsidian-dev-toolkit`. It runs manifest and release checks plus the Community directory scanner; the README and `CONTRIBUTING.md` describe it and its network requirement. `all-in-one`, `demo` and `docs-showcase` all carry it. `standalone` keeps its self-contained scripts, and `official-sample` keeps upstream's scripts.

## `npm run gate` is emitted on every framework preset

`scripts/gate.ts` is the one-line wrapper over `typescript-dev-toolkit`'s `gate()` that every real plugin ships
byte for byte: the release preflight's checks, reachable before committing. Both framework presets register
it beside `version`, and its `CONTRIBUTING.md` line is a `framework` partial. The toolkit's `gate()` requires only `build`, which every preset registers, and runs `format:check`, `spellcheck`,
`lint:md` and `lint` through `npmRunOptional`, so a project that answered `none` for any of those tools
still gets a gate that passes. Its predecessor in the retired `obsidian-dev-utils` required all five before its 107 release, and the gate was emitted only
where the answers had registered every one of them.

## Every answer says whether the toolkits run it

`src/verification/toolkit-parity.test.ts` puts every answer value in exactly one of three tables. `TOOLKIT_BACKED`
lists the answers a toolkit runs, each with the module the emitted `all-in-one` project imports, or the
toolkit's reusable workflow one of its workflows calls, and the test renders the answer and checks that
import or `uses:`. `AWAITING_TOOLKIT` lists the tools the toolkits do not run yet, with what each lacks;
it is empty since every tool answer switched over in October 2026, and a new tool option starts there. `NOT_TOOLKIT_CONCERN` lists answers that are not tooling. A new option
fails the test until it is classified. When toolkit support for an awaiting entry ships, switch its
framework templates to the toolkit, delete the project's own copy, and move the entry to `TOOLKIT_BACKED`.

## `.env.example` names every key a clone can set

`.env` is written from the `obsidianConfigFolder` answer and git-ignored, so every template preset also emits `.env.example`: each key under a comment, commented out, with a placeholder and never the answer's own path. A key that only some answers read goes into its `staged-files`-style seam from the partial that brings the reader, as `NANO_STAGED` does with `toolkit-nano-staged`: `getNanoStagedConfig()` loads `.env` and reads it, and `standalone` reads it nowhere. The toolkits' other switches (`LINT_MD=0` and so on, one per script) are theirs to document. The render tier's `env-example` check fails a key the emitted scripts read and the file does not name. `SELF_SET_ENV_KEYS` in `src/verification/render-checks.ts` lists the ones `build.ts`, the bundler or the shell set, which belong in no `.env`. A key a toolkit starts reading from `.env` appears in no emitted file, so `collectEnvKeys` names those by hand.

This repo has a `.env.example` too, and a script that reads one of its keys calls `loadEnvFileIfExists()` first.
