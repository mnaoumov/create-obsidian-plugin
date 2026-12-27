import type { ConfirmOptions } from '@clack/prompts';

import {
  cancel,
  confirm,
  intro,
  log,
  note,
  outro,
  select,
  spinner,
  text
} from '@clack/prompts';
import { spawn } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  readFileSync,
  writeFileSync
} from 'node:fs';
import {
  join,
  resolve as resolvePath
} from 'node:path';
import { compare } from 'semver';

import type {
  Answers,
  GeneratorConfig,
  PackageJson
} from './answers/answers.ts';
import type { CliArguments } from './answers/cli-arguments.ts';
import type { Overlay } from './overlay.ts';
import type { UpstreamSnapshot } from './upstream-snapshot.ts';
import type { VersionNote } from './versions.ts';

import {
  formatAnswersJson,
  formatCreateCommand,
  formatCreateScript,
  getScriptExtension,
  getShellForPlatform
} from './answers/answers-export.ts';
import {
  CONFIG_FILE_NAME,
  Mode
} from './answers/answers.ts';
import {
  getHelpText,
  parseCliArguments
} from './answers/cli-arguments.ts';
import { findUnlistableManifestAnswers } from './directory/directory-constraints.ts';
import {
  fetchCommunityPluginIds,
  makeUnlistedPluginIdValidator,
  validatePluginIdIsUnlisted
} from './directory/directory-registry.ts';
import { needsInitialFormat } from './features/formatter/index.ts';
import { INITIAL_COMMIT_MESSAGE } from './features/git-hooks.ts';
import {
  getInstallCommand,
  getRunCommand
} from './features/package-manager/index.ts';
import { isOfficialSamplePreset } from './features/preset/official-sample.ts';
import {
  copyOfficialSample,
  getUpstreamsPath,
  loadOfficialSampleSnapshot,
  OFFICIAL_SAMPLE_PINNED_ANSWERS,
  OFFICIAL_SAMPLE_UPSTREAM_NAME
} from './official-sample.ts';
import {
  loadOverlay,
  toRecordedOverlayPath
} from './overlay.ts';
import { createProjectFormatter } from './project-formatter.ts';
import { assertNotCancelled } from './prompts/clack-utils.ts';
import {
  getDefaultAnswers,
  makePluginName,
  promptAnswers
} from './prompts/prompts.ts';
import {
  buildTemplate,
  copyTemplates,
  getScriptDirectory,
  loadConfig,
  recordHashesOnDisk
} from './templates.ts';
import {
  fetchUpstreamSnapshot,
  readUpstream
} from './upstream-snapshot.ts';
import {
  fetchLatestObsidianVersion,
  fetchLatestVersion,
  logVersionNote,
  resolveVersions
} from './versions.ts';

interface ExecError extends Error {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The command wrapper attaches captured stderr to the thrown error.
  stderr: string;
}

interface ExecResult {
  readonly stderr: string;
  readonly stdout: string;
}

interface ResolvedExternalVersions {
  readonly minAppVersion: string;
  readonly resolvedVersions: ReadonlyMap<string, string>;
}

interface SavedConfig {
  readonly answers?: Answers;
}

/**
 * Where this process's own arguments start: `node` and the script path come first.
 */
const ARGV_OFFSET = 2;

const ESCAPE = '\u{1B}';

const JSON_INDENT_SPACES = 2;

/**
 * How much of a commit SHA a message names: git's own short form.
 */
const SHORT_SHA_LENGTH = 7;

/**
 * Owner-writable, everyone-executable: a script the user must `chmod` before running is a poor hand-off.
 */
const SCRIPT_MODE = 0o755;

/**
 * The answers with what the preset pins applied, refusing the two flags only one kind of preset reads.
 *
 * `--latest` picks which upstream tree the official sample copies, so on a template preset it would be dropped.
 * `--customTemplate` layers over the built-in templates, and the official sample renders none.
 */
