import type { SpawnSyncReturns } from 'node:child_process';

import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import {
  dirname,
  join
} from 'node:path';
import process from 'node:process';
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it
} from 'vitest';

const SCRIPT_PATH = join(import.meta.dirname, 'verify-plugin-drift.ts');
const SUMMARY = 'Compared against 1 plugins under ';

const pluginsRoot = mkdtempSync(join(tmpdir(), 'cop-verify-plugin-drift-'));

beforeAll(() => {
  const plugin = join(pluginsRoot, 'sample');
  writePluginFile(plugin, 'manifest.json', '{}');
  writePluginFile(plugin, 'package.json', JSON.stringify({ devDependencies: { '@mnaoumov/obsidian-dev-toolkit': '^19.1.0' } }));
  writePluginFile(plugin, 'src/main.ts', '');
  // The script reads the tracked files only, so the fixture has to be a repository with an index.
  expect(spawnSync('git', ['init', '--quiet'], { cwd: plugin }).status).toBe(0);
  expect(spawnSync('git', ['add', '.'], { cwd: plugin }).status).toBe(0);
});

afterAll(() => {
  rmSync(pluginsRoot, { force: true, recursive: true });
});

describe('verify-plugin-drift', () => {
  it.each([
    ['--json', ['findings', 'violations']],
    ['--print-baseline', ['accepted']]
  ])('%s writes only JSON to stdout, and the summary line to stderr', (flag, keys) => {
    const { stderr, stdout } = runScript(flag);

    expect(Object.keys(JSON.parse(stdout) as object)).toEqual(keys);
    expect(stderr).toContain(SUMMARY);
  });

  it('writes the summary line to stdout in the plain report', () => {
    expect(runScript().stdout).toContain(SUMMARY);
  });
});

function runScript(...flags: string[]): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, [SCRIPT_PATH, '--plugins-dir', pluginsRoot, ...flags], { encoding: 'utf-8' });
}

function writePluginFile(plugin: string, path: string, content: string): void {
  const target = join(plugin, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}
