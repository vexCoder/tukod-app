// What goes wrong in sessions, one class per reason.

/** No session has that id. */
export class SessionNotFoundError extends Error {
  override readonly name = 'SessionNotFoundError';

  constructor(readonly id: string) {
    super(`There is no session "${id}".`);
  }
}

/** The session isn't waiting for an answer about that tool call. */
export class PermissionRequestNotFoundError extends Error {
  override readonly name = 'PermissionRequestNotFoundError';

  constructor(readonly toolCallId: string) {
    super(`The session isn't waiting for an answer about "${toolCallId}".`);
  }
}

/** The agent program stopped while a turn was running. */
export class AgentExitedError extends Error {
  override readonly name = 'AgentExitedError';

  constructor(readonly code: number | null) {
    super(
      code === null
        ? 'The agent program stopped.'
        : `The agent program stopped, with exit code ${code}.`,
    );
  }
}
