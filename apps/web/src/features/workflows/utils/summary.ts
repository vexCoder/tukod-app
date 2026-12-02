// What a node says about itself in one line (handover §6, A node): its
// settings in words, a column's or agent's name as code. The same words name
// a step of a followed item's run.
import type {NodeTypeInfo, Workflow, WorkflowNode} from '@/lib/api';
import {blocksIn, CONTEXT_BLANKS, firstWords} from './blanks';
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

/** The column new work items land in: the first not started. */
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

/** The node's one line: what it listens for, checks or does, with its settings. */
export function summaryOf(
  node: WorkflowNode,
  whole: Workflow,
  types: readonly NodeTypeInfo[],
): Segment[] {
  const config = node.config;
  switch (node.type) {
    case 'start': {
      const watched = textIn(config, 'columnId');
      const name =
        watched === null
          ? (landingColumn(whole)?.name ?? null)
          : columnName(whole, watched);
      return name === null
        ? [text('each item in a column it no longer has')]
        : [text('each item in '), code(name)];
    }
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
      return [text(words), columnPart(whole, textIn(config, 'columnId'))];
    }
    case 'moved_by':
      return [
        text('by '),
        code(MOVERS[textIn(config, 'by') ?? 'person'] ?? 'you'),
      ];
    case 'agent_is':
      return [agentPart(whole, textIn(config, 'agentId'))];
    case 'item_is':
      return [code(STATES[textIn(config, 'state') ?? 'idle'] ?? 'idle')];
    case 'test_cases_pass': {
      const atLeast = numberIn(config, 'atLeast');
      return atLeast === null
        ? [code('all'), text(' of them')]
        : [text('at least '), code(String(atLeast))];
    }
    case 'has_tag': {
      const tag = textIn(config, 'tag');
      return tag === null ? [text('no tag yet')] : [code(tag.trim())];
    }
    case 'touches_files': {
      const pattern = textIn(config, 'pattern');
      return pattern === null ? [text('no files yet')] : [code(pattern.trim())];
    }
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
 * What a Send sends and to whom (handover §6, The default workflow): its
 * blocks, all four as "the four blocks", then the first line of the rest in
 * quotes, then its agent, like `the four blocks, “Do W2…” → Build`. With
 * nothing written, only whom it goes to.
 */
function sendParts(whole: Workflow, node: WorkflowNode): Segment[] {
  const message = textIn(node.config, 'text') ?? '';
  const blocks = blocksIn(message);
  const words = firstWords(message);
  const agent = agentPart(whole, textIn(node.config, 'agentId'));
  const parts: Segment[][] = [];
  if (blocks.length === CONTEXT_BLANKS.length) {
    parts.push([text('the four blocks')]);
  } else if (blocks.length > 0) {
    parts.push(...blocks.map(block => [code(`{${block}}`)]));
  }
  if (words !== null) parts.push([text(`“${words}”`)]);
  if (parts.length === 0) return [text('to '), agent];
  return [
    ...parts.flatMap((part, at) => (at === 0 ? part : [text(', '), ...part])),
    text(' → '),
    agent,
  ];
}

/** What a Move moves: this item, the next in a column, or one by number. */
function targetParts(whole: Workflow, node: WorkflowNode): Segment[] {
  const config = node.config;
  const target = textIn(config, 'target') ?? 'this';
  if (target === 'number') {
    const number = numberIn(config, 'number');
    return number === null
      ? [text('a work item by number')]
      : [code(`W${number}`)];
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
  return [text('this item')];
}

/** The line as plain words, for reading out. */
export function plainOf(segments: readonly Segment[]): string {
  return segments.map(s => ('code' in s ? s.code : s.text)).join('');
}

/**
 * A node's name for a run's steps and what comes next, like `Column is: In
 * progress`, `Move → Done`, `Send → Build` or `Clear session: Reviewer`.
 */
export function stepName(
  node: WorkflowNode,
  whole: Workflow,
  types: readonly NodeTypeInfo[],
): string {
  const label = labelOf(node, types);
  const config = node.config;
  if (node.type === 'column_is' || node.type === 'column_has_room') {
    const name = columnName(whole, textIn(config, 'columnId'));
    return name === null ? label : `${label}: ${name}`;
  }
  if (node.type === 'move') {
    const name = columnName(whole, textIn(config, 'columnId'));
    return name === null ? label : `${label} → ${name}`;
  }
  if (
    node.type === 'send' ||
    node.type === 'agent_is' ||
    node.type === 'clear_session'
  ) {
    const name = agentName(whole, textIn(config, 'agentId'));
    if (name === null) return label;
    return node.type === 'send' ? `${label} → ${name}` : `${label}: ${name}`;
  }
  return label;
}
