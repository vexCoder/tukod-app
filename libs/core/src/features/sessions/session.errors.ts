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

/** Only a project's chat can be deleted; a work item's sessions are its own. */
export class NotAChatError extends Error {
  override readonly name = 'NotAChatError';

  constructor(readonly sessionId: string) {
    super(
      `Session ${sessionId} is a work item's, not one of the project's chats.`,
    );
  }
}

/** The chat's conversation has started: its coding agent can't change now. */
export class ChatStartedError extends Error {
  override readonly name = 'ChatStartedError';

  constructor(readonly sessionId: string) {
    super(
      'This chat has started with its coding agent. Start a new chat for another one.',
    );
  }
}
