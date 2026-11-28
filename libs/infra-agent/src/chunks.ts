export type ChunkKind = 'message' | 'thought';

/** A whole message or thought, joined from its streamed chunks. */
export interface Chunk {
  kind: ChunkKind;
  text: string;
  messageId: string | null;
  /** When its first chunk arrived. */
  at: Date;
}

/**
 * Joins streamed chunks into whole messages and thoughts. A piece ends when
 * the kind changes, a different message id starts, or `flush()` is called.
 */
export class ChunkJoiner {
  private current: Chunk | null = null;

  /** Adds a chunk. Returns the piece it ended, if it started a new one. */
  add(
    kind: ChunkKind,
    chunk: {text: string; messageId: string | null},
    at: Date,
  ): Chunk | null {
    const {current} = this;
    const startsNew =
      current !== null &&
      (current.kind !== kind ||
        (chunk.messageId !== null &&
          current.messageId !== null &&
          chunk.messageId !== current.messageId));
    const ended = startsNew ? this.flush() : null;

    this.current ??= {kind, text: '', messageId: chunk.messageId, at};
    if (chunk.messageId !== null) this.current.messageId = chunk.messageId;
    this.current.text += chunk.text;
    return ended;
  }

  /** Ends the piece in progress and returns it. `null` if there is none, or it is empty. */
  flush(): Chunk | null {
    const done = this.current;
    this.current = null;
    return done?.text ? done : null;
  }
}
