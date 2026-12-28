# The `official-sample` preset

## `official-sample` copies upstream; it is not a template preset

`preset: official-sample` emits obsidianmd/obsidian-sample-plugin as it is, with only the identity fields filled in
(`applyOfficialSampleIdentity`, `src/official-sample.ts`): the manifest's `id`, `name`, `description`, `author`,
`authorUrl` and `fundingUrl`, the package name in `package.json` and `package-lock.json`, the README title, and the
`LICENSE` copyright line, which becomes `Copyright (C) <current year> by <author>` (`getOfficialSampleCopyrightLine`) because
the plugin is the user's; upstream's 0BSD text under it is kept. Everything else is upstream's committed bytes.

**It never reaches `buildTemplate`.** `PRESET_OPTIONS` stays the three template presets, which is what
`FEATURE_REGISTRIES` and `ANSWER_SPACE` read, so none of the tiers sweeps it: there is nothing of ours to compose. The
prompt offers `PRESET_PROMPT_OPTIONS`, and the CLI accepts the value through `VALUES_OUTSIDE_ANSWER_SPACE`
(`src/answers/cli-arguments.ts`). Every tooling question is skipped, a tooling flag beside it is refused (the same reasoning as
demo's pinned keys), the exporter writes only `OFFICIAL_SAMPLE_ANSWER_KEYS`, and `--customTemplate` is refused because
there are no templates to overlay. `formatter` and `packageManager` are pinned to `none` and `npm`, the two tooling
answers `main.ts` reads after scaffolding.

**The snapshot is vendored and pinned, `--latest` is opt-in.** `templates/official-sample/files/` holds upstream's
blobs under a `.vendored` suffix (why the suffix: see that folder's README), marked `-text` in `.gitattributes`
because upstream's own `.gitignore` is CRLF. The pin is the `obsidian-sample-plugin` entry in `upstreams.json`, which
the package ships. `npm run sync:official-sample` refreshes both and is that entry's `handler`; `--check` exits 1 when
upstream moved. Fetching at generate time by default was refused: it needs the network and can change under a user
without warning.

**It writes through `writeGeneratedFiles`**, the same hash-recording writer as the templates, so an update skips a
hand-edited file the same way, and `.create-obsidian-plugin.json` records the `upstreamCommit` it came from.

**Upstream's own `npm run lint` is red, on purpose.** `eslint-plugin-obsidianmd`'s `sample-names` and
`no-sample-code` fail until the sample is renamed and replaced. So `npm run verify:official-sample` (in
`prepublishOnly`) builds a generated project and a pristine copy of the same tree and requires the generated one to
lint EXACTLY as upstream does: the identity edits may add no finding and remove none. Renaming the sample classes was
considered and refused, because "as is" is the ask.
