import type {
  ToolCallContent,
  ToolCallLocation,
  ToolCallUpdate,
} from '@agentclientprotocol/sdk/unstable';
import type {FileChange, ToolCall, ToolKind, ToolStatus} from './types';

interface State {
  id: string;
  name: string | null;
  title: string;
  kind: ToolKind | null;
  status: ToolStatus | null;
  content: ToolCallContent[];
  /** Every file change seen, latest per path. Kept even when later content replaces the diff. */
  changes: FileChange[];
  locations: ToolCallLocation[];
  rawInput: unknown;
  rawOutput: unknown;
}

/** Reads the command line out of an `execute` call. Comes from the agent profile. */
export type ReadCommand = (call: {
  title: string;
  input: unknown;
}) => string | null;

/**
 * Keeps every tool call of a session. ACP sends a call in pieces: fields in an
 * update replace the earlier value, and fields left out keep it. File changes
 * are the exception: they add up, so a later update can't make a diff disappear.
 */
export class ToolCalls {
  private readonly calls = new Map<string, State>();

  constructor(private readonly readCommand: ReadCommand) {}

  apply(update: ToolCallUpdate): {call: ToolCall; changed: boolean} {
    const previous: State = this.calls.get(update.toolCallId) ?? {
      id: update.toolCallId,
      name: null,
      title: '',
      kind: null,
      status: null,
      content: [],
      changes: [],
      locations: [],
      rawInput: null,
      rawOutput: null,
    };
    // A field that is missing or null keeps its earlier value.
    const next: State = {
      ...previous,
      name: update.name ?? previous.name,
      title: update.title ?? previous.title,
      kind: update.kind ?? previous.kind,
      status: update.status ?? previous.status,
      locations: update.locations ?? previous.locations,
    };
    if (update.content) {
      next.content = update.content;
      next.changes = mergeChanges(previous.changes, update.content);
    }
    if (update.rawInput !== undefined) next.rawInput = update.rawInput;
    if (update.rawOutput !== undefined) next.rawOutput = update.rawOutput;

    this.calls.set(next.id, next);
    const changed = JSON.stringify(next) !== JSON.stringify(previous);
    return {call: view(next, this.readCommand), changed};
  }
}

function mergeChanges(
  changes: FileChange[],
  content: ToolCallContent[],
): FileChange[] {
  const byPath = new Map(changes.map(change => [change.path, change]));
  for (const item of content) {
    if (item.type === 'diff') {
      byPath.set(item.path, {
        path: item.path,
        oldText: item.oldText ?? null,
        newText: item.newText,
      });
    }
  }
  return [...byPath.values()];
}

function view(state: State, readCommand: ReadCommand): ToolCall {
  const {changes} = state;
  const output = state.content
    .flatMap(item =>
      item.type === 'content' && item.content.type === 'text'
        ? [item.content.text]
        : [],
    )
    .join('\n');
  const kind = state.kind ?? 'other';
  return {
    id: state.id,
    name: state.name,
    kind,
    title: state.title,
    status: state.status ?? 'pending',
    files: [
      ...new Set([
        ...state.locations.map(l => l.path),
        ...changes.map(c => c.path),
      ]),
    ],
    changes,
    command:
      kind === 'execute'
        ? readCommand({title: state.title, input: state.rawInput})
        : null,
    output,
    input: state.rawInput,
    rawOutput: state.rawOutput,
  };
}
