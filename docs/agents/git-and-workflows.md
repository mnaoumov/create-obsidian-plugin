# Git hooks, the default branch and the emitted workflows

## The pre-commit hook follows the staged-files commands, not the commit-linting answer

`.husky/pre-commit` plus `nano-staged` is about staged FILES, and `.husky/commit-msg` plus `commitlint` is about
commit MESSAGES. So `conventional-commits` owns only the second. `buildTemplate` adds the first
(`addStagedFilesHook`, `src/features/git-hooks.ts`) after every answer and demo override has configured, and
only when `lintStagedPatterns` is non-empty. That means the hook exists exactly when a tool registered a
command for it, and it can never run an empty `nano-staged-config.ts`. Both hooks share `addHusky` (`husky`,
`prepare`, `scripts/prepare.ts`). A project with no linter, formatter, markdown linter and no commit linting
gets no `husky` at all.

**A hook names its command directly, never through `npx`.** `husky` 9 puts `node_modules/.bin` first on the `PATH` of every
hook, so `commitlint --edit "$1"` and `nano-staged` run the installed copy under every package manager. On Windows `bun` writes
only `commitlint.exe` and `commitlint.bunx` there, and `npx --no -- commitlint` found neither, so no commit was possible.
`npx nano-staged` worked only because the package and its command share a name. The real plugins keep the `npx` form, which is
fine for them: they all install with `npm`.

**The scaffold runs `prepare` again after its `git init`** (`runPostScaffold`, `src/main.ts`). The install comes
first and finds no `.git`, so its `prepare` installs no hooks, and Yarn 2+ never runs a root `prepare` on install.
Moving `git init` ahead of the install was the other fix and was refused for that Yarn reason. The first commit
therefore goes through both hooks, so its message, `INITIAL_COMMIT_MESSAGE` (`src/features/git-hooks.ts`), is a
conventional header. The gate tier's `commit` step takes the same message. The real plugins beside this repo split the same way: all of them run `nano-staged`, and
only some also run `commitlint`.

On the framework presets both configs come from `typescript-dev-toolkit`, as in the real plugins.
`scripts/commitlint-config.ts` re-exports `commitlintConfig`, which resolves `@commitlint/config-conventional`
from the toolkit's own dependencies, so only `standalone` declares that package and `@commitlint/types`.
`scripts/nano-staged-config.ts` is `getNanoStagedConfig()` on every framework preset
(`usesToolkitNanoStagedConfig`, `src/features/git-hooks.ts`). Since `typescript-dev-toolkit` 3.2.0 that
config leaves out a task whose script the project lacks, and every framework format and lint script is a
toolkit runner that takes the staged paths, whichever tool it runs. `standalone` gets the inline config
built from `addLintStagedCommand`.

## The default branch is one answer, used twice

`git init -b <defaultBranch>` and the CI workflow's `branches:` trigger both read `answers.defaultBranch`.
They have to: the branch the repo is created on and the branch CI watches are the same thing, and when they
were independent (a bare `git init` taking `init.defaultBranch`, a workflow hardcoding `master`) the result
was a generated project whose CI never fired.

## On the framework presets every workflow calls obsidian-dev-toolkit's

`ci.yml`, `release.yml` and `attest-release-assets.yml` are each one job that `uses:` the toolkit's reusable `obsidian-plugin-ci.yml`, `obsidian-plugin-release.yml` or `obsidian-plugin-attest-release-assets.yml`, pinned to the toolkit version the emitted `package.json` asks for (`getToolkitWorkflowRef`, `src/templates.ts`). The toolkit's `check-plugin` fails a pin that is not the installed toolkit (`workflow-pin-version-mismatch`), and a fixed pin went stale: the scaffold sat on 3.0.0 while the release workflow changed under every later release. A generation with no resolved version (offline, or a rendering test) pins `FALLBACK_TOOLKIT_WORKFLOW_REF`, and the user moves it with `npx update-workflow-pins`, which the docs site's generated-project page names. CI runs the project's `gate`. The release workflow is dispatched only, with `bump` and `dry-run` inputs, and cuts the release on CI, gate first; it archives `demo-vault/` and attests what it publishes. It has no tag-push trigger, because on a push the `inputs` context is empty and the boolean `dry-run` gets `''`, which the shared config's `obsidian-dev-toolkit/no-dispatch-input-on-other-triggers` refuses. A local `npm run release` publishes by itself, so every framework project also carries `attest-release-assets.yml` for those releases. A gate case lints the workflows only when it answers `gitHubActions`, whose first value emits none; pass `gitHubActions=ci-and-release`, which is what a `--yes` scaffold gets. `ci-and-release` on a framework preset also emits `release:ci` (`scripts/release-ci.ts`, the toolkit's `runReleaseCiCli`), which starts that run, follows it and closes the issues the release carries. The emitted release script is named `release` and still runs `scripts/version.ts`, because `typescript-dev-toolkit`'s check refuses a leftover `version` script. `standalone` keeps its own step-by-step workflows, which depend on nothing.

**Every preset emits `.nvmrc`, holding this repo's own Node major, and every workflow reads it.** The toolkit's reusable workflows read `node-version-file: .nvmrc` by default and fall back to the latest LTS when the file is missing, which is what every scaffolded plugin's CI ran before the file was emitted. `standalone`'s workflows name the file in `setup-node` rather than a version. `src/templates.test.ts` requires the emitted file to equal this repo's `.nvmrc`, so raising one raises both.
