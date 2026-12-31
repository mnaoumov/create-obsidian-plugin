# Dependency versions, pins and overrides

## Dependency versions are resolved at generation time

`addPackage(name)` records no version. `resolveVersions()` (`src/versions.ts`) fills one in per package:
an explicit `addPackage(name, version)` wins, then the pin table, then `^<current latest>` from
`registry.npmjs.org`; a failed lookup falls back to the literal `latest` so generating offline works.

**A package a toolkit also declares is held inside the toolkit's own range** (`CONSTRAINING_PACKAGES`). The
toolkits are released one at a time, so a `latest` can be a major the other has not adopted: on 2026-10-30
`typescript-dev-toolkit` 6.0.0 reached fresh projects beside the `^5.4.0` `obsidian-dev-toolkit` 7.4.0 declares,
and the two copies failed `npm run build` out of the box. So `obsidian-dev-toolkit` is resolved first, then
`typescript-dev-toolkit` inside `obsidian-dev-toolkit`'s range, and every other package either one declares, as a
dependency or a peer, takes the newest version inside the first toolkit's range that names it. `@mnaoumov/obsidian-lib`
is resolved third, inside `obsidian-dev-toolkit`'s range, and its peer ranges hold the rest too: a package several of the
three declare takes the newest version inside every range. On 2026-11-19 the toolkit admitted
`obsidian-integration-testing` 17 or 18 and `obsidian-lib` 11.0.0 only 17, so taking the toolkit's range alone gave 18.1.0
and every `npm` scaffold failed install with ERESOLVE. The spec is `^<that version>` when the caret range lies wholly
inside every range, otherwise the one range verbatim, or the exact version when several ranges hold it. A pin and an explicit
version still win, and `standalone`, which declares no toolkit, is untouched.

The pin table is the single source for three things — the exact spec written into `devDependencies`, the
generated project's `overrides` block (`npm`'s `$<name>` shorthand, only for pins that must also reach
nested copies), and its `pinned-versions.json`. A pin's `check` is emitted only when the package it
reads from is in the project; otherwise its `manualCheck` is, so the file never carries a command that
cannot run. Two of the pins are load-bearing: `typescript@latest` is outside `typescript-eslint`'s peer
range, and `@codemirror/*` must match Obsidian's exact peers.

`copyTemplates` takes the resolved map as an optional argument and stays synchronous — the rendering tests
call it ~60 times and must not touch the network.

`ADVISORY_OVERRIDES` is a **second, separate** table for overrides that exist only to clear an `npm` audit
advisory in a package the project never declares. The pin table cannot express those: there is no
declared spec for `npm`'s `$<name>` shorthand to reuse. Each entry names the direct dependencies whose
subtree carries the advisory, so a project gets only the entries its tree needs. `standalone`
reaches `webdriverio` only through the `wdio-obsidian` answer, whose `wdio` 10 tree is separate from the 9.27 one of
`obsidian-integration-testing`. So an advisory in `webdriverio`'s subtree needs both `@wdio/cli` and
`obsidian-integration-testing` in `requires`, and a gate case on each side. `jest` and `jsdom` hide a missing entry, because they
bring the `minimatch` and `parse5` overrides themselves: gate `standalone` with `testRunner=none` too. Each entry still
emits a `pinned-versions.json` entry with a runnable check. The gate's `audit` step fails only at `high`, so it reads `npm audit --json` and lets through an
advisory listed in `UNPATCHED_ADVISORIES` (`src/versions.ts`), one with no patched release, by its GHSA id rather
than by the package count: `npm` marks every package between the advisory and the project `high` too, so one
advisory reads as seven. Any other `high` still fails. When a patched release ships, the entry moves to an
override. The table holds the six
`domutils` 3 advisories of 2026-12-22: `cheerio-select` 2.1.0 calls an `isTag` that `domutils` 4 removed, so forcing 4 breaks
`cheerio` on every framework preset. A `standalone` project reaches them only through `rollup-plugin-postcss`, and there
forcing `css-select` 7 clears them, because `svgo` passes it an adapter of its own.

`pnpm` 12 reads neither block of `package.json`, so `buildPnpmOverrides` writes the same forcing into the `overrides` map of the emitted
`pnpm-workspace.yaml`. Its specs are literal, because `pnpm` 12 deprecates `$<name>` with a warning on every install, and it keeps
the range keys below, which `pnpm` matches as `npm` does. The gate's `audit` and `pins` steps run only under `npm`, so
no tier but a `pnpm` build notices an override lost there.

An override that must replace only one major of a package is keyed by the range its consumer declares, as
`minimatch@^10.2.2` is. `npm` and `bun` honor it. `buildResolutions` leaves it out, because `yarn` 1 fails the install on it.

`REGRESSION_OVERRIDES` has the same shape for an override that steps back from a broken release of a package the project
never declares. Its one entry holds `@lezer/lr` on 1.4.13 for every `parcel` project: 1.4.14 throws on a dialect the grammar
lacks, and `@mischnic/json-sourcemap` 0.1.1, which `parcel` reads `package.json` with, always passes one, so every build
failed ([upstream issue](https://github.com/mischnic/json-sourcemap/issues/2)). A direct dependency whose new major the
project cannot take goes in the pin table instead, as `solid-js` (its compilers still peer on `Solid` 1), `sass` and
`sass-embedded` (`vite` and `esbuild-sass-plugin` peer on 1) and `ts-loader`
(10 needs TypeScript 7) do. `gate:case` is what finds these: a new upstream major reaches fresh projects the day it ships,
with no change here.

`PEER_OVERRIDES` is a further table, for an override that clears no advisory but a `npm warn ERESOLVE overriding peer
dependency`: a nested package peering on an older major than the project resolves. `eslint-plugin-obsidianmd`'s
`eslint-plugin-import`, `@microsoft/eslint-plugin-sdl` and `eslint-plugin-react` peer on `eslint` 9 at most, and the
project has `eslint` 10, so every framework project's `check:dependencies` failed on the warnings. Each entry is
emitted as `npm`'s `$<name>` shorthand, which points those peer edges at the project's own spec, and only when the
project declares that package itself, because `npm` refuses the shorthand otherwise. It is left out of `resolutions` and `pnpm-workspace.yaml`,
since `yarn` reads no `$<name>` and neither `yarn` nor `pnpm` warns this way. Each entry also writes a
`pinned-versions.json` entry whose check reads the stale peer range, so the override retires once the range widens.
The real plugins carry the same `"eslint": "$eslint"`.

## Framework projects are born opted in to the dependency check

`configureDependencyCheck` (`src/features/preset/dependency-check.ts`) gives every framework preset
`typescript-dev-toolkit`'s `check:dependencies`, which the toolkit's `gate()` runs first. It fails on an advisory at
ANY severity and on any `npm warn` a clean install prints, so three things make a fresh project pass it. The
overrides above cover the moderate and low advisories too (`glob`, `katex`, `eslint-plugin-n`, as the real plugins
do). `allowScripts` denies the install scripts the tree never needs (`DENIED_INSTALL_SCRIPTS`, collected through
`addAllowScript`). `dependency-check-exceptions.json` lists each `UNPATCHED_ADVISORIES` entry the project reaches,
expiring 90 days after generation, and only those it reaches, because the check fails a live exception that covers
no finding: that is what each entry's `requires` is for. The gate tier's `dependencies` step runs the generated
project's own `check:dependencies` under `npm`, so `verify:projects` measures the whole answer space against the
check rather than one case.
