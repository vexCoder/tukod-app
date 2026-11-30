// What columns and transitions run, as the person reads and picks them: the
// built-in actions, where each can go, and the words a transition is shown
// with on the canvas and in the inspector.
import type {Column, Transition, WorkflowAction} from '@/lib/api';

export type ActionType = WorkflowAction['type'];

/** Where a list of actions runs: as a work item comes into or leaves a column, or before or after a transition. */
export type ActionPlace = 'onEnter' | 'onLeave' | 'before' | 'after';

/** Each action by name, and whether it is a check, which can stop a move. */
export const ACTIONS: Record<ActionType, {label: string; check: boolean}> = {
  approve: {label: 'Approve', check: false},
  send_prompt: {label: 'Tell the agent', check: false},
  run_check: {label: 'Run a check', check: true},
  test_cases_passed: {label: 'Its test cases passed', check: true},
  questions_answered: {label: 'Its questions are answered', check: true},
};

/**
 * The actions each place takes, in the order they are offered. Checks only
 * go where a move can still be stopped: as a work item leaves its column, or
 * before a transition, which takes only checks.
 */
export function actionTypesFor(place: ActionPlace): ActionType[] {
  switch (place) {
    case 'onEnter':
    case 'after':
      return ['approve', 'send_prompt'];
    case 'onLeave':
      return [
        'run_check',
        'test_cases_passed',
        'questions_answered',
        'approve',
        'send_prompt',
      ];
    case 'before':
      return ['run_check', 'test_cases_passed', 'questions_answered'];
  }
}

/** What an action takes besides its type. */
export type ActionField = 'text' | 'command';

/** The fields an action of this type takes, in order. */
export function fieldsOf(type: ActionType): ActionField[] {
  switch (type) {
    case 'send_prompt':
      return ['text'];
    case 'run_check':
      return ['command'];
    default:
      return [];
  }
}

/** What text in an action can be filled in with. */
export const FILL_INS = [
  '{project.key}',
  '{project.base}',
  '{task.key}',
  '{task.type}',
  '{task.title}',
  '{task.slug}',
  '{item.number}',
  '{item.title}',
  '{item.slug}',
  '{counter}',
];

/**
 * The action of this type, from what was typed. Every field it takes needs
 * something in it, but a check's command: with none, it runs nothing.
 */
export function actionOf(
  type: ActionType,
  values: Partial<Record<ActionField, string>> = {},
): WorkflowAction | null {
  const typed = (field: ActionField) => values[field]?.trim() ?? '';
  const missing = fieldsOf(type).some(f => f !== 'command' && !typed(f));
  if (missing) return null;
  switch (type) {
    case 'send_prompt':
      return {type, text: typed('text')};
    case 'run_check':
      return {type, command: typed('command') || null};
    default:
      return {type};
  }
}

/** An action on one line, as the person reads it. */
export function actionText(action: WorkflowAction): string {
  switch (action.type) {
    case 'send_prompt':
      return `Tell the agent: ${action.text}`;
    case 'run_check':
      return action.command
        ? `Run ${action.command}`
        : 'Run a check, with no command yet';
    default:
      return ACTIONS[action.type].label;
  }
}

/** How many of the actions are checks. */
export function checksIn(actions: readonly WorkflowAction[]): number {
  return actions.filter(a => ACTIONS[a.type].check).length;
}

/** `1 check`, `2 checks`. */
function checks(count: number): string {
  return count === 1 ? '1 check' : `${count} checks`;
}

/** Who moves a work item along a transition, by name. */
export const TRIGGERS: Record<Transition['trigger'], string> = {
  manual: 'You',
  agent_finished: 'Claude Code finishing',
  auto: 'Itself',
};

/** What a transition's pill says after its name: its checks, the approval it gives, and what it asks. */
export type TransitionMark =
  | {kind: 'checks'; text: string}
  | {kind: 'approves'; text: string}
  | {kind: 'asks'; text: string};

/** What a transition does besides moving, as its pill shows it. */
export function marksOf(transition: Transition): TransitionMark[] {
  const marks: TransitionMark[] = [];
  const count = checksIn(transition.before);
  if (count > 0) marks.push({kind: 'checks', text: checks(count)});
  if (transition.after.some(a => a.type === 'approve')) {
    marks.push({kind: 'approves', text: 'approves'});
  }
  if (transition.formLabel) {
    marks.push({kind: 'asks', text: transition.formLabel});
  }
  return marks;
}

/** When a work item goes along a way out of its column, like `when Claude Code finishes, after 1 check`. */
export function wayOutHint(transition: Transition): string {
  const when = {
    manual: 'when you move it',
    agent_finished: 'when Claude Code finishes',
    auto: 'at once',
  }[transition.trigger];
  const count = checksIn(transition.before);
  return count > 0 ? `${when}, after ${checks(count)}` : when;
}

/**
 * What a transition's prompt is for: it is added to the prompt of the column
 * it leads to. A transition to a column before the one it leaves brings the
 * work item back.
 */
export function promptHint(
  from: Pick<Column, 'position'>,
  to: Pick<Column, 'name' | 'position'>,
): string {
  const way = to.position < from.position ? 'comes back' : 'comes';
  return `Added to ${to.name}’s prompt when a work item ${way} this way`;
}
