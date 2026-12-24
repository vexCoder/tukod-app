import type {
  ToolCallContent,
  ToolCallLocation,
  ToolCallUpdate,
} from '@agentclientprotocol/sdk/unstable';
import {TOOL_SERVER} from './tools';
import type {
  FileChange,
  ToolCall,
  ToolDeed,
  ToolFile,
  ToolKind,
  ToolReading,
  ToolStatus,
} from './types';

interface State {
  id: string;
  name: string | null;
  title: string;
  kind: ToolKind | null;
  status: ToolStatus | null;
  /** Every file change seen, latest per path. Kept even when later content replaces the diff. */
  changes: FileChange[];
  locations: ToolCallLocation[];
  rawInput: unknown;
  rawOutput: unknown;
  description: string | null;
  output: string;
}

/** Reads the command line out of an `execute` call. Comes from the agent profile. */
export type ReadCommand = (call: {
  title: string;
  input: unknown;
}) => string | null;

/** How one agent words its tool calls: the parts of its profile a reading needs. */
export interface ToolWays {
  commandOf: ReadCommand;
  toolNameOf(server: string, tool: string): string;
  /** The tool's own name, where the update says it. */
  toolOf(update: ToolCallUpdate): string | null;
  descriptionOf(call: {tool: string | null; input: unknown}): string | null;
  deedOf(call: {tool: string | null; update: ToolCallUpdate}): ToolDeed | null;
  fileOf(call: {tool: string | null; update: ToolCallUpdate}): ToolFile | null;
  outputOf(call: {
    tool: string | null;
    text: string;
    ended: boolean;
    failed: boolean;
  }): string;
}

/** What one update of a tool call says, read the agent's own way. */
export function readToolCall(
  update: ToolCallUpdate,
  ways: ToolWays,
): ToolReading {
  const tool = ways.toolOf(update);
  const own = ways.toolNameOf(TOOL_SERVER, '');
  // An update that leaves its kind out may be of a command: one often says the
  // command itself only after the call has begun.
  const command =
    (update.kind ?? 'execute') === 'execute'
      ? ways.commandOf({
          title: update.title ?? '',
          input: update.rawInput ?? null,
        })
      : null;
  const description = ways.descriptionOf({
    tool,
    input: update.rawInput ?? null,
  });
  const isOwn = tool?.startsWith(own) ?? false;
  // tukod's own say what they do by their name.
  const deed = isOwn ? null : ways.deedOf({tool, update});
  const file = ways.fileOf({tool, update});
  return {
    ...(isOwn && {ownTool: tool!.slice(own.length)}),
    ...(command !== null && {command}),
    ...(description !== null && {description}),
    ...(deed !== null && {deed}),
    ...(file !== null && {file}),
    ...(update.content && {
      output: ways.outputOf({
        tool,
        text: textOf(update.content),
        ended: update.status === 'completed' || update.status === 'failed',
        failed: update.status === 'failed',
      }),
    }),
  };
}

/** The text in a call's content, a line for each piece. */
function textOf(content: ToolCallContent[]): string {
  return content
    .flatMap(item =>
      item.type === 'content' && item.content.type === 'text'
        ? [item.content.text]
        : [],
    )
    .join('\n');
}

/**
 * Keeps every tool call of a session. ACP sends a call in pieces: fields in an
 * update replace the earlier value, and fields left out keep it. File changes
 * are the exception: they add up, so a later update can't make a diff disappear.
 */
export class ToolCalls {
  private readonly calls = new Map<string, State>();

  constructor(private readonly ways: ToolWays) {}

  apply(update: ToolCallUpdate): {call: ToolCall; changed: boolean} {
    const previous: State = this.calls.get(update.toolCallId) ?? {
      id: update.toolCallId,
      name: null,
      title: '',
      kind: null,
      status: null,
      changes: [],
      locations: [],
      rawInput: null,
      rawOutput: null,
      description: null,
      output: '',
    };
    const {description, output} = readToolCall(update, this.ways);
    // A field that is missing or null keeps its earlier value.
    const next: State = {
      ...previous,
      name: update.name ?? previous.name,
      title: update.title ?? previous.title,
      kind: update.kind ?? previous.kind,
      status: update.status ?? previous.status,
      locations: update.locations ?? previous.locations,
      description: description ?? previous.description,
      output: output ?? previous.output,
    };
    if (update.content) {
      next.changes = mergeChanges(previous.changes, update.content);
    }
    if (update.rawInput !== undefined) next.rawInput = update.rawInput;
    if (update.rawOutput !== undefined) next.rawOutput = update.rawOutput;

    this.calls.set(next.id, next);
    const changed = JSON.stringify(next) !== JSON.stringify(previous);
    return {call: view(next, call => this.ways.commandOf(call)), changed};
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
    description: state.description,
    output: state.output,
    input: state.rawInput,
    rawOutput: state.rawOutput,
  };
}
