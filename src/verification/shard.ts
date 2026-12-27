import { spawn } from 'node:child_process';
import process from 'node:process';

/**
 * The prefix of the one stdout line a shard writes its result on. Everything else it prints goes to stderr.
 */
export const SHARD_RESULT_MARKER = '__SHARD_RESULT__ ';

/**
 * Runs one shard of a verification script in a child process and resolves with the result it reported.
 *
 * The child is `node` itself, which strips the script's types, so no shell or `.cmd` shim is involved.
 * The shard's stderr is inherited, so its progress shows as it runs.
 *
 * @param scriptPath - The script to run, relative to the working folder.
 * @param scriptArguments - The arguments that select the shard and its options.
 * @param index - The shard's index, for the error when it reports nothing.
 * @returns The JSON value the shard wrote after {@link SHARD_RESULT_MARKER}.
 */
export function spawnVerificationShard<T>(scriptPath: string, scriptArguments: readonly string[], index: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath, ...scriptArguments], {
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
