// What CodingAgentService refuses to do, one class per reason.

/** No coding agent tukod knows has this id. */
export class UnknownCodingAgentError extends Error {
  override readonly name = 'UnknownCodingAgentError';

  constructor(readonly agentId: string) {
    super(`tukod knows no coding agent "${agentId}".`);
  }
}
