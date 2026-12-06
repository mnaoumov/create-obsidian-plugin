import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
  dirname,
  join
} from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

/** The prefix of the one stdout line a shard writes its result on. Everything else it prints goes to stderr. */
export const SHARD_RESULT_MARKER = '__SHARD_RESULT__ ';

interface JitiPackageJson {
  readonly bin: Readonly<Record<string, string>>;
}

/**
 * Runs one shard of a verification script in a child process and resolves with the result it reported.
 *
 * The child is `node` running `jiti`'s CLI file, not the `jiti` command. On Windows that command is a `.cmd`
 * shim, which only a shell can start, and a shell would make every argument a string to quote by hand.
 * The shard's stderr is inherited, so its progress shows as it runs.
 *
 * @param scriptPath - The script to run, relative to the working folder.
 * @param scriptArguments - The arguments that select the shard and its options.
 * @param index - The shard's index, for the error when it reports nothing.
 * @returns The JSON value the shard wrote after {@link SHARD_RESULT_MARKER}.
 */
export function spawnVerificationShard<T>(scriptPath: string, scriptArguments: readonly string[], index: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [getJitiCliPath(), scriptPath, ...scriptArguments], {
      stdio: ['ignore', 'pipe', 'inherit']
    });

    let stdout = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf-8');
    });

    child.on('error', reject);
    child.on('close', (code) => {
      const line = stdout.split('\n').find((candidate) => candidate.startsWith(SHARD_RESULT_MARKER));
      if (!line) {
        reject(new Error(`Shard ${String(index)} exited with code ${String(code)} without reporting a result.`));
        return;
      }
      resolve(JSON.parse(line.slice(SHARD_RESULT_MARKER.length)) as T);
    });
  });
}

function getJitiCliPath(): string {
  const packageJsonPath = fileURLToPath(import.meta.resolve('jiti/package.json'));
  const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf-8')) as JitiPackageJson;
  const cliPath = packageJson.bin['jiti'];
  if (cliPath === undefined) {
    throw new Error(`${packageJsonPath} declares no jiti bin.`);
  }
  return join(dirname(packageJsonPath), cliPath);
}
