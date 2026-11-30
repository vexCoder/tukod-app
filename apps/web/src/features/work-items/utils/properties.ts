// What a work item's properties say in words: where it is and what its
// agent is doing, what its agent may do there, how it moves on by itself,
// and its sessions' names.
import {AGENT, type BoardShape} from '@/features/board/utils/board';
import type {OneLine} from '@/features/board/utils/one-line';
import type {Chat, Column} from '@/lib/api';

/** What it is doing, after its column's name: what failed, needs you, or who works it. */
export function statusPhrase(
  line: OneLine | null,
  column: Pick<Column, 'kind'> | undefined,
): string {
  switch (line?.tone) {
    case 'failed':
      return line.text;
    case 'needs-you':
      return [line.of, line.text, line.code].filter(Boolean).join(' ');
    case 'working':
      return `${AGENT} is working`;
    default:
      return column?.kind === 'agent' ? `${AGENT} is idle` : 'Waits for you';
  }
}

/** What may happen to the code while it is in the column. */
export function accessPhrase(
  column: Pick<Column, 'kind' | 'canEdit'> | undefined,
): {kind: 'edit' | 'read' | 'you'; text: string} {
  if (column?.kind !== 'agent') {
    return {kind: 'you', text: 'You work it here'};
  }
  return column.canEdit
    ? {kind: 'edit', text: `${AGENT} can change code here`}
    : {kind: 'read', text: `${AGENT} can only read here`};
}

/** The checks a transition's `before` gates, as words. */
function gatesOf(
  actions: BoardShape['transitions'][number]['before'],
): string[] {
  return actions.flatMap(action => {
    switch (action.type) {
      case 'run_check':
        return action.command?.trim()
          ? [`${action.command.trim()} passes`]
          : [];
      case 'test_cases_passed':
        return ['its test cases pass'];
      case 'questions_answered':
        return ['its questions are answered'];
      default:
        return [];
    }
  });
}

/** Joins `a`, `a and b`, `a, b and c`. */
function and(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/**
 * How it moves on from its column without the person, if it does: when its
 * agent finishes and its checks pass, or at once.
 */
export function ownMovePhrase(
  board: {
    columns: ReadonlyArray<Pick<Column, 'id' | 'name'>>;
    transitions: BoardShape['transitions'];
  },
  columnId: string | null,
): string | null {
  const out = board.transitions.filter(t => t.fromColumnId === columnId);
  const nameOf = (id: string) =>
    board.columns.find(c => c.id === id)?.name ?? 'its column';
  const auto = out.find(t => t.trigger === 'auto');
  if (auto) {
    const gates = gatesOf(auto.before);
    return `Goes on to ${nameOf(auto.toColumnId)} by itself${gates.length > 0 ? ` once ${and(gates)}` : ''}.`;
  }
  const finished = out.find(t => t.trigger === 'agent_finished');
  if (!finished) return null;
  return `Goes to ${nameOf(finished.toColumnId)} by itself when ${and([
    `${AGENT} finishes`,
    ...gatesOf(finished.before),
  ])}.`;
}

/** A session's name among a work item's: its own, or the column's that keeps it. */
export function sessionName(
  session: Pick<Chat, 'columnId'>,
  columns: ReadonlyArray<Pick<Column, 'id' | 'name'>>,
): string {
  if (session.columnId === null) return 'Its own session';
  const column = columns.find(c => c.id === session.columnId);
  return `${column?.name ?? 'A column'}’s session`;
}