function applyPresetFlags(answers: Answers, cliArguments: CliArguments, hasOverlay: boolean): Answers {
  if (!isOfficialSamplePreset(answers.preset)) {
    if (cliArguments.latest) {
      exitWithUsageError(`--latest picks which upstream tree preset=official-sample copies, and the preset is ${answers.preset}.
Drop --latest, or pass --preset=official-sample.`);
    }
    return answers;
  }

  if (hasOverlay) {
    exitWithUsageError(`--customTemplate layers over the built-in templates, and preset=official-sample renders none: it copies obsidianmd/obsidian-sample-plugin as it is.
Drop --customTemplate, or choose another preset.`);
  }

  return { ...answers, ...OFFICIAL_SAMPLE_PINNED_ANSWERS };
}

/**
 * Refuses to scaffold a plugin the Community directory would not list, naming the flag that fixes it.
 *
 * Only on the create path: `runUpdate` reads an existing project's saved answers, which may predate any
 * of this and are not ours to refuse. The same stderr-then-exit shape as a rejected flag, because that
 * is what this is -- a usage error found one step later than the parser can find it.
 */
function assertManifestAnswersAreListable(answers: Answers): Answers {
  const problems = findUnlistableManifestAnswers(answers);
  if (problems.length === 0) {
    return answers;
  }

  const lines = problems.map((problem) => `"${problem.value}" is not a valid ${problem.key}. ${problem.message}.\nPass --${problem.key}=<value> to set it yourself.`);
  exitWithUsageError(lines.join('\n\n'));
}

/**
 * The config to write beside the generated files: the file hashes, the answers and, when one was applied,
 * where the overlay lives -- which is what makes the next update apply it again.
 */
function buildSavedConfig(newConfig: GeneratorConfig, answers: Answers, overlay: null | Overlay, targetDirectory: string): GeneratorConfig {
  return overlay
    ? { ...newConfig, answers, customTemplate: toRecordedOverlayPath(overlay.directory, targetDirectory) }
    : { ...newConfig, answers };
}

async function checkForUpdates(currentVersion: string): Promise<void> {
  const latestVersion = await fetchLatestVersion('@mnaoumov/create-obsidian-plugin');
  if (latestVersion !== null && compare(currentVersion, latestVersion) < 0) {
    log.warn(`Your version is outdated. Latest: ${latestVersion}. Update with:\n  npm install -g @mnaoumov/create-obsidian-plugin`);
  }
}

async function detectMode(cliArguments: CliArguments): Promise<Mode> {
  if (cliArguments.mode) {
    return cliArguments.mode;
  }

  const configPath = join(process.cwd(), CONFIG_FILE_NAME);
  if (existsSync(configPath)) {
    // Refused rather than defaulted: updating is not safe to assume about a project the caller may have
    // Meant to leave alone, and creating would ignore the one thing detected here.
    if (cliArguments.useDefaults) {
      exitWithUsageError(`Existing project detected (${CONFIG_FILE_NAME}), and --yes cannot ask whether to update it.
Pass --mode=update to update it, or --mode=create to scaffold a new plugin beside it.`);
    }

    const shouldUpdate = await doesUserConfirm({
      message: 'Existing project detected. Would you like to update it?'
    });
    return shouldUpdate ? Mode.Update : Mode.Create;
  }
  return Mode.Create;
}

/**
 * Asks a yes or no question, and ends the run when the user cancels it.
 */
async function doesUserConfirm(options: ConfirmOptions): Promise<boolean> {
  const answer = await confirm(options);
  assertNotCancelled(answer);
  return answer;
}

/**
 * Checks the plugin id against `community-plugins.json`, the one directory constraint no synchronous prompt
 * validator can check, and returns the answers with the id the run should use.
 *
 * - The list could not be fetched: a warning naming what went unchecked, and the answers unchanged --
 *   generating offline must still work.
 * - The id is taken, under `--yes`: a usage error naming `--pluginId`, since there is nobody to ask.
 * - The id is taken, interactively: ask again for the id alone rather than abort, which would throw away
 *   every other answer. Keeping it is offered too, for the author of that listed plugin re-scaffolding it.
 */
