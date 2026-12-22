// What a node says about itself in one line (handover §6, A node): its
// settings in words, a column's or agent's name as code. The same words name
// a step of a followed task's run.
import type {NodeTypeInfo, Workflow, WorkflowNode} from '@/lib/api';
import {firstWords} from './blanks';
import {infoOf, labelOf} from './catalog';

/** A piece of a node's line: words, or a name shown as code. */
export type Segment = {text: string} | {code: string};

/** The settings as the editor reads them: a string, a number, or nothing. */
export function textIn(
  config: Record<string, unknown>,
  key: string,
): string | null {
  const value = config[key];
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** A setting that takes several, each with something in it. */
export function textsIn(
  config: Record<string, unknown>,
  key: string,
): string[] {
  const value = config[key];
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string' && v.trim() !== '')
    : [];
}

export function numberIn(
  config: Record<string, unknown>,
  key: string,
): number | null {
  const value = config[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** A column's name, by its id in the workflow. */
export function columnName(whole: Workflow, id: string | null): string | null {
  if (id === null) return null;
  return whole.columns.find(c => c.id === id)?.name ?? null;
}

/** A named agent's name, by its id in the workflow. */
export function agentName(whole: Workflow, id: string | null): string | null {
  if (id === null) return null;
  return whole.agents.find(a => a.id === id)?.name ?? null;
}

/** The column new tasks land in: the first not started. */
export function landingColumn(whole: Workflow) {
  return whole.columns.find(c => c.category === 'unstarted') ?? null;
}

const STATES: Record<string, string> = {
  working: 'working',
  idle: 'idle',
  waiting: 'waiting on you',
  stuck: 'stuck',
};

const MOVERS: Record<string, string> = {
  person: 'you',
  workflow: 'the workflow',
  agent: 'an agent',
};

/** The first sentence of what a type does, as the catalog says it. */
function firstSentence(description: string): string {
  const end = description.search(/[.!?](\s|$)/);
  return end === -1 ? description : description.slice(0, end + 1);
}

const code = (name: string): Segment => ({code: name});
const text = (words: string): Segment => ({text: words});

/** A column's name as code, or that it has none yet. */
function columnPart(whole: Workflow, id: string | null): Segment {
  const name = columnName(whole, id);
  return name === null ? text('no column yet') : code(name);
}

/** A named agent's name as code, or that it has none yet. */
function agentPart(whole: Workflow, id: string | null): Segment {
  const name = agentName(whole, id);
  return name === null ? text('no agent yet') : code(name);
}

/** Any of these, each as code, like `Review or Done`; or that there is none yet. */
function anyOf(names: readonly string[], none: string): Segment[] {
  if (names.length === 0) return [text(none)];
  return names.flatMap((name, at) => {
    if (at === 0) return [code(name)];
    return [text(at === names.length - 1 ? ' or ' : ', '), code(name)];
  });
}

/** The columns a check takes, by name. */
const columnNames = (whole: Workflow, config: Record<string, unknown>) =>
  textsIn(config, 'columnIds').flatMap(id => columnName(whole, id) ?? []);

/** The agents a check takes, by name. */
const agentNames = (whole: Workflow, config: Record<string, unknown>) =>
  textsIn(config, 'agentIds').flatMap(id => agentName(whole, id) ?? []);

/** The node's one line: what it listens for, checks or does, with its settings. */
export function summaryOf(
  node: WorkflowNode,
  whole: Workflow,
  types: readonly NodeTypeInfo[],
): Segment[] {
  const config = node.config;
  switch (node.type) {
    case 'session_finished':
    case 'session_stuck':
    case 'question_asked': {
      const id = textIn(config, 'agentId');
      return id === null
        ? [text('any agent')]
        : [text('from '), agentPart(whole, id)];
    }
    case 'column_is': {
      const which = textIn(config, 'which') ?? 'in';
      const words =
        which === 'from' ? 'moved from ' : which === 'to' ? 'moved to ' : 'in ';
      const names = columnNames(whole, config);
      if (names.length === 0) return [text('no column yet')];
      return [text(words), ...anyOf(names, '')];
    }
    case 'moved_by':
      return [
        text('by '),
        code(MOVERS[textIn(config, 'by') ?? 'person'] ?? 'you'),
      ];
    case 'agent_is':
      return anyOf(agentNames(whole, config), 'no agent yet');
    case 'task_is':
      return [code(STATES[textIn(config, 'state') ?? 'idle'] ?? 'idle')];
    case 'test_cases_pass': {
      const atLeast = numberIn(config, 'atLeast');
      return atLeast === null
        ? [code('all'), text(' of them')]
        : [text('at least '), code(String(atLeast))];
    }
    case 'has_tag':
      return anyOf(textsIn(config, 'tags'), 'no tag yet');
    case 'touches_files':
      return anyOf(textsIn(config, 'patterns'), 'no files yet');
    case 'column_has_room':
      return [
        columnPart(whole, textIn(config, 'columnId')),
        text(' has fewer than '),
        code(String(numberIn(config, 'max') ?? 0)),
      ];
    case 'send':
      return sendParts(whole, node);
    case 'clear_session': {
      const name = agentName(whole, textIn(config, 'agentId'));
      return name === null
        ? [text('no agent picked')]
        : [code(name), text("'s conversation")];
    }
    case 'move':
      return [
        ...targetParts(whole, node),
        text(' to '),
        columnPart(whole, textIn(config, 'columnId')),
      ];
    case 'refuse': {
      const reason = textIn(config, 'reason');
      return [text(reason === null ? 'no reason yet' : `“${reason.trim()}”`)];
    }
    default: {
      const info = infoOf(types, node.type);
      return info
        ? [text(firstSentence(info.description))]
        : [text('a node tukod has no more')];
    }
  }
}

/**
 * What a Send sends and to whom: its first line in quotes, then its agent,
 * like `“Do the work items of {task.key}.” → Build`. With nothing written,
 * only whom it goes to.
 */
function sendParts(whole: Workflow, node: WorkflowNode): Segment[] {
  const words = firstWords(textIn(node.config, 'text') ?? '');
  const agent = agentPart(whole, textIn(node.config, 'agentId'));
  return words === null
    ? [text('to '), agent]
    : [text(`“${words}”`), text(' → '), agent];
}

/** What a Move moves: this task, the next in a column, or one by number. */
function targetParts(whole: Workflow, node: WorkflowNode): Segment[] {
  const config = node.config;
  const target = textIn(config, 'target') ?? 'this';
  if (target === 'number') {
    const number = numberIn(config, 'number');
    return number === null ? [text('a task by number')] : [code(`#${number}`)];
  }
  if (target === 'next') {
    const from = textIn(config, 'fromColumnId');
    const name =
      from === null
        ? (landingColumn(whole)?.name ?? null)
        : columnName(whole, from);
    return name === null
      ? [text('the next waiting')]
      : [text('the next in '), code(name)];
  }
  return [text('this task')];
}

/** The line as plain words, for reading out. */
export function plainOf(segments: readonly Segment[]): string {
  return segments.map(s => ('code' in s ? s.code : s.text)).join('');
}

/**
 * A node's name for a run's steps and what comes next, like `Is it in…?
 * Review`, `Move → Done`, `Send → Build` or `Start a new conversation:
 * Reviewer`.
 */
export function stepName(
  node: WorkflowNode,
  whole: Workflow,
  types: readonly NodeTypeInfo[],
): string {
  const label = labelOf(node, types);
  const config = node.config;
  const named = (names: ReadonlyArray<string | null>, between: string) => {
    const known = names.filter(name => name !== null);
    return known.length === 0 ? label : `${label}${between}${known.join(', ')}`;
  };
  switch (node.type) {
    case 'column_is':
      return named(columnNames(whole, config), ' ');
    case 'agent_is':
      return named(agentNames(whole, config), ' ');
    case 'column_has_room':
      return named([columnName(whole, textIn(config, 'columnId'))], ' ');
    case 'move':
      return named([columnName(whole, textIn(config, 'columnId'))], ' → ');
    case 'send':
      return named([agentName(whole, textIn(config, 'agentId'))], ' → ');
    case 'clear_session':
      return named([agentName(whole, textIn(config, 'agentId'))], ': ');
    default:
      return label;
  }
}
