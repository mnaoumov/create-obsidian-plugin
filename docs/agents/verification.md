# The three-tier verification and the plugin drift check

## Three-tier answer-space verification

The generator asks 24 questions — 22 choices plus two presence branches (`fundingUrl` and
`obsidianConfigFolder`, on which `buildTemplate` contributes `has-funding` under `fundingPlatform: custom` and `has-vault-true`/`false`).
They multiply out to **200,658,124,800** combinations, so "test every combination" is not one job. It is
three, each covering as much as its per-case cost allows.

| tier | per case | what runs it | coverage it can afford |
| --- | --- | --- | --- |
| plan (`src/verification/plan-checks.ts`) | ~32 us | strength-2 in `npm test`; `npm run verify:answer-space` | 5M-case stride sample + a strength-3 interaction pass, ~35 s |
| render (`src/verification/render-checks.ts`) | ~215 ms | strength-2 in `npm test`; `npm run verify:rendering` | strength 3, 265 cases, ~40 s across processes |
| install and gate (`src/verification/generated-project-checks.ts`) | minutes | `npm run verify:projects` | strength 2 under `npm`, ~50 cases, plus one case each for bun/pnpm/yarn |

None of them answers the question asked while actually editing a template — *what does this one
combination emit?* — because all three sweep. `npm run render:case -- <question>=<answer> …
--show=<paths>` (`scripts/render-one-case.ts`) renders exactly one case and prints the files named,
distinguishing "never emitted" from "emitted empty". Use it instead of writing another scratch
renderer; that habit is how a wrong transcript ended up quoted in a report.

`npm run gate:case -- <question>=<answer> … [--out=<dir>]` (`scripts/gate-one-case.ts`) is its
counterpart one tier down: it resolves versions, generates ONE case and runs the identical `runGate`
over it, in the minute or two one case costs rather than the hour `verify:projects` takes. That is the
tool for *does this combination actually build, and what did the bundler emit?* — the question asked
while changing a bundler's configuration, and the one the whole `WebAssembly` pass was driven from.

Give `--out` a folder with no `node_modules` in any parent. `npx` and module resolution climb to a parent's copy when they
do not find the project's own, so a stray one replaces the real error with an unrelated one (2026-12-30: a `commitlint`
missing under `bun` showed as `Found rules without implementation`). Give the real path too, never one through a symlink or a
junction: `import-x/no-useless-path-segments` then reports every correct `../<folder>/<file>` import as `should be "./<file>"`. When `lint` is red, the `commit` step fails on the same
findings in the pre-commit hook, and the `commit-msg` hook is never reached.

`--exhaustive` exists on the plan tier and is **not** the default: at the measured 32 us it is ~1780 hours
single-threaded and ~178 on ten workers, and the flag prints that projection before it starts.

**Six failure modes make a silent pass the default here, and every tier is shaped around them.**

1. **An unresolved partial renders as `''`, not an error.** A registered file whose partials were all
   left unresolved is written EMPTY — and an empty `.ts` compiles, an empty config reads as "no
   configuration", and every existence check on it passes. The plan tier catches it before rendering
   (`empty-emitted-file`); the render tier catches it in the bytes (`empty-file`).
2. **A test runner that collects nothing exits 0.** `Jest` and `vitest` both do, so the gate tier reads the
   collected test count out of the runner's summary and treats zero as a failure. It reads the `Tests`
   totals line with the color escapes stripped: both runners color it, and the escapes sit between
   the label and the count, which made every passing suite read as zero. The totals line is also the
   one `vitest` prints under its `minimal` reporter, which it picks by itself inside an AI coding session.
3. **A bundler that misnames the stylesheet exits 0.** Obsidian reads `styles.css` and nothing else, and
   three of the six bundler paths named it something else — so the gate tier's `styles` step checks the
   emitted artifact rather than the build's exit code. See "Every bundler has to be told to name the
   stylesheet `styles.css`" in [bundlers.md](bundlers.md).
4. **A bundler that leaves the `WebAssembly` module outside the bundle exits 0.** Obsidian ships `main.js`
   and nothing beside it, and three of the five bundlers emitted a sibling `.wasm` by default — so the
   gate tier's `wasm` step asserts no stray `.wasm` in `dist/build` AND the module's bytes inside
   `main.js`. Both clauses: without the second, a bundler that tree-shook the import away would pass on
   the first alone. See "Every bundler has to be told to INLINE the WebAssembly module into `main.js`" in [bundlers.md](bundlers.md).
