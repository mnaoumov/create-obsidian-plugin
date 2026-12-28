# Answers, flags, `--yes` and updating a project

## An answer can arrive from four places, and the most specific wins

`src/answers/cli-arguments.ts` parses `--<answerKey>=<value>` and `--answersFile=<json>`; `src/answers/answers-export.ts` writes both forms back out. The order is built-in defaults, then the answers saved in an existing project, then the answers file, then individual flags.

Three things about it are load-bearing.

**The accepted values come from `ANSWER_SPACE`, not from a list in the CLI.** That is derived from the `*_OPTIONS` arrays, so an option added to a feature is settable the day it lands. The answerable KEYS are read off a real `Answers` object (`Object.keys(getDefaultAnswers())`) for the same reason — TypeScript forces that object to carry every key, so the derivation is total. `src/answers/cli-arguments.test.ts` asserts every key is either answerable or explicitly computed, which is the `platformSupport` defect class again: a question the user is asked whose answer is then discarded.

**Only the `skip` predicate needed composing.** `runPromptSteps` already writes `defaultValue(answers)` for a skipped step, and every step's `defaultValue` already reads the supplied answer before its own fallback — so a supplied answer lands by the path that was already there. This is why the 19 `skipUnlessCustomize` steps honour a flag even under `preset: demo`, where they are all skipped.

**`preset=demo` with `--bundler` or `--uiFramework` is refused, not pinned.** Those two are the only steps whose `defaultValue` discards the supplied answer (`answers.get('preset') === 'demo' ? '<literal>' : (supplied ?? '<literal>')`). Accepting the flag and dropping it would be bad; honouring it would be worse — "The demo preset forces a second answer" in [presets.md](presets.md) records that demo emits a project that cannot build when a second JSX runtime is forced in, closed on the grounds that the combination is unreachable from every CLI path. A flag reaching it would re-open that. For the same reason the exporter omits both keys under demo, so what it writes is always something the parser accepts.

The exported script is runnable rather than copyable text, which makes quoting per-shell: `sh` gets single quotes with `'\''` for an embedded one, `cmd` gets double quotes with `""` — **and a literal `%` doubled to `%%`, because a batch file expands `%…%` as a variable**. Funding and badge URLs are percent-encoded, so that is a real value, not a hypothetical. `cmd`'s `^` line continuation is silently broken by one trailing space, so the batch form stays on a single line and only the shell form wraps. The tests generate BOTH forms whatever the host runs and parse them back through the real parser; the quoting was additionally executed through actual `cmd.exe` and actual `sh`.

## `--yes` never asks: a question no flag answers stops the run

`--yes` is what an exported script runs, and a script has no TTY, so a `confirm()` reached under it waits
forever. Two prompts sit outside the answer space. Each has its own flag: `--mode=create|update` answers
"Existing project detected, update it?" and `--force` answers "Directory already exists, continue?".
Under `--yes`, reaching either without its flag is a usage error that names the flag (`exitWithUsageError`,
`src/main.ts`). It does not take the prompt's default. A silent "no" at the directory check exits 0
having generated nothing, and a silent guess at mode detection may update a project the caller meant to
leave alone. On update, `--yes` skips "change any settings?" and uses the saved answers with the flags over
them. Answering yes to it interactively re-asks every question, each seeded from its saved answer, and only
this run's flags skip theirs: `promptAnswers` takes the seeds and the supplied answers separately, because
passing the saved answers as both skipped every question. When the saved tooling differs from the
recommended set, `Tooling` offers three answers: "Keep current tooling" (the default, which names what it keeps),
"Customize", and "Use recommended defaults" (which names what it changes, and really applies the recommended
answers). It used to offer only the last, under that label, and keep the saved tooling. It refuses a config that records no answers, because using the defaults there would mean guessing
the plugin id of a project that already exists. The exporter writes `--yes --mode=create`, so a recipe
run inside an existing project still creates a new plugin.

A new `confirm()` on a path `--yes` can reach needs the same treatment: a flag, or a refusal.

## A hand-edited file is skipped on every update, not just the next one

`.create-obsidian-plugin.json` records, per file, the hash of what the generator WROTE. On an update a file
whose content matches neither that hash nor the new render is the user's, so it is skipped with a warning and
the generator's hash is carried forward unchanged. It must not record the user's hash instead: the next update
would then find the file matching its record, take it as untouched, and overwrite it under "Updated". That was
the code until `copyTemplates` was fixed, so the protection lasted exactly one update. A skipped file rejoins
updates when its content matches a render again, or when the user deletes it. `src/templates.test.ts` drives
three updates over one edit to pin this.

A file at a path with NO recorded hash is the user's too, unless it already matches the render. That is a path
the previous run never emitted: a template new in this generator version, or an answer that now registers it.
Comparing only against a recorded hash let the update overwrite it under "Updated". It is skipped with the same
warning and no hash is recorded for it, so it stays skipped on later updates by the same two exits.

**A file the project's formatter rewrote is the generator's, not the user's.** The hashes are recorded
before anything is installed, and `prettier` or `biome` then rewrites dozens of files: 44 under `prettier` and
17 under `biome` on a `--yes` scaffold, measured. Each of those matched neither hash, so every update skipped
all of them, even with no template change at all. Two things close it. `runInitialFormat` re-hashes the
recorded files from disk (`recordHashesOnDisk`) straight after its format and before the initial commit.
On update, `createProjectFormatter` (`src/project-formatter.ts`) runs the installed formatter's CLI. A file
equal to the new render as that formatter writes it (stdin mode, per file) is up to date. What the update
writes is formatted in place with explicit paths, which both formatters still filter through their ignore
settings, and it is recorded as formatted, so `format:check` stays green. One case stays skipped: a `--yes`
project formatted by hand whose template then changed. The formatted OLD render cannot be rebuilt from a
hash, so the user deletes the file to take the new version, as for any skip. With the formatter chosen but
not installed, the update warns that it cannot tell the formatter's work from hand edits.
