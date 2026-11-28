import {spawn, type ChildProcess} from 'node:child_process';
import {stat} from 'node:fs/promises';

export interface CommandResult {
  /** `null` when it was killed before it exited. */
  exitCode: number | null;
  /** What it printed, its errors too, in the order they came. Only the end is kept. */
  output: string;
  timedOut: boolean;
}

export interface RunOptions {
  cwd: string;
  /** How long it may run. Ten minutes unless given. */
  timeoutMs?: number;
  /** How much of the output to keep, from the end. 100,000 characters unless given. */
  maxOutput?: number;
}

/** The folder a command was to run in isn't there. */
export class FolderNotFoundError extends Error {
  override readonly name = 'FolderNotFoundError';

  constructor(readonly folder: string) {
    super(`There is no folder ${folder} to run the command in.`);
  }
}

const TEN_MINUTES = 10 * 60_000;
const MAX_OUTPUT = 100_000;

/**
 * Runs commands through the system's shell, like a person at a terminal. A
 * folder that isn't there is refused with FolderNotFoundError.
 */
export class Shell {
  async run(
    command: string,
    {cwd, timeoutMs = TEN_MINUTES, maxOutput = MAX_OUTPUT}: RunOptions,
  ): Promise<CommandResult> {
    const folder = await stat(cwd).catch(() => null);
    if (!folder?.isDirectory()) throw new FolderNotFoundError(cwd);
    return new Promise((resolve, reject) => {
      const child = spawn(command, {
        cwd,
        shell: true,
        windowsHide: true,
        // Its own process group, so a timeout can stop what it started too.
        detached: process.platform !== 'win32',
      });
      let output = '';
      const keep = (chunk: Buffer) => {
        output = (output + chunk.toString()).slice(-maxOutput);
      };
      child.stdout?.on('data', keep);
      child.stderr?.on('data', keep);

      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        stop(child);
      }, timeoutMs);
      child.on('error', error => {
        clearTimeout(timer);
        reject(error);
      });
      child.on('close', code => {
        clearTimeout(timer);
        resolve({exitCode: timedOut ? null : code, output, timedOut});
      });
    });
  }
}

/** Stops the command and everything it started. */
function stop(child: ChildProcess): void {
  if (child.pid === undefined) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
      windowsHide: true,
    });
  } else {
    process.kill(-child.pid, 'SIGKILL');
  }
}
