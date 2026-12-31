import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import {
  dirname,
  join,
  resolve
} from 'node:path';
import process from 'node:process';

import type {
  BaselineEntry,
  BaselineViolation,
  DriftFinding
} from '../src/verification/plugin-drift-checks.ts';

import {
  copyTemplates,
  getScriptDirectory
} from '../src/templates.ts';
import {
  buildConsensus,
  compareToPlugins,
  describeFinding,
  discoverPlugins,
  extractProfile,
  findingKey,
  listGeneratedFiles,
  listTrackedFiles,
  pluginShapedAnswers,
  reconcileBaseline
} from '../src/verification/plugin-drift-checks.ts';

const CLI_ARGUMENT_OFFSET = 2;
const JSON_INDENT_SPACES = 2;

/**
 * Where the accepted differences are recorded, relative to the repo root.
 */
const BASELINE_FILE_NAME = 'plugin-drift-baseline.json';

/**
 * The presets compared, and the scope each one's findings are filed under.
 *
 * Both, and not just the default: `isFrameworkPreset` covers `all-in-one` and `demo` alike, and `demo` forces a
 * second answer into several questions, so it emits files `all-in-one` never does. A tier that checked
 * only the default would call those files verified when nothing had looked at them.
 */
const PRESETS = ['all-in-one', 'demo'];

interface Baseline {
  readonly accepted: Record<string, BaselineEntry>;
  readonly comment?: string[];
}

interface Options {
  readonly json: boolean;
  readonly pluginsRoot: string;
  readonly printBaseline: boolean;
}

main();

/**
 * Generates one preset the way the compared plugins are shaped, and compares what comes out.
 */
function findingsFor(preset: string, consensus: ReturnType<typeof buildConsensus>): DriftFinding[] {
  const target = mkdtempSync(join(tmpdir(), `cop-plugin-drift-${preset}-`));
  try {
    // No resolved versions and no fetched `minAppVersion`: `copyTemplates` stays synchronous and offline,
    // And neither a dependency spec nor an app version is a trait this tier compares.
    copyTemplates(pluginShapedAnswers(preset), target, '0.0.0', null);
    return compareToPlugins(consensus, extractProfile(target, listGeneratedFiles(target)));
  } finally {
    rmSync(target, { force: true, recursive: true });
  }
}

function loadBaseline(repoRoot: string): Baseline {
  const path = join(repoRoot, BASELINE_FILE_NAME);
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf-8')) as Baseline) : { accepted: {} };
}

function main(): void {
  const repoRoot = join(getScriptDirectory(), '..');
  const options = parseOptions(process.argv.slice(CLI_ARGUMENT_OFFSET), repoRoot);

  const pluginDirectories = discoverPlugins(options.pluginsRoot);
  if (pluginDirectories.length === 0) {
    // Not a pass. An empty plugin set means the comparison never happened, and the whole design of this
    // Repo's verification is shaped around never letting "nothing ran" look like "nothing was wrong".
    process.stderr.write(`No plugins found under ${options.pluginsRoot}.\n`);
    process.stderr.write('A comparison plugin is a directory with a manifest.json, a src/main.ts and @mnaoumov/obsidian-dev-toolkit in its package.json.\n');
    process.stderr.write('Point --plugins-dir at the workspace that holds them.\n');
    process.exit(1);
  }

  const notRepositories: string[] = [];
  const profiles = pluginDirectories.map((directory) => {
    const files = listTrackedFiles(directory);
    if (files.length === 0) {
      notRepositories.push(directory);
    }
    return extractProfile(directory, files);
  });

  if (notRepositories.length > 0) {
    // Averaging a plugin that reported no files into the consensus would quietly lower every count,
    // Which is the one input every judgement in the baseline rests on.
    process.stderr.write('These plugin directories reported no tracked files, so the consensus would be wrong:\n');
    for (const directory of notRepositories) {
      process.stderr.write(`  ${directory}\n`);
    }
    process.exit(1);
  }

  const consensus = buildConsensus(profiles);
  // Under `--json` and `--print-baseline` stdout holds the JSON and nothing else, so it can be parsed or redirected to a file.
  const summaryStream = options.json || options.printBaseline ? process.stderr : process.stdout;
  summaryStream.write(`Compared against ${String(consensus.total)} plugins under ${options.pluginsRoot}\n`);

  const findingsByScope = new Map<string, readonly DriftFinding[]>();
  for (const preset of PRESETS) {
    findingsByScope.set(preset, findingsFor(preset, consensus));
  }

  const violations = reconcileBaseline(findingsByScope, loadBaseline(repoRoot).accepted);

  if (options.printBaseline) {
    printBaselineSkeleton(findingsByScope);
    return;
  }

  if (options.json) {
    process.stdout.write(`${JSON.stringify({ findings: Object.fromEntries(findingsByScope), violations }, null, JSON_INDENT_SPACES)}\n`);
  } else {
    report(findingsByScope, violations);
  }

  process.exit(violations.length === 0 ? 0 : 1);
}

