import { exec } from '@mnaoumov/typescript-dev-toolkit/exec';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import {
  dirname,
  join,
  relative
} from 'node:path';
import process from 'node:process';

import type { UpstreamSnapshot } from '../src/upstream-snapshot.ts';

import { OFFICIAL_SAMPLE_PRESET } from '../src/features/preset/official-sample.ts';
import {
  copyOfficialSample,
  getUpstreamsPath,
  loadOfficialSampleSnapshot,
  OFFICIAL_SAMPLE_UPSTREAM_NAME
} from '../src/official-sample.ts';
import { getDefaultAnswers } from '../src/prompts/prompts.ts';
import {
  fetchUpstreamSnapshot,
  readUpstream
} from '../src/upstream-snapshot.ts';

interface EslintFileResult {
  readonly filePath: string;
  readonly messages: readonly EslintMessage[];
}

interface EslintMessage {
  readonly column: number;
  readonly line: number;
  readonly message: string;
  readonly ruleId: null | string;
}

await main();

/**
 * Installs and builds the project, then returns its lint findings, each as one comparable line.
 */
async function buildAndLint(projectDirectory: string): Promise<string[]> {
  await run(['npm', 'ci', '--no-audit', '--no-fund'], projectDirectory);
  await run(['npm', 'run', 'build'], projectDirectory);

  const reportPath = join(projectDirectory, 'eslint-report.json');
  // The exit code is not the verdict here: upstream's own lint fails, and the findings are what is compared.
  process.stdout.write(`\n> npx eslint . --format json  (in ${projectDirectory})\n`);
  await exec(['npx', 'eslint', '.', '--format', 'json', '--output-file', reportPath], { cwd: projectDirectory, shouldIgnoreExitCode: true });
  const report = JSON.parse(readFileSync(reportPath, 'utf-8')) as EslintFileResult[];
  rmSync(reportPath);

  return report.flatMap((file) => file.messages.map((message) => `${relative(projectDirectory, file.filePath).replaceAll('\\', '/')}:${String(message.line)}:${String(message.column)} ${message.ruleId ?? '(no rule)'} ${message.message}`)).sort();
}

async function fetchLatest(): Promise<UpstreamSnapshot> {
  const upstream = readUpstream(getUpstreamsPath(), OFFICIAL_SAMPLE_UPSTREAM_NAME);
  return await fetchUpstreamSnapshot(upstream.repo, upstream.ref);
}

/**
 * Holds the official sample to upstream's own scripts: a generated project and a pristine copy of the same upstream
 * tree each run `npm ci`, `npm run build` and `npm run lint`.
 *
 * The build has to pass. The lint is compared rather than required to pass, because upstream's own lint is red on
 * purpose: eslint-plugin-obsidianmd's `sample-names` and `no-sample-code` fail until the sample classes are renamed
 * and the sample code is removed. What the identity edits must not do is add a single finding, so the generated
 * project has to report exactly what upstream reports.
 *
 * `--latest` checks upstream's tree today instead of the vendored snapshot. Needs the network, and takes a minute or
 * two. `prepublishOnly` runs it.
 */
async function main(): Promise<void> {
  const shouldKeep = process.argv.includes('--keep');
  const root = mkdtempSync(join(tmpdir(), 'cop-official-sample-'));
  let hasFailed = true;

  try {
    const snapshot = process.argv.includes('--latest') ? await fetchLatest() : loadOfficialSampleSnapshot();
    process.stdout.write(`Checking obsidianmd/obsidian-sample-plugin at ${snapshot.commit}\n`);

    const upstreamDirectory = join(root, 'upstream');
    for (const [path, content] of snapshot.files) {
      const fullPath = join(upstreamDirectory, path);
      mkdirSync(dirname(fullPath), { recursive: true });
      writeFileSync(fullPath, content);
    }

    const generatedDirectory = join(root, 'obsidian-my-tool');
    copyOfficialSample(
      getDefaultAnswers({ authorGitHubName: 'testuser', authorName: 'Test User', pluginDescription: 'A generated plugin.', pluginId: 'my-tool', pluginName: 'My Tool', preset: OFFICIAL_SAMPLE_PRESET }),
      generatedDirectory,
      '0.0.0',
      null,
      snapshot
    );

    const upstreamLint = await buildAndLint(upstreamDirectory);
    const generatedLint = await buildAndLint(generatedDirectory);

    const added = generatedLint.filter((finding) => !upstreamLint.includes(finding));
    const missing = upstreamLint.filter((finding) => !generatedLint.includes(finding));
    if (added.length > 0 || missing.length > 0) {
      throw new Error([
        'The generated project does not lint as upstream does.',
        ...added.map((finding) => `  only in the generated project: ${finding}`),
        ...missing.map((finding) => `  only upstream: ${finding}`)
      ].join('\n'));
    }

    hasFailed = false;
    process.stdout.write(`\nThe generated project installs and builds, and lints exactly as upstream does (${String(upstreamLint.length)} finding(s), the sample code upstream asks you to replace).\n`);
  } catch (error: unknown) {
    process.stderr.write(`\n${error instanceof Error ? error.message : String(error)}\n`);
  } finally {
    if (hasFailed || shouldKeep) {
      process.stdout.write(`\nKept at ${root}\n`);
    } else {
      rmSync(root, { force: true, recursive: true });
    }
  }

  process.exitCode = hasFailed ? 1 : 0;
}

async function run(command: readonly string[], cwd: string): Promise<void> {
  process.stdout.write(`\n> ${command.join(' ')}  (in ${cwd})\n`);
  await exec([...command], { cwd });
}
