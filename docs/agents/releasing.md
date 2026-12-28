# Releasing, and the checks a publish runs

## Releasing is by hand, and the release commit carries the CHANGELOG entry

This repo has no `version` script, so a release is these steps, in order:

1. `npm version <x.y.z> --no-git-tag-version`.
2. Add the `## <x.y.z> (<YYYY-MM-DD>)` entry at the top of `CHANGELOG.md`, newest first, with the release's features and fixes and the compare link. Never skip this: a release whose notes exist only on its `GitHub` release page is drift.
3. Commit both as `chore: release <x.y.z>` and create the annotated tag `<x.y.z>`.
4. Write the body of that `CHANGELOG.md` entry, everything under its `## <x.y.z>` heading, to a file. Push the default branch and the tag, then run `gh release create <x.y.z> --title <x.y.z> --notes-file <that file> --verify-tag`. The release body is the changelog entry. Never use `--generate-notes`: it writes only a compare link, which is not release notes. The release triggers `publish-npm.yml` and the Pages deploy of the docs site.

The README's `## Changelog` section and the docs site link `CHANGELOG.md`; neither keeps a copy of it.

## A packed-tarball smoke is the release blocker, and it re-runs every pin's check

Every tier in [verification.md](verification.md) runs the generator from source and none of them is in the repo's own `npm test`, so the
repo was green while a fresh `--yes` scaffold failed `npm install` on ERESOLVE. A pin's `check` existed
for exactly that case, and nothing ever ran it: `pinned-versions.json` was written for a person's
dependency sweep. `npm run verify:tarball` (`scripts/verify-tarball.ts`, also `prepublishOnly`) packs the
repo, installs the tarball, runs `dist/main.js --yes --pluginId=smoke-test`, then in the output runs
`npm install`, every pin check (`findStalePins`), `npm run build` and the project's own `npm run gate`.
The gate tier carries the same pin re-check as its `pins` step, under `npm` only.

Its first run found two more defects that every tier had passed. The gate tier ran `format` before
`format:check`, which hid an empty `customEsbuildPlugins` list that `dprint` rejects, and a `--yes` project is
never formatted. So that pre-format now runs only for `prettier` and `biome`, the two that cannot match the
templates' style. And no tier runs `lint:md`, which let the funding `<a>` reach the README with no
`MD033` disable around it.

## A link into obsidian-lib's source is checked against its git tree, before every publish

The stylesheet templates cite `obsidian-lib` source files for the user to read. The retired `obsidian-dev-utils`, which they cited
before `obsidian-lib` replaced it, renamed every file to kebab-case in `77c2bac1`, and `src/CssClass.ts` stayed in the templates as a 404 emitted into every generated
plugin for seven months, with every tier green. `npm run verify:upstream-links` (`src/verification/upstream-links.ts`) finds
every literal `blob` / `raw` / `tree` link into that repository in this repo's tracked files, test files excepted,
and resolves each against `git ls-tree` of the link's ref in a checkout: `origin/<ref>` first, then `<ref>`.

It reads a checkout, not the network and not the published package. The package ships `dist/` and no `src/`, so it
cannot answer. The checkout is the sibling `../obsidian-lib` by default, `--lib-dir` or
`OBSIDIAN_LIB_DIR` otherwise. It is only as fresh as its last fetch, so a dead-link report on a stale checkout
says to fetch first. A missing checkout fails rather than skips, and so does a scan that finds no link at all.
`prepublishOnly` runs it before `verify:tarball`. `publish-npm.yml` runs `npm run prepublishOnly` itself in its
read-only `build` job, because the `npm pack` there and the tarball publish in its `publish` job run no such script,
and it checks the library out into `.upstream/obsidian-lib` for it, outside the tarball's `files`.

Links to other sites are not checked by any tier. Probing them needs the network, which is why `lint:md` is left to
the generated project.