5. **A bundler that code-splits exits 0.** `obsidian-lib` has dynamic imports, and `webpack` and `vite`
   (lib mode inlines them only for `umd` / `iife`, not `cjs`) each turned them into sibling chunks that
   `main.js` loads by name at runtime — so every path reaching one failed in an installed plugin. The same
   step also fails a bundle that `require()`s a package Obsidian does not supply, which is what `parcel`'s
   `node` context did for every dependency. Each bundler is told to keep one file: `rollup`
   `inlineDynamicImports`, `vite` `rollupOptions.output.inlineDynamicImports`, `webpack`
   `output.asyncChunks: false`; `esbuild` writes one `outfile`. `Parcel` has no such option: its default
   bundler makes every `import()` a bundle root. So `parcel-transformer-inline-imports.cjs` runs before its
   JavaScript transformer and rewrites a literal `import('x')` into `(async () => require('x'))()`, which
   `Parcel` wraps and evaluates only when reached. The obvious `Promise.resolve().then(() => require('x'))`
   does not work, because `Parcel` recognizes that shape as a dynamic import and splits it anyway. The gate
   tier's `bundle` step asserts `dist/build/main.js` exists and is the only script there. Its catch-all
   sibling, `release-files`, fails any other file there beyond `manifest.json` and `styles.css`. `Webpack`'s
   terser used to cut the bundled dependencies' license comments into a `main.js.LICENSE.txt` that no
   release ships, until `new TerserPlugin({ extractComments: false })` kept them inline in `main.js`.
6. **Hard-wrapped markdown lints clean and renders wrong.** Obsidian's parser runs with `breaks: true`, so
   every newline in a README or a demo-vault note becomes a `<br>` — both a README and a demo-vault note need one source line
   per paragraph, per list item, per blockquote line. Nothing in a generated project says so: `MD013` is
   off in the emitted `markdownlint` config, `dprint` excludes markdown, and `obsidian-dev-toolkit`'s demo-vault
   coverage suite checks the `# H1`, the link style and reachability rather than the prose form. So the
   render tier's `hard-wrapped-markdown` step reads the emitted `.md` bytes. Seven templates wrapped their
   prose before it existed, and every tier was green. Fenced code, tables, raw HTML and thematic breaks
   keep their own line structure; consecutive list items and blockquote lines are already one line each.

**No tier runs `npm run dev`, and none can: a watch task does not terminate.** The gate tier runs each
emitted script to completion, so `dev` is the one script whose *presence and text* are verified and
whose behavior never is. That is the whole reason `dev.ts` and `build.ts` could name different
bundlers on eight of the fifteen preset x bundler combinations while every tier stayed green. What
guards it instead is a unit test in `src/templates.test.ts` asserting the two scripts make the same
bundler decision across all fifteen — cheap, because it reads the rendered bytes rather than running
them. Anything else `dev` alone decides needs the same treatment; do not assume a tier will catch it.

The render tier also carries three **structural** checks, because a clean parse is not a clean file and
each of these is something composition produces rather than something a template author writes.
`await-outside-async` — a partial holding `await import(…)` rendered into a synchronous function, which
is TS1308 and a hard bundler parse error. `empty-block` — a wrapper that renders `if (prod) { <section> }`
emits `if (prod) { }` on every answer contributing nothing, which the emitted `ESLint` config rejects with
`no-empty`. `duplicate-declaration` — the per-answer-partial trap ("A line that is not really per-answer gets ONE partial" in `AGENTS.md`). None of the three is a syntax
error, so the parse pass sees nothing; all three are cheap enough to run over all 265 cases.

A fourth, `foreign-lint-directive`, is about which preset a line reaches. On a `standalone` + `ESLint` case,
it fails any inline directive naming a rule that only `obsidian-dev-toolkit`'s shared config turns on. See
"A lint directive for the shared config goes in an `_framework` section" in [lint-and-format.md](lint-and-format.md).

A fifth, `dangling-relative-link`, reads every relative link in an emitted `.md` file and fails one whose target a clone would not have: missing, outside the project, or emitted but kept out by an emitted `.gitignore`. The last is the case that shipped. The generator wrote the demo vault's scratch note and its `.gitignore` ignored it, so `01 Sample commands.md` linked a file every render had and no clone did, and `markdownlint`'s relative-links rule failed CI on the first push of two new plugins. No tier runs `lint:md`, which is why this reads the bytes. The scaffold no longer writes that note at all: `demoSetup.ts` creates it on first use, so a fresh checkout holds no file its own `.gitignore` drops.

Three rules that are easy to get wrong and were:

- **Enumerate questions from the feature option arrays, never from `FEATURE_REGISTRIES`.** That list is
  only the questions whose options contribute a partial, and copying it is precisely how `platformSupport`
  came to be prompted for and discarded, leaving `isDesktopOnly` out of every manifest ever generated.
- **Sharding walks the space on a stride coprime to its size, not by counting.** Consecutive ordinals
  differ only in the lowest dimensions, so a shard taking every Nth ordinal freezes any dimension whose
  radix shares a factor with N — with ten workers and the first two questions sized 2 and 5, every shard
  would test one of those ten combinations and report success.
- **A package name that resolves to nothing still reaches `package.json`.** `resolveVersions` falls back
  to the literal `latest` when a registry lookup fails, so that generating offline works; the cost is that
  a typo'd or dead package name looks ordinary until `npm install`. `npm run verify:answer-space --
  --check-registry` is the pass that catches it, and it is worth running before any release.

## A fourth check asks whether the output looks like a real plugin

The three tiers above all ask the same question — is the output valid? — over as much of the answer space
as each can afford. `verify:plugin-drift` (`src/verification/plugin-drift-checks.ts`) asks a different one, over a single
point in that space: does what the toolkit presets emit actually look like the real plugins
checked out beside this repo? The README advertises `obsidian-sample-plugin-extended` as the "Sample
output", so a divergence there is a documented promise being broken, and nothing measured it until this
existed. It found, among other things, that the conventional-commits answer had never registered `husky`:
the hooks were emitted, `husky` was installed, and no hook had ever fired.

Four things about it are load-bearing.

**The comparison runs against real-plugin-shaped answers, not the defaults.** `PLUGIN_SHAPED_ANSWERS` is measured
across the real plugins rather than chosen — `esbuild` and `vitest` are unanimous, all 31 carry
`@obsidian-typings/obsidian-public-latest`, 29 of 31 are not desktop-only. Comparing a
`webpack + biome + jest` generation against the real plugins would report drift that is really just "the user
answered differently", which is noise that would swamp the signal. `gitHubActions` is the one
no answer matches exactly: all but one carry the `release.yml` that `ci-and-release` emits, and about half
carry its `ci.yml`, which they are adopting one by one.

**A trait counts as the real plugins' only at unanimity, and there is a floor below which a divided trait is not
reported.** The first run had no floor and produced 1793 findings, all but a few dozen being one plugin's
own demo-vault notes and vendored files at 1 of 29. Below a majority the real plugins have no shape to match, only
contents.

**Findings are scoped by preset.** `all-in-one` and `demo` do not emit the same project, so a baseline entry
naming only the trait would let one of demo's forced framework components silence the same key under
`all-in-one`, where it would be a genuine surprise.

**`plugin-drift-baseline.json` is reconciled in both directions**, exactly as
`pinned-versions.json` is: an unrecorded difference fails, an entry whose difference has since gone fails,
and a moved `pluginCount` fails — the count is the evidence behind most of the judgements recorded there.

Dependencies and tsconfig `types` are deliberately not compared. Both were settled by following the
real plugins, and re-reporting them would re-litigate a closed decision.

The plugin set is discovered by scanning the parent directory for anything with both a `manifest.json` and a
`src/main.ts` — the same test `PROJECTS.md` applies, run against the filesystem rather than read out of a
roster that can drift. A plugin this generator scaffolded is left out, recognized by the `.create-obsidian-plugin.json` it carries: it echoes the generator's output back, so counting it measures the generator against itself. The first three such plugins moved every unanimous count and turned 16 baselined extras into traits "the real plugins" had. It reads the tracked set (`git ls-files`) on the real-plugin side and walks the tree on
the generated side, because a generated project is not a repository yet.

**A plugin that does not declare `@mnaoumov/obsidian-dev-toolkit` is left out too.** Missing and differing traits are
reported only at unanimity, so one co-maintained checkout with its author's own tooling (`obsidian-folder-notes`)
switched both kinds off, and the report still looked complete. When every count is one short of the total, look for
such a plugin before moving any count.

**When only some counts drop, each by one, a plugin left the workspace.** Find which one before you move a count: the
traits that dropped are the ones it carried, and `Compared against <n> plugins` is one lower. On 2026-12-29 the checkout
of `Consistent Attachments and Links` was removed, because its author maintains it again, and 18 entries moved at once
with no judgement changed.

**To parse or redirect its output, run `node scripts/verify-plugin-drift.ts --json` (or `--print-baseline`), not `npm run`.** Stdout then holds
the JSON and nothing else: the `Compared against <n> plugins` line goes to stderr, while `npm run` prints a banner of its own to stdout.