async function ensurePluginIdIsUnlisted(answers: Answers, shouldUseDefaults: boolean): Promise<Answers> {
  const s = spinner();
  s.start('Checking the plugin id against the Community directory...');
  const listedIds = await fetchCommunityPluginIds();

  if (listedIds === null) {
    s.stop('Could not check the plugin id against the Community directory.');
    log.warn(`Could not fetch community-plugins.json, so "${answers.pluginId}" was not checked for a collision with a published plugin. The directory rejects a duplicate id, and an id can never be changed once published: check it by hand before submitting.`);
    return answers;
  }

  const collision = validatePluginIdIsUnlisted(answers.pluginId, listedIds);
  if (collision === undefined) {
    s.stop('The plugin id is free in the Community directory.');
    return answers;
  }

  s.stop('The plugin id is already taken in the Community directory.');

  if (shouldUseDefaults) {
    exitWithUsageError(`${collision}.
Pass --pluginId=<value> to choose another.`);
  }

  log.warn(collision);
  const choice = await select({
    initialValue: 'reenter',
    message: `What should happen to "${answers.pluginId}"?`,
    options: [
      { hint: 'Every other answer is kept', label: 'Choose a different id', value: 'reenter' },
      { hint: 'Only if that listed plugin is your own', label: 'Keep it anyway', value: 'keep' },
      { label: 'Cancel', value: 'cancel' }
    ]
  });
  assertNotCancelled(choice);

  if (choice === 'cancel') {
    cancel('Aborted.');
    process.exit(0);
  }

  if (choice === 'keep') {
    return answers;
  }

  const pluginId = await text({
    message: 'Plugin id (lowercase, hyphens allowed)',
    validate: makeUnlistedPluginIdValidator(listedIds)
  });
  assertNotCancelled(pluginId);

  // A name that is still the one derived from the old id was never a separate choice, so it follows the id.
  const pluginName = answers.pluginName === makePluginName(answers.pluginId) ? makePluginName(pluginId) : answers.pluginName;
  return { ...answers, pluginId, pluginName };
}

function execAsync(command: string, cwd: string): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [], {
      cwd,
      // eslint-disable-next-line typescript-dev-toolkit/no-child-process-shell -- The published CLI cannot use the shared `exec`: `typescript-dev-toolkit` is a dev dependency, and the generator's runtime takes no `@mnaoumov` package. This is its one spawn. It runs the package manager, which is a `.cmd` shim on Windows that only a shell can start, `git` and `gh`, each as one command line built in this file.
      shell: true,
      stdio: 'pipe'
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (data: Buffer) => {
      stdout += data.toString('utf-8');
    });

    child.stderr.on('data', (data: Buffer) => {
      stderr += data.toString('utf-8');
    });

    child.on('close', (exitCode) => {
      if (exitCode !== 0) {
        const error = new Error(`Command failed with exit code ${String(exitCode)}`);
        (error as ExecError).stderr = stderr;
        reject(error);
        return;
      }
      resolve({ stderr, stdout });
    });

    child.on('error', reject);
  });
}

/**
 * Stops with a usage error on stderr: a rejected answer, an overlay that does not load, or a question `--yes`
 * would otherwise have had to ask. Under `--yes` there may be nobody to ask, and a prompt with no TTY behind
 * it waits forever -- so the run names the flag that answers it and exits instead.
 */
