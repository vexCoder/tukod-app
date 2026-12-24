// What a tool call's line says, whichever agent made it: how it begins, what
// it did it to, and what is worth knowing beside that.
import type {ToolKind} from './feed';

/** What stands for a call on the rail. */
export type CallIcon =
  | 'command'
  | 'file'
  | 'new_file'
  | 'change'
  | 'delete'
  | 'move'
  | 'search'
  | 'web'
  | 'helper'
  | 'skill'
  | 'stop'
  | 'app'
  | 'see'
  | 'add'
  | 'test'
  | 'ask'
  | 'check'
  | 'comment'
  | 'archive'
  | 'pause'
  | 'start'
  | 'plan'
  | 'think'
  | 'no'
  | 'tool';

export interface CallWords {
  /** How it begins, quiet, like `Read` or `Added label`. */
  verb: string;
  /** What it did it to, known by a key or a number: TUK-12, W3. */
  ref?: string;
  /** What it did it to, in the open. */
  target?: string;
  /** The target is code, like a file's name or a command. */
  code?: true;
  /** Beside it, faint, like `in src`. */
  about?: string;
  /** What it marked it as. */
  ended?: 'passed' | 'failed';
}

/** The whole line as one text. */
export const wordsText = ({verb, ref, target, about}: CallWords): string =>
  [verb, ref, target, about].filter(Boolean).join(' ');

/**
 * What a call does where only its agent can say, as infra-agent's ToolDeed
 * tells it in the same words for every agent.
 */
export interface Deed {
  act: string;
  to?: string;
  in?: string;
  app?: string;
}

/** The last part of a path, on Windows or anywhere else. */
export function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/** `get_issue` as words: `Get issue`. */
function asWords(name: string): string {
  const words = name.replaceAll(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A page's address without what every address has. */
const address = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '');

/** The one thing a call was given, when that is all and it is short: an id or a name. */
function onlyInput(input: Readonly<Record<string, unknown>>): string {
  const values = Object.values(input);
  const [only] = values;
  return values.length === 1 &&
    typeof only === 'string' &&
    only.length <= 40 &&
    !only.includes('\n')
    ? only
    : '';
}

interface Said {
  words: CallWords;
  icon: CallIcon;
}

/** What a deed reads as. `null` for one that isn't known here, or isn't said yet. */
export function deedWords(
  deed: Deed,
  input: Readonly<Record<string, unknown>>,
  path: string | undefined,
): Said | null {
  const target = deed.to === undefined ? {} : {target: deed.to};
  const where = deed.in === undefined ? {} : {about: `in ${baseName(deed.in)}`};
  switch (deed.act) {
    case 'search_web':
      return {icon: 'web', words: {verb: 'Searched the web', ...target}};
    case 'open_page':
      return {
        icon: 'web',
        words: {
          verb: 'Opened',
          target: deed.to === undefined ? 'a page' : address(deed.to),
          ...(deed.to !== undefined && {code: true}),
        },
      };
    case 'find_files':
      return {
        icon: 'search',
        words: {verb: 'Looked for files', ...target, code: true, ...where},
      };
    case 'search_text':
      return {
        icon: 'search',
        words: {verb: 'Searched for', ...target, code: true, ...where},
      };
    case 'create_file':
      return path === undefined
        ? null
        : {
            icon: 'new_file',
            words: {verb: 'Created', target: baseName(path), code: true},
          };
    case 'ask_helper':
      return {icon: 'helper', words: {verb: 'Asked a helper', ...target}};
    case 'load_skill':
      return {
        icon: 'skill',
        words:
          deed.to === undefined
            ? {verb: 'Loaded a skill'}
            : {verb: 'Loaded skill', ...target},
      };
    case 'stop_command':
      return {icon: 'stop', words: {verb: 'Stopped a command it was running'}};
    case 'watch_command':
      return {
        icon: 'command',
        words: {verb: 'Looked at a command it is running'},
      };
    case 'update_plan':
      return {icon: 'plan', words: {verb: 'Updated its plan'}};
    case 'compact':
      return {icon: 'think', words: {verb: 'Compacted the conversation'}};
    case 'use_app': {
      const id = onlyInput(input);
      return {
        icon: 'app',
        words: {
          verb: asWords(deed.app ?? 'App'),
          target: asWords(deed.to ?? ''),
          ...(id && {about: id}),
        },
      };
    }
    default:
      return null;
  }
}

const VERBS: Record<ToolKind, string> = {
  read: 'Read',
  edit: 'Edited',
  delete: 'Deleted',
  move: 'Moved',
  search: 'Searched for',
  execute: 'Ran',
  think: '',
  fetch: 'Opened',
  switch_mode: '',
  other: '',
};

const ICONS: Record<ToolKind, CallIcon> = {
  read: 'file',
  edit: 'change',
  delete: 'delete',
  move: 'move',
  search: 'search',
  execute: 'command',
  think: 'think',
  fetch: 'web',
  switch_mode: 'tool',
  other: 'tool',
};

export const kindIcon = (kind: ToolKind): CallIcon => ICONS[kind];

/** What a call of a kind did to a target: a file, a command, or its title. */
export function kindWords(
  kind: ToolKind,
  {
    command,
    query,
    url,
    path,
    title,
  }: {
    command: string;
    query: string;
    url: string;
    path: string | undefined;
    title: string;
  },
): CallWords {
  const verb = VERBS[kind];
  if (kind === 'execute') return {verb, target: command || title, code: true};
  if (kind === 'search' && query) return {verb, target: query, code: true};
  if (kind === 'fetch' && url) {
    return {verb, target: address(url), code: true};
  }
  if (path && ['read', 'edit', 'delete', 'move'].includes(kind)) {
    return {verb, target: baseName(path), code: true};
  }
  // Its own title already says what it does.
  return ['search', 'fetch'].includes(kind)
    ? {verb: '', target: title}
    : {verb, target: title};
}

/** Each verb as it is after "Couldn't". What did run, and then failed, isn't here. */
const BASE: Readonly<Record<string, string>> = {
  Added: 'add',
  Answered: 'answer',
  Archived: 'archive',
  Changed: 'change',
  Commented: 'comment',
  Copied: 'copy',
  Created: 'create',
  Deleted: 'delete',
  Edited: 'edit',
  Finished: 'finish',
  Loaded: 'load',
  Looked: 'look',
  Marked: 'mark',
  Moved: 'move',
  Opened: 'open',
  Paused: 'pause',
  Picked: 'pick',
  Read: 'read',
  Removed: 'remove',
  Renamed: 'rename',
  Searched: 'search',
  Set: 'set',
  Started: 'start',
  Stopped: 'stop',
  Updated: 'update',
  Used: 'use',
};

/** What a call that failed says in place of what it would have done: `Couldn't create task`. */
export function failedWords(words: CallWords): CallWords {
  const [first = '', ...rest] = words.verb.split(' ');
  const base = BASE[first];
  return base === undefined
    ? words
    : {...words, verb: ['Couldn’t', base, ...rest].join(' ')};
}
