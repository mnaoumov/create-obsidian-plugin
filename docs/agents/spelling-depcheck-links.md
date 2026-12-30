# The emitted `cspell.json`, `.depcheckrc.json` and `linkinator.config.json`

## The emitted `cspell.json` knows every word the scaffold writes

`gate()` and the emitted `version` both run `spellcheck` first, so one unknown word in a template leaves
a fresh project red on its own release preflight. The gate tier's `spellcheck` step runs it. The words
are one static list, `TEMPLATE_WORDS` in `src/cspell-words.ts`, like the framework names already in it, not a per-answer one: a word no file
of this project uses costs nothing, and a missing one fails the project. `GitHub` advisory ids
(`GHSA-xxxx-xxxx-xxxx`) are skipped by `ignoreRegExpList` rather than listed, because their fragments are
random and change with every advisory `pinned-versions.json` cites. The identity words, the author's
`GitHub` name, the words of the author's name, of the plugin's name and id and of the funding handle, and `mnaoumov` (the
`@mnaoumov` package scope), come from `getIdentityWords` in the same file. `getCspellWords` joins the two lists and writes each word once,
case-insensitively. The class names join an id's one-letter parts into a run of capitals (`a-b-c-d-tool` gives
`ABCDToolSettingTab`), which `cspell` checks as one word, so each such run is listed too. A plugin's name and id are often coined, and every tier's fixture is `My Tool`, so only the coined-name
spellcheck in `src/templates.test.ts` sees one; it also reads the dotfiles, as the hook does. The words of the description are
not listed: it is the user's prose, where an unknown word may be a typo. The author name's words are there
because `LICENSE` and the README's `## License` line carry it, and a surname no dictionary knows (`Naumov`) failed the
first commit's spellcheck; a word shorter than `cspell`'s default `minWordLength` of 4 is left out, since `cspell` never
checks one. `ignorePaths` names `coverage`, which
`test:coverage` writes after the gate's spellcheck, and `.create-obsidian-plugin.json`, which the pre-commit hook
hands `cspell` as a staged dotfile although `spellcheck` skips dotfiles. The gate tier re-runs `spellcheck` after
`test:coverage` and then takes a first commit through the hooks, which is what sees both. The list was measured by rendering
one case per answer value under each preset and running `cspell` over all of them, which takes a minute.
Do that again after adding prose to a template. A pin's reason in `src/versions.ts` is prose too, and each one
reaches only the projects that carry its package, so `src/templates.test.ts` writes a `pinned-versions.json`
carrying every pin, and a file naming every package `pnpm-workspace.yaml` overrides, and runs `cspell` over both with the emitted config.

## `.depcheckrc.json` is emitted, measured; `AGENTS.md` is not

Every real plugin carries both. They split because only one is derivable from the answers.

`.depcheckrc.json` lists the declared packages `depcheck` reports as unused although they are not — a
CLI run from a script, a loader or preset named as a string in a config, a compiler option. Each is
registered by `addDepcheckIgnore(name, reason)` **beside the `addPackage` that declares it**, so an
ignore exists exactly when its package does (`src/templates.test.ts` asserts that over every value of
every question under each preset), and the file writes one reason line per entry. Once the file exists,
a dependency sweep treats anything `depcheck` still reports as a failure, so an entry is added only for a
package that IS used where `depcheck` cannot see it — never to quiet a package nothing uses. The list was
measured, not copied: generate and install a case, run `npx depcheck` in it, and read what is left.
The same measurement decides what is declared at all: a package `depcheck` reports and nothing in the
project reaches is removed from that path, not ignored. So on the framework presets' `esbuild` build, where
the toolkits depend on and register their own copies, `esbuild` itself, `esbuild-sass-plugin`, `esbuild-svelte` and
`svelte-preprocess` are not declared. `svelte-preprocess` is also declared only on the bundlers whose
config imports it. `svelte-check` looks like the same case and is not: `typescript-dev-toolkit`'s `build:compile`
refuses to build a project with `.svelte` files unless package.json declares it, so it stays declared
everywhere and is ignored with that reason. `type-fest` and `@codemirror/language` are declared nowhere, because no
template imports either one.

`AGENTS.md` is not emitted. A scaffolded one could only restate the README about a codebase nobody has
written yet, and it is a maintained file from the moment it exists — a stub is confidently empty where
an absent file is honestly absent. `plugin-drift-baseline.json` records that under both framework presets.

## linkinator skips the plugin's own pages, and nothing else

`lint:md` runs `linkinator` over every Markdown file, and the README and demo vault link to
`https://github.com/<author>/obsidian-<id>` and its `/releases`. Those links 404 until the user creates and
pushes the repository and cuts a release, so without a skip a fresh project fails its own `lint:md`, `gate` and
`version` for a reason nothing local can fix. The `markdownlint` answer therefore emits `linkinator.config.json`
under every preset. Both presets' `lint:md` run `linkinator` from the project root with no `--config` or `--skip`,
and `linkinator` reads that file by default and merges it under its flags. Its second `skip` pattern is the plugin's page in the
Community directory, which the downloads badge links and which returns 404 until the plugin is listed. Both patterns
(`getOwnLinkPatterns`, `src/templates.ts`) are anchored, so the `BRAT` install link that carries the repo URL in
its query is still checked. The author's profile link stays checked too, because it exists for a real author
and is what catches a mistyped `GitHub` name. No tier runs `lint:md` as a step: it needs the network, and the fixture author
`testuser` has no `GitHub` profile. The gate tier's `commit` step reaches it anyway, through the pre-commit hook's
`lint:md:fix`, so that step first adds the author's profile to the generated `linkinator.config.json`'s `skip`
(`skipAuthorProfileLink`), a harness opt-out like `pnpm`'s `minimumReleaseAge`. The same step fails `committed-output`
when the commit took in `coverage/`, `dist/` or `node_modules/`.
