// Code read into coloured parts, line by line: highlight.js finds what each
// part is, and it is put down to the few roles tukod draws code in. A
// language's grammar loads the first time it is needed.
import type {LanguageFn} from 'highlight.js';
import {createLowlight} from 'lowlight';

/** What a part of a line is, as far as its colour goes. */
export type CodeRole =
  | 'key'
  | 'string'
  | 'fn'
  | 'type'
  | 'comment'
  | 'added'
  | 'removed';

/** A part of a line, all of one colour; `null` is the text's own. */
export interface CodeToken {
  text: string;
  role: CodeRole | null;
}

export type CodeLine = readonly CodeToken[];

/** Code longer than this stays plain: reading it would hold the page up. */
export const MAX_HIGHLIGHTED = 200_000;

interface Grammar {
  load: () => Promise<{default: LanguageFn}>;
  /** What it goes by in a code fence, and as a file's extension or name. */
  names: readonly string[];
  /** The grammars it uses for the parts written in another language. */
  uses?: readonly string[];
}

const GRAMMARS: Record<string, Grammar> = {
  bash: {
    load: () => import('highlight.js/lib/languages/bash'),
    names: ['bash', 'sh', 'zsh'],
  },
  c: {
    load: () => import('highlight.js/lib/languages/c'),
    names: ['c', 'h'],
  },
  cpp: {
    load: () => import('highlight.js/lib/languages/cpp'),
    names: ['cpp', 'c++', 'cc', 'cxx', 'hpp', 'hh'],
  },
  csharp: {
    load: () => import('highlight.js/lib/languages/csharp'),
    names: ['csharp', 'c#', 'cs'],
  },
  css: {
    load: () => import('highlight.js/lib/languages/css'),
    names: ['css'],
  },
  dart: {
    load: () => import('highlight.js/lib/languages/dart'),
    names: ['dart'],
  },
  diff: {
    load: () => import('highlight.js/lib/languages/diff'),
    names: ['diff', 'patch'],
  },
  dockerfile: {
    load: () => import('highlight.js/lib/languages/dockerfile'),
    names: ['dockerfile', 'docker'],
    uses: ['bash'],
  },
  go: {
    load: () => import('highlight.js/lib/languages/go'),
    names: ['go'],
  },
  graphql: {
    load: () => import('highlight.js/lib/languages/graphql'),
    names: ['graphql', 'gql'],
  },
  ini: {
    load: () => import('highlight.js/lib/languages/ini'),
    names: ['ini', 'toml', 'editorconfig', 'gitconfig'],
  },
  java: {
    load: () => import('highlight.js/lib/languages/java'),
    names: ['java'],
  },
  javascript: {
    load: () => import('highlight.js/lib/languages/javascript'),
    names: ['javascript', 'js', 'jsx', 'mjs', 'cjs'],
    uses: ['xml'],
  },
  json: {
    load: () => import('highlight.js/lib/languages/json'),
    names: ['json', 'jsonc', 'json5', 'webmanifest'],
  },
  kotlin: {
    load: () => import('highlight.js/lib/languages/kotlin'),
    names: ['kotlin', 'kt', 'kts'],
  },
  less: {
    load: () => import('highlight.js/lib/languages/less'),
    names: ['less'],
  },
  lua: {
    load: () => import('highlight.js/lib/languages/lua'),
    names: ['lua'],
  },
  makefile: {
    load: () => import('highlight.js/lib/languages/makefile'),
    names: ['makefile', 'make', 'mk'],
  },
  markdown: {
    load: () => import('highlight.js/lib/languages/markdown'),
    names: ['markdown', 'md', 'mdx'],
    uses: ['xml'],
  },
  php: {
    load: () => import('highlight.js/lib/languages/php'),
    names: ['php'],
  },
  powershell: {
    load: () => import('highlight.js/lib/languages/powershell'),
    names: ['powershell', 'pwsh', 'ps1', 'psm1'],
  },
  python: {
    load: () => import('highlight.js/lib/languages/python'),
    names: ['python', 'py', 'pyi'],
  },
  ruby: {
    load: () => import('highlight.js/lib/languages/ruby'),
    names: ['ruby', 'rb', 'gemfile', 'rakefile'],
  },
  rust: {
    load: () => import('highlight.js/lib/languages/rust'),
    names: ['rust', 'rs'],
  },
  scss: {
    load: () => import('highlight.js/lib/languages/scss'),
    names: ['scss', 'sass'],
  },
  sql: {
    load: () => import('highlight.js/lib/languages/sql'),
    names: ['sql'],
  },
  swift: {
    load: () => import('highlight.js/lib/languages/swift'),
    names: ['swift'],
  },
  typescript: {
    load: () => import('highlight.js/lib/languages/typescript'),
    names: ['typescript', 'ts', 'tsx', 'mts', 'cts'],
    uses: ['xml'],
  },
  xml: {
    load: () => import('highlight.js/lib/languages/xml'),
    names: ['xml', 'html', 'htm', 'svg', 'vue', 'svelte', 'csproj'],
    uses: ['css', 'javascript'],
  },
  yaml: {
    load: () => import('highlight.js/lib/languages/yaml'),
    names: ['yaml', 'yml'],
  },
};

