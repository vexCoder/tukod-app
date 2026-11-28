import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {FolderNotFoundError, Shell} from '../src/index';

const shell = new Shell();
let dir: string;

/** A command that runs this script with node, the same on every system. */
const node = (script: string) => `node -e "${script}"`;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tukod-shell-'));
});

afterEach(() => {
  rmSync(dir, {recursive: true, force: true});
});

describe('run', () => {
  it('gives the exit code and what it printed, errors too', async () => {
    expect(
      await shell.run(node("console.log('out'); console.error('err')"), {
        cwd: dir,
      }),
    ).toEqual({
      exitCode: 0,
      output: expect.stringMatching(/out[\s\S]*err/),
      timedOut: false,
    });
  });

  it('gives a failing exit code', async () => {
    const result = await shell.run(node('process.exit(3)'), {cwd: dir});

    expect(result).toEqual({exitCode: 3, output: '', timedOut: false});
  });

  it('runs in the folder it is given', async () => {
    writeFileSync(join(dir, 'here.txt'), 'found');

    const result = await shell.run(
      node("console.log(require('fs').readFileSync('here.txt','utf8'))"),
      {cwd: dir},
    );

    expect(result.output.trim()).toBe('found');
  });

  it('stops a command that runs too long', async () => {
    const started = Date.now();

    const result = await shell.run(node('setTimeout(() => {}, 20000)'), {
      cwd: dir,
      timeoutMs: 500,
    });

    expect(result).toMatchObject({exitCode: null, timedOut: true});
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('keeps only the end of a long output', async () => {
    const result = await shell.run(
      node("process.stdout.write('a'.repeat(5000) + 'END')"),
      {cwd: dir, maxOutput: 100},
    );

    expect(result.output).toHaveLength(100);
    expect(result.output.endsWith('END')).toBe(true);
  });

  it('refuses a folder that does not exist, or a file, saying which', async () => {
    const missing = join(dir, 'missing');
    writeFileSync(join(dir, 'file.txt'), 'x');

    await expect(shell.run(node('1'), {cwd: missing})).rejects.toStrictEqual(
      new FolderNotFoundError(missing),
    );
    await expect(
      shell.run(node('1'), {cwd: join(dir, 'file.txt')}),
    ).rejects.toThrowError(
      `There is no folder ${join(dir, 'file.txt')} to run the command in.`,
    );
  });
});