function exitWithUsageError(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function hasPrepareScript(targetDirectory: string): boolean {
  const packageJson = JSON.parse(readFileSync(join(targetDirectory, 'package.json'), 'utf-8')) as PackageJson;
  return Object.hasOwn(packageJson.scripts ?? {}, 'prepare');
}

/**
 * Loads the overlay or stops with the reason, the same stderr-then-exit shape as a rejected flag: an
 * overlay that does not load is a usage error, and it is found before any question is asked.
 */
function loadOverlayOrExit(directory: string, hint = ''): Overlay {
  try {
    return loadOverlay(directory);
  } catch (error: unknown) {
    exitWithUsageError(`${error instanceof Error ? error.message : String(error)}${hint}`);
  }
}

async function main(): Promise<void> {
  const packageJsonPath = join(getScriptDirectory(), '..', 'package.json');
  const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf-8')) as PackageJson;
  const currentVersion = packageJson.version ?? '0.0.0';

  const m = `${ESCAPE}[38;5;135m`;
  const r = `${ESCAPE}[0m`;
  const banner = `
       ${m}◆${r}
      ${m}◆ ◆${r}
     ${m}◆ ◆ ◆${r}    ${m}create-obsidian-plugin${r}
      ${m}◆ ◆${r}     ${m}v${currentVersion}${r}
       ${m}◆${r}      ${m}@mnaoumov${r}

`;
  let cliArguments;
  try {
    cliArguments = parseCliArguments(process.argv.slice(ARGV_OFFSET));
  } catch (error: unknown) {
    // Straight to stderr, before the banner: a rejected flag is a usage error, and burying it under the
    // Intro would make it look like the run had started.
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }

  if (cliArguments.showHelp) {
    process.stdout.write(`${getHelpText()}\n`);
    return;
  }

  process.stdout.write(banner);
  intro('Let\'s build an Obsidian plugin!');

  await checkForUpdates(currentVersion);

  const mode = await detectMode(cliArguments);

  if (mode === Mode.Create) {
    await runCreate(currentVersion, cliArguments);
  } else {
    await runUpdate(currentVersion, cliArguments);
  }
}

/**
 * Offers to save the answers just given as a runnable script or as an answers file, before scaffolding.
 *
 * The menu loops rather than being a one-shot choice, so both forms can be captured in one session -- a
 * save is never at the expense of the generation the user came for.
 *
 * The executable-bit on the `sh` form matters: a script the user has to `chmod` before running is a
 * worse hand-off than the command they could already have copied off the screen.
 */
async function offerAnswersExport(answers: Answers, customTemplate: string | undefined): Promise<void> {
  const shell = getShellForPlatform(process.platform);
  const scriptName = `obsidian-${answers.pluginId}-create${getScriptExtension(shell)}`;
  const answersFileName = `obsidian-${answers.pluginId}-answers.json`;

  async function ask(): Promise<string> {
    const choice = await select({
      initialValue: 'generate',
      message: 'Your answers are collected.',
      options: [
        { hint: 'Scaffold the plugin now', label: 'Start generation', value: 'generate' },
        { hint: scriptName, label: 'Save a script for non-interactive generation', value: 'script' },
        { hint: answersFileName, label: 'Save an answers file for non-interactive generation', value: 'answers' }
      ]
    });
    assertNotCancelled(choice);
    return choice;
  }

  let choice = await ask();

  while (choice !== 'generate') {
    if (choice === 'script') {
      const scriptPath = join(process.cwd(), scriptName);
      writeFileSync(scriptPath, formatCreateScript(answers, shell, customTemplate));
      if (shell === 'sh') {
        chmodSync(scriptPath, SCRIPT_MODE);
      }
      log.success(`Wrote ${scriptName}`);
      note(formatCreateCommand(answers, shell, customTemplate), 'Non-interactive command');
    } else {
      writeFileSync(join(process.cwd(), answersFileName), formatAnswersJson(answers));
      log.success(`Wrote ${answersFileName}`);
      const overlayFlag = customTemplate ? ` --customTemplate=${customTemplate}` : '';
      // `"--"` is quoted so the command works pasted into PowerShell, which swallows a bare `--`, as well as cmd and sh.
      note(`npm create @mnaoumov/obsidian-plugin "--" --yes --mode=create --answersFile=${answersFileName}${overlayFlag}`, 'Non-interactive command');
    }

    choice = await ask();
  }
}

// The `minAppVersion` is looked up here, next to the dependency versions, for the same reason they are:
// `copyTemplates` is synchronous and must not touch the network, so everything fetched is resolved before
// It runs and handed in.
async function resolveExternalVersions(answers: Answers, overlay: null | Overlay): Promise<ResolvedExternalVersions> {
  const s = spinner();
  s.start('Resolving versions...');
  // A log line written over the running spinner leaves its frame on the line above, so the notes wait for `stop`.
  const versionNotes: VersionNote[] = [];
  const [resolvedVersions, minAppVersion] = await Promise.all([
    resolveVersions(buildTemplate(answers, overlay).dependencies, (versionNote) => {
      versionNotes.push(versionNote);
    }),
    fetchLatestObsidianVersion()
  ]);
  s.stop('Versions resolved.');
  for (const versionNote of versionNotes) {
    logVersionNote(versionNote);
  }
  return { minAppVersion, resolvedVersions };
}

/**
 * The upstream tree the official sample copies: the snapshot this release vendored, or under `--latest` upstream's
 * tree today. A failed fetch falls back to the snapshot with a warning, for the reason `resolveVersions()` falls back
 * to `latest`: generating offline must still work.
 */
async function resolveOfficialSampleSnapshot(isLatest: boolean): Promise<UpstreamSnapshot> {
  const vendored = loadOfficialSampleSnapshot();
  if (!isLatest) {
    return vendored;
  }

  const upstream = readUpstream(getUpstreamsPath(), OFFICIAL_SAMPLE_UPSTREAM_NAME);
  const s = spinner();
  s.start(`Fetching ${upstream.repo}@${upstream.ref}...`);
  try {
    const snapshot = await fetchUpstreamSnapshot(upstream.repo, upstream.ref);
    s.stop(`Fetched ${upstream.repo} at ${snapshot.commit.slice(0, SHORT_SHA_LENGTH)}.`);
    return snapshot;
  } catch (error: unknown) {
    s.stop(`Could not fetch ${upstream.repo}.`);
    log.warn(`${error instanceof Error ? error.message : String(error)}\nUsing the snapshot this release vendored, ${vendored.commit.slice(0, SHORT_SHA_LENGTH)}.`);
    return vendored;
  }
}

async function runCreate(currentVersion: string, cliArguments: CliArguments): Promise<void> {
  const { answers: suppliedAnswers, customTemplate, useDefaults } = cliArguments;
  const overlay = customTemplate ? loadOverlayOrExit(resolvePath(customTemplate)) : null;
  const answers = applyPresetFlags(
    await ensurePluginIdIsUnlisted(
      assertManifestAnswersAreListable(useDefaults ? getDefaultAnswers(suppliedAnswers) : await promptAnswers({ defaults: suppliedAnswers })),
      useDefaults
    ),
    cliArguments,
    overlay !== null
  );

  // Not under `--yes`: that path is what an exported script itself runs, so offering to export from
  // Inside it would be asking a question of a run that exists to ask none.
  if (!useDefaults) {
    await offerAnswersExport(answers, customTemplate);
  }

  const targetDirectory = join(process.cwd(), `obsidian-${answers.pluginId}`);

  if (existsSync(targetDirectory) && !cliArguments.force) {
    // The prompt's own default is no, but taking it silently would exit 0 having generated nothing.
    if (useDefaults) {
      exitWithUsageError(`Directory obsidian-${answers.pluginId} already exists, and --yes cannot ask whether to scaffold into it.
Pass --force to scaffold into it anyway.`);
    }

    const shouldContinue = await doesUserConfirm({
      initialValue: false,
      message: `Directory obsidian-${answers.pluginId} already exists. Continue anyway?`
    });
    if (!shouldContinue) {
      cancel('Aborted.');
      process.exit(0);
    }
  }

  let newConfig: GeneratorConfig;
  if (isOfficialSamplePreset(answers.preset)) {
    // Upstream's own versions and lockfile are the point, so nothing is resolved.
    const snapshot = await resolveOfficialSampleSnapshot(cliArguments.latest);
    const s = spinner();
    s.start('Copying the official sample plugin...');
    newConfig = copyOfficialSample(answers, targetDirectory, currentVersion, null, snapshot);
    s.stop(`Copied obsidianmd/obsidian-sample-plugin at ${snapshot.commit.slice(0, SHORT_SHA_LENGTH)}.`);
  } else {
    const { minAppVersion, resolvedVersions } = await resolveExternalVersions(answers, overlay);
    const s = spinner();
    s.start('Scaffolding plugin...');
    newConfig = copyTemplates(answers, targetDirectory, currentVersion, null, resolvedVersions, minAppVersion, overlay);
    s.stop('Plugin scaffolded.');
  }

  const configPath = join(targetDirectory, CONFIG_FILE_NAME);
  const configWithAnswers = buildSavedConfig(newConfig, answers, overlay, targetDirectory);
  writeFileSync(configPath, `${JSON.stringify(configWithAnswers, null, JSON_INDENT_SPACES)}\n`);

  // `--yes` installs nothing and so formats nothing, which leaves a prettier or biome project failing its own
  // `format:check` until `format` runs once. It stays out of the install on purpose -- a script may want to
  // Own that -- so the `format` it skipped is named in the steps instead.
  const isFormatted = useDefaults ? false : await runPostScaffold(targetDirectory, answers);

  const pm = answers.packageManager;
  const directoryName = `obsidian-${answers.pluginId}`;
  const needsInstall = !existsSync(join(targetDirectory, 'node_modules'));
  const needsFormat = needsInitialFormat(answers.formatter) && !isFormatted;
  const steps = [
    ...(needsInstall ? [getInstallCommand(pm)] : []),
    ...(needsFormat ? [getRunCommand(pm, 'format')] : []),
    getRunCommand(pm, 'dev')
  ];

  note(`cd ${directoryName} && ${steps.join(' && ')}`, 'Next steps');
  outro('Happy coding!');
}

// The templates are authored in one style, the one the compared plugins use. dprint is configured to
// Match it, but prettier and biome cannot be configured to reproduce it byte for byte -- biome
// Collapses an empty object to
// `{}` whatever the settings say -- so a project that picked either of those would be committed
// Already failing its own `format:check`. Formatting once here settles that, in the tool's own style,
// Before the initial commit is taken.
// eslint-disable-next-line unicorn/consistent-boolean-name -- The verb names the work. The result only says whether the project was formatted.
async function runInitialFormat(targetDirectory: string, answers: Answers, isInstalled: boolean): Promise<boolean> {
  if (!isInstalled || answers.formatter === 'none') {
    return false;
  }

  const s = spinner();
  s.start('Formatting...');
  try {
    await execAsync(getRunCommand(answers.packageManager, 'format'), targetDirectory);
    // Recorded before the initial commit, so the files the format just rewrote count as the generator's on
    // The next update instead of as hand edits.
    const configPath = join(targetDirectory, CONFIG_FILE_NAME);
    const config = JSON.parse(readFileSync(configPath, 'utf-8')) as GeneratorConfig;
    writeFileSync(configPath, `${JSON.stringify(recordHashesOnDisk(targetDirectory, config), null, JSON_INDENT_SPACES)}\n`);
    s.stop('Formatted.');
    return true;
  } catch {
    s.stop('Failed to format. Run `format` manually.');
    return false;
  }
}

// eslint-disable-next-line unicorn/consistent-boolean-name -- The verb names the work. The result only says whether the project was formatted.
async function runPostScaffold(targetDirectory: string, answers: Answers): Promise<boolean> {
  const pm = answers.packageManager;
  const installCommand = getInstallCommand(pm);

  const shouldInstall = await doesUserConfirm({
    initialValue: true,
    message: `Install dependencies with ${pm}?`
  });

  let isInstalled = false;

  if (shouldInstall) {
    const s = spinner();
    s.start('Installing dependencies...');
    try {
      await execAsync(installCommand, targetDirectory);
      isInstalled = true;
      s.stop('Dependencies installed.');
    } catch (error: unknown) {
      s.stop(`Failed to install dependencies. Run \`${installCommand}\` manually.`);
      if (error instanceof Error && 'stderr' in error) {
        log.error(String(error.stderr));
      }
    }
  }

  const isFormatted = await runInitialFormat(targetDirectory, answers, isInstalled);

  const shouldGitInit = await doesUserConfirm({
    initialValue: true,
    message: 'Initialize a git repository?'
  });

  if (shouldGitInit) {
    const s = spinner();
    s.start('Initializing git repository...');
    try {
      // `-b` rather than a bare `git init`: without it the branch is whatever the user's
      // `init.defaultBranch` says, which need not be the branch the generated CI workflow triggers on --
      // A mismatch produces a repo whose CI never fires. Both come from the same answer.
      await execAsync(`git init -b ${answers.defaultBranch}`, targetDirectory);
      // The install ran before there was a `.git`, so its `prepare` installed no hooks, and Yarn 2+ never runs a
      // Root `prepare` on install at all. Running it here is what makes the hooks live from the first commit on.
      if (isInstalled && hasPrepareScript(targetDirectory)) {
        await execAsync(getRunCommand(pm, 'prepare'), targetDirectory);
      }
      await execAsync('git add -A', targetDirectory);
      // A conventional header, because the commit goes through the project's own `commit-msg` hook.
      await execAsync(`git commit -m "${INITIAL_COMMIT_MESSAGE}"`, targetDirectory);
      s.stop('Git repository initialized with initial commit.');
    } catch (error: unknown) {
      s.stop('Failed to initialize git. Run `git init` manually.');
      if (error instanceof Error && 'stderr' in error) {
        log.error(String(error.stderr));
      }
    }
  }

  const shouldCreateGitHubRepo = await doesUserConfirm({
    initialValue: false,
    message: 'Create a GitHub repository?'
  });

  if (shouldCreateGitHubRepo) {
    const s = spinner();
    s.start('Creating GitHub repository...');
    try {
      await execAsync(`gh repo create obsidian-${answers.pluginId} --public --source=. --push`, targetDirectory);
      s.stop('GitHub repository created and pushed.');
    } catch {
      s.stop('Failed to create GitHub repo. Make sure `gh` CLI is installed and authenticated.');
    }
  }

  return isFormatted;
}

async function runUpdate(currentVersion: string, cliArguments: CliArguments): Promise<void> {
  const { answers: suppliedAnswers, customTemplate, useDefaults } = cliArguments;
  const targetDirectory = process.cwd();
  const existingConfig = loadConfig(targetDirectory);

  if (!existingConfig) {
    log.error('No config file found. Cannot update.');
    process.exit(1);
  }

  log.info(`Current project was generated with v${existingConfig.generatorVersion}`);

  // The recorded overlay is re-applied unless a flag names another one or, given empty, drops it. A recorded
  // One that is gone is refused rather than skipped: skipping would regenerate every file it overrode from
  // The built-ins, and each of those still matches its recorded hash, so all of them would be overwritten.
  let overlay: null | Overlay = null;
  if (customTemplate !== undefined) {
    overlay = customTemplate ? loadOverlayOrExit(resolvePath(customTemplate)) : null;
  } else if (existingConfig.customTemplate) {
    overlay = loadOverlayOrExit(
      resolvePath(targetDirectory, existingConfig.customTemplate),
      `
This project records it in ${CONFIG_FILE_NAME}. Pass --customTemplate=<dir> to point at where it is now, or --customTemplate= to stop using it.`
    );
    log.info(`Applying the custom template recorded for this project: ${existingConfig.customTemplate}`);
  }

  const configPath = join(targetDirectory, CONFIG_FILE_NAME);
  const savedConfig = JSON.parse(readFileSync(configPath, 'utf-8')) as SavedConfig;

  let answers: Answers;

  if (savedConfig.answers) {
    // A flag beats the saved answer, which is what makes `--<key>=<value>` a way to CHANGE one setting on
    // An existing project without walking the whole wizard again.
    const saved: Answers = { ...savedConfig.answers, ...suppliedAnswers };
    log.info('Using saved answers from previous generation.');
    // Under `--yes` the flags ARE the changes, so there is nothing left to ask.
    const shouldRePrompt = useDefaults
      ? false
      : await doesUserConfirm({
        initialValue: false,
        message: 'Would you like to change any settings?'
      });

    // The saved answers seed each prompt, and only this run's flags skip theirs.
    answers = shouldRePrompt ? await promptAnswers({ defaults: saved, supplied: suppliedAnswers }) : saved;
  } else {
    // Not the defaults: each of them, the plugin id first, would be a guess about a project that exists.
    if (useDefaults) {
      exitWithUsageError(`${CONFIG_FILE_NAME} records no answers, so --yes has none to reuse.
Run without --yes to answer them again.`);
    }
    log.warn('No saved answers found. Please provide the settings again.');
    answers = await promptAnswers({ defaults: suppliedAnswers });
  }

  // Only an id this run CHANGED is checked: a plugin already listed in the directory would otherwise match
  // Itself on every update. With no saved answers there is no id to compare against, and the likeliest
  // Answer is the project's own id, so that case is left unchecked too.
  const savedPluginId = savedConfig.answers?.pluginId;
  if (savedPluginId !== undefined && answers.pluginId !== savedPluginId) {
    answers = await ensurePluginIdIsUnlisted(answers, useDefaults);
  }

  answers = applyPresetFlags(answers, cliArguments, overlay !== null);

  if (isOfficialSamplePreset(answers.preset)) {
    const snapshot = await resolveOfficialSampleSnapshot(cliArguments.latest);
    const s = spinner();
    s.start('Updating project files...');
    const newConfig = copyOfficialSample(answers, targetDirectory, currentVersion, existingConfig, snapshot);
    writeFileSync(configPath, `${JSON.stringify({ ...newConfig, answers }, null, JSON_INDENT_SPACES)}\n`);
    s.stop(`Update complete: obsidianmd/obsidian-sample-plugin at ${snapshot.commit.slice(0, SHORT_SHA_LENGTH)}.`);
    outro('Project updated successfully!');
    return;
  }

  // A project that has already released carries a `manifest.json` its own `npm run release` rewrote, so its
  // Hash no longer matches the recorded one and the updater skips it -- the freshly looked-up
  // `minAppVersion` only ever reaches a manifest nobody has touched.
  const { minAppVersion, resolvedVersions } = await resolveExternalVersions(answers, overlay);

  const projectFormatter = createProjectFormatter(targetDirectory, answers.formatter);
  if (projectFormatter === null && needsInitialFormat(answers.formatter)) {
    log.warn(`${answers.formatter} is not installed, so the update cannot tell the files it formatted from hand edits and skips them. Install the dependencies and update again to have them updated.`);
  }

  const s = spinner();
  s.start('Updating project files...');
  copyTemplates(answers, targetDirectory, currentVersion, existingConfig, resolvedVersions, minAppVersion, overlay, projectFormatter);
  s.stop('Update complete.');

  const newConfig = loadConfig(targetDirectory);
  if (newConfig) {
    const configWithAnswers = buildSavedConfig(newConfig, answers, overlay, targetDirectory);
    writeFileSync(configPath, `${JSON.stringify(configWithAnswers, null, JSON_INDENT_SPACES)}\n`);
  }

  outro('Project updated successfully!');
}

await main();