function parseOptions(argv: readonly string[], repoRoot: string): Options {
  // The workspace that holds the plugins is this repo's own parent, because that is where they live --
  // Each plugin is a sibling checkout. `--plugins-dir` is for anyone whose layout differs.
  let pluginsRoot = resolve(dirname(repoRoot));
  let isJson = false;
  let shouldPrintBaseline = false;

  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    switch (argument) {
      case '--json': {
        isJson = true;

        break;
      }
      case '--plugins-dir': {
        index++;
        const value = argv[index];
        if (value === undefined) {
          throw new Error('--plugins-dir needs a directory.');
        }
        pluginsRoot = resolve(value);

        break;
      }
      case '--print-baseline': {
        shouldPrintBaseline = true;

        break;
      }
      default: {
        throw new Error(`Unknown argument ${String(argument)}. Accepts --plugins-dir <dir>, --json, --print-baseline.`);
      }
    }
  }

  return { json: isJson, pluginsRoot, printBaseline: shouldPrintBaseline };
}

/**
 * Prints a baseline skeleton covering every current finding, with each reason left to be written.
 *
 * A convenience for the transcription, deliberately not a way to accept drift: every `why` comes out as
 * a placeholder, so pasting this in unedited leaves the file visibly unfinished rather than quietly
 * blessing whatever the generator happens to emit today.
 */
function printBaselineSkeleton(findingsByScope: ReadonlyMap<string, readonly DriftFinding[]>): void {
  const accepted: Record<string, BaselineEntry> = {};
  for (const [scope, findings] of findingsByScope) {
    for (const finding of findings) {
      accepted[findingKey(finding, scope)] = { pluginCount: finding.pluginCount, why: `TODO -- ${describeFinding(finding)}` };
    }
  }

  process.stdout.write(`${JSON.stringify({ accepted }, null, JSON_INDENT_SPACES)}\n`);
}

function report(findingsByScope: ReadonlyMap<string, readonly DriftFinding[]>, violations: readonly BaselineViolation[]): void {
  for (const [scope, findings] of findingsByScope) {
    process.stdout.write(`\n${scope}: ${String(findings.length)} differences from the compared plugins\n`);
    for (const finding of findings) {
      process.stdout.write(`  ${findingKey(finding, scope)}\n      ${describeFinding(finding)}\n`);
    }
  }

  if (violations.length === 0) {
    process.stdout.write(`\nEvery difference is recorded in ${BASELINE_FILE_NAME}.\n`);
    return;
  }

  process.stdout.write(`\n${String(violations.length)} unreconciled:\n`);
  for (const violation of violations) {
    process.stdout.write(`  [${violation.kind}] ${violation.key}\n      ${violation.detail}\n`);
  }
  process.stdout.write(`\nEither fix the generator, or record the difference in ${BASELINE_FILE_NAME} with the reason it is deliberate.\n`);
  process.stdout.write('`node scripts/verify-plugin-drift.ts --print-baseline` prints a skeleton to fill in.\n');
}
