import {spawn} from 'node:child_process';
import {AgentLoginFailedError, type AgentCommand} from './types';

/**
 * Runs an agent's program for its login, as ACP's terminal logins are run:
 * a zero exit is logged in, anything else failed, with the end of what it
 * printed.
 */
export function runLogin(command: AgentCommand): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command.command, command.args ?? [], {
      cwd: command.cwd,
      env: command.env ?? process.env,
      // Its stdin stays open, as a terminal's would.
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let printed = '';
    const keep = (chunk: Buffer) => {
      printed = (printed + chunk.toString('utf8')).slice(-2000);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.once('error', error =>
      reject(new AgentLoginFailedError(error.message)),
    );
    child.once('exit', code => {
      if (code === 0) {
        resolve();
        return;
      }
      const said = printed.trim().split(/\r?\n/).slice(-3).join('\n');
      reject(
        new AgentLoginFailedError(
          said || `The login exited with code ${String(code)}.`,
        ),
      );
    });
  });
}