const BY_NAME = new Map(
  Object.entries(GRAMMARS).flatMap(([grammar, {names}]) =>
    names.map(name => [name, grammar] as const),
  ),
);

/**
 * The language a file is in, by its name: `ts` for `src/index.ts`,
 * `dockerfile` for `Dockerfile`. `null` when it isn't one tukod colours.
 */
export function languageOf(path: string): string | null {
  const name = path.split(/[\\/]/).at(-1)!.toLowerCase();
  const end = name.slice(name.lastIndexOf('.') + 1);
  return BY_NAME.has(end) ? end : null;
}

/** The role of each kind of part highlight.js names. The rest have none. */
const ROLES: Record<string, CodeRole> = {
  keyword: 'key',
  literal: 'key',
  name: 'key',
  'selector-label': 'key',
  string: 'string',
  regexp: 'string',
  char: 'string',
  type: 'type',
  built_in: 'type',
  class: 'type',
  comment: 'comment',
  quote: 'comment',
  addition: 'added',
  deletion: 'removed',
};

/** What a part is, from its classes, like `hljs-title function_`, in a grammar. */
function roleOf(
  classes: readonly unknown[],
  grammar: string,
): CodeRole | null | undefined {
  const [first, ...more] = classes.map(String);
  const kind = first?.replace(/^hljs-/, '') ?? '';
  if (kind === 'title') return more.includes('class_') ? 'type' : 'fn';
  if (kind === 'variable') return more.includes('language_') ? 'key' : null;
  // A key and its value would look the same otherwise.
  if (kind === 'attr' && grammar === 'json') return 'fn';
  // Code inside a string, like `${name}`.
  if (kind === 'subst') return null;
  return ROLES[kind];
}

const lowlight = createLowlight();

/** Loads a grammar, and the ones it uses. */
async function ready(grammar: string): Promise<void> {
  const {uses = []} = GRAMMARS[grammar]!;
  await Promise.all(
    [grammar, ...uses].map(async name => {
      if (lowlight.registered(name)) return;
      const {default: language} = await GRAMMARS[name]!.load();
      lowlight.register(name, language);
    }),
  );
}

/** What the next code waits for: code is read a piece at a time. */
let last: Promise<unknown> = Promise.resolve();

/** Runs `work` after what came before it, giving the page a turn between. */
function inTurn<T>(work: () => T): Promise<T> {
  const next = last
    .then(() => new Promise(resolve => setTimeout(resolve)))
    .then(work);
  last = next.catch(() => {});
  return next;
}

type Tree = ReturnType<typeof lowlight.highlight>;
type TreeNode = Tree['children'][number];

/** The tree's text as lines, each part with the role of what it is in. */
function linesOf(tree: Tree, grammar: string): CodeLine[] {
  const lines: CodeToken[][] = [[]];
  const add = (nodes: readonly TreeNode[], role: CodeRole | null) => {
    for (const node of nodes) {
      if (node.type === 'text') {
        node.value.split('\n').forEach((text, at) => {
          if (at > 0) lines.push([]);
          if (text !== '') lines.at(-1)!.push({text, role});
        });
      } else if (node.type === 'element') {
        const {className} = node.properties;
        const own = Array.isArray(className)
          ? roleOf(className, grammar)
          : undefined;
        // Everything in a comment is the comment's.
        add(
          node.children,
          role === 'comment' || own === undefined ? role : own,
        );
      }
    }
  };
  add(tree.children, null);
  return lines;
}

/**
 * The code's lines in coloured parts. `null` for a language tukod doesn't
 * colour, and for code too long to read without holding the page up.
 */
export async function highlight(
  code: string,
  language: string,
): Promise<CodeLine[] | null> {
  const grammar = BY_NAME.get(language.toLowerCase());
  if (grammar === undefined || code.length > MAX_HIGHLIGHTED) return null;
  await ready(grammar);
  return inTurn(() => linesOf(lowlight.highlight(grammar, code), grammar));
}
