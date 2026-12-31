# Contributing

Contributions are welcome! Here's how to get started.

## Filing an issue (for AI agents and humans)

Open issues through the [issue forms](https://github.com/mnaoumov/create-obsidian-plugin/issues/new/choose), not as blank issues.

Filing from the CLI or the API (`gh issue create --body`, or an AI agent filing for you) skips the form, and `gh issue create --template` cannot load an issue form. In that case, open the matching form in [`.github/ISSUE_TEMPLATE/`](https://github.com/mnaoumov/create-obsidian-plugin/tree/HEAD/.github/ISSUE_TEMPLATE), copy every field as a `### <label>` heading in the form's order, and fill in each one. Always state the version you used and your operating system.

## Prerequisites

- [Node.js](https://nodejs.org/) (latest LTS recommended)
- `npm` (comes with Node.js)

## Setup

```bash
git clone https://github.com/mnaoumov/create-obsidian-plugin.git
cd create-obsidian-plugin
npm install
```

The maintenance scripts take a few settings from `.env`. To change one, copy `.env.example` to `.env` and fill in what you need. Every key in it is optional, and `git` ignores `.env`.

## Development Workflow

### Build

```bash
npm run build
```

### Commit

This project uses [Conventional Commits](https://www.conventionalcommits.org/). Use the interactive commit prompt:

```bash
npm run commit
```

### Lint

```bash
npm run lint
npm run lint:fix
```

### Format

```bash
npm run format:check
npm run format
```

### Test

```bash
npm run test
```

The tests also check tool names in repository Markdown, Markdown/`EJS` templates and decoded issue-form prose with the shared `obsidian-dev-toolkit` rule. Add new spellings to the toolkit's shared list. Generated framework projects inherit the same default-on rule through their Markdown configuration.

### Verify the answer space

The 24 questions multiply out to over 150 billion combinations, so `npm run test` covers every *pair*
of answers and the three `verify:*` scripts go deeper on demand. They are not part of `npm test` because
they take from half a minute to the better part of an hour.

```bash
npm run verify:answer-space   # ~35s: 5M-case sample + a strength-3 interaction pass, no I/O
npm run verify:rendering      # ~40s: renders 265 projects and checks the emitted bytes
npm run verify:projects       # the long one: generates, installs and gates ~50 real projects
```

A fourth script asks a different question — not whether the output is valid, but whether it looks like a
real plugin. It and the link check below are the only ones that read anything outside this repo:

```bash
npm run verify:plugin-drift    # ~2s: the two toolkit presets against the real plugins
npm run verify:upstream-links  # <1s: every link into obsidian-lib's source resolved against its checkout
```

The last one runs what `npm publish` would ship rather than the source. `prepublishOnly` runs it, after
`verify:upstream-links`:

```bash
npm run verify:tarball         # a few minutes: packs, scaffolds the --yes defaults, then install, pins, build and gate
```

Worth knowing:

- **Run `npm run verify:answer-space -- --check-registry` before a release.** It asks the registry about
  every package the generator can declare. A name that resolves to nothing still reaches `package.json`,
  because version resolution falls back to the literal `latest` so that generating offline works — so a
  dead package name only shows up as a failed `npm install` in someone else's project.
- `verify:projects` accepts `--limit=N` for a quick subset and `--keep` to leave failing projects on disk
  for inspection. Both it and `verify:rendering` take `--out=<dir>`; point it somewhere short if Windows
  path lengths bite.
- `verify:answer-space --exhaustive` checks all 200,658,124,800 combinations. It prints its projected cost
  first — on a 12-core machine that is roughly 134 hours.
- `verify:plugin-drift` scans the checkout's parent directory for plugins — anything with a
  `manifest.json`, a `src/main.ts` and `@mnaoumov/obsidian-dev-toolkit` in its `package.json` — so it only does anything on a machine that has them checked out
  beside this repo. `--plugins-dir <dir>` points it elsewhere. It exits 1 rather than reporting a clean pass
  when it finds none. Every difference it reports has to be either fixed or recorded in
  `plugin-drift-baseline.json` with the reason it is deliberate;
  `node scripts/verify-plugin-drift.ts --print-baseline` prints a skeleton to fill in.
- `verify:upstream-links` reads the sibling `../obsidian-lib` checkout's `git` tree, never the network,
  so `git fetch` that checkout first. `--lib-dir <dir>` or `OBSIDIAN_LIB_DIR`, which `.env` can hold, points it elsewhere, and it
  exits 1 when there is no checkout to read.

### Upstreams

`upstreams.json` pins everything the scaffolder mirrors. The `Sync Upstreams` workflow checks it daily and opens one PR per upstream that moved. To see what it would open:

```bash
npm run sync:upstreams -- --dry-run                     # every entry; set GITHUB_TOKEN to avoid the anonymous rate limit
npm run sync:upstreams -- --dry-run --only=obsidian     # one entry
```

Without `--dry-run` it pushes `upstream/<name>` branches and opens PRs through `gh`. It refuses to run over a dirty working tree, because the update commit takes every file in it.

### Look at one combination

Every script above sweeps the space, which is what makes none of them the tool for the question asked
while actually changing a template: *what does this one combination emit?*

```bash
npm run render:case -- preset=all-in-one bundler=webpack --show=scripts/dev.ts,scripts/build.ts
```

Bare `question=answer` arguments override individual answers; everything else takes its default. Both
halves are checked against the answer space, so a misspelt question is an error rather than a silent
default. Without `--show` it lists every path the case emitted, and `--out=<dir>` keeps the rendered
project instead of discarding it.

It distinguishes a file that was never emitted from one emitted empty. That is not a nicety: an
unresolved partial writes the file **empty** rather than failing, and an empty `.ts` compiles.

### Documentation site

The user documentation is an `Astro` + `Starlight` site in `docs/`, served as the [documentation site](https://mnaoumov.dev/create-obsidian-plugin/). The README stays short and links there, so a new option, prompt or generated file is documented in `docs/src/content/docs/guides/`.

```bash
npm run docs:dev      # serve it locally while editing
npm run docs:build    # build it into docs/dist and check every link
```

Every example that passes flags through `npm create` writes the separator quoted, as `"--"`, and links to the [PowerShell separator page](https://mnaoumov.dev/create-obsidian-plugin/guides/powershell-separator/): `PowerShell` swallows a bare `--`. The `Build GitHub Pages` workflow deploys the site on every published release, or when dispatched by hand.

## Pull Requests

- Base your PR on the `main` branch.
- Ensure all checks pass (`lint`, `format:check`, `test`).
- Use [Conventional Commits](https://www.conventionalcommits.org/) for your commit messages.

