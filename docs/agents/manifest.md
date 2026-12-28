# The generated manifest and the Community directory's rules

## The three manifest answers are checked against the Community directory, at the prompt

`src/directory/directory-constraints.ts` holds what the directory's automated review enforces on `id`, `name` and
`description`. It is reached from two places and needs no third: the prompts pass each validator to clack,
and `cli-arguments.ts`'s `FREE_TEXT_VALIDATORS` is the same table, so a flag, an answers file, `render:case` and
`gate:case` are all held to it.

**Checking here is the only place the cost is zero.** The directory re-reads `manifest.json` at
default-branch HEAD, so a one-word correction found afterwards costs a version bump and a fresh release —
and an `id` costs more than that, because it can never be changed once the plugin is published.

**The constraint set is stated twice on purpose.** `@mnaoumov/obsidian-dev-toolkit` carries the same rules as four
`ESLint` checks over a repo's `manifest.json`, which is what catches an already-generated project. Sharing
one copy would mean a runtime dependency on an obsidian ecosystem package, which "No obsidian ecosystem dependencies in the generator" in `AGENTS.md`
forbids, so the two are kept in step by hand. Change one and change the other.

**Two checks the obvious reading of the rules gets wrong**, both measured across the live listings:
a description may say `plugin` and may not refer to *itself* (`Enhances Note composer core plugin.` is
published and passed the review), and a description has no character allowlist — backticks, em dashes,
parentheses, colons and slashes are all live and unflagged, so only emoji are rejected. A third has the
opposite provenance: `Obsidian` is banned from a description by the review and by no Obsidian document.

**The generator's own answers have to pass too, and did not.** The default id was `my-awesome-plugin` and
the verification fixture `my-plugin`, both of which the directory rejects for ending with `plugin`; their
names carried `Plugin` for the same reason. So the `--yes` path shipped an unlistable plugin and every
verified case generated one. `src/directory/directory-constraints.test.ts` asserts both sets pass, which is what
stops either drifting back.

**Uniqueness is the one constraint the prompt cannot check, so it is checked once the answers are in.**
The directory also requires the `id` to be absent from `community-plugins.json`, a fact about the world
that a synchronous clack `validate` cannot fetch. `src/directory/directory-registry.ts` fetches the list, and
`ensurePluginIdIsUnlisted` (`src/main.ts`) checks it between the answers and the answers export, so an
exported script carries the corrected id. A failed fetch is a warning naming what went unchecked, never a
refusal, for the reason `resolveVersions()` falls back to `latest`. A collision under `--yes` is a usage
error naming `--pluginId`; interactively it asks for the id alone again, and also offers to keep it,
for the author of that listed plugin. An update checks only an id the run CHANGED, because a listed
plugin's own saved id matches itself.

## `minAppVersion` is fetched, not hardcoded — from the same place the release flow reads it

The manifest's `minAppVersion` comes from `desktop-releases.json` in `obsidianmd/obsidian-releases`, which
is exactly what `@mnaoumov/obsidian-dev-toolkit/version` reads when it stamps the field on a release. Same
source at both ends means the scaffold and the project's first `npm run release` never disagree about where
the number comes from. `versions.json` ships the matching `"0.0.0": "<minAppVersion>"` entry rather than
`{}` — it maps each released version to the app version it needs, so an empty one is not a smaller version
of that, it is a different (wrong) claim.

Like the dependency versions, it is resolved in `main.ts` and handed to `copyTemplates`, which stays
synchronous. An offline generation falls back to `1.13.0`, the lowest version the scaffolded code runs on:
the `standalone` settings tab is built from `getSettingDefinitions()` alone, which that release introduced,
so a lower claim installs a plugin whose settings tab renders empty. Raise the fallback when a template
starts calling a newer API; never let it sit below what the templates call.
