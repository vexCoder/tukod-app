// How the project's facts read on its overview: each section's items, the
// words its editor asks for, and its folders as a tree.
import type {FileNode} from '@tukod/ui';
import {
  AppWindow,
  Code,
  Database,
  FlaskConical,
  Layers,
  type LucideIcon,
  Package,
} from 'lucide-react';
import type {Fact} from '@/lib/api';
import {sectionNamed, sectionOf} from '../facts/sections';

/** The fact that says what the project is, shown under its name. */
export const ABOUT_KEY = 'project.about';

/** What a new "what it is" fact is labelled. */
export const ABOUT_LABEL = 'What it is';

/** The stack's icons, by what its fact is about: `glance.language` is code. */
const STACK_ICONS: Record<string, LucideIcon> = {
  language: Code,
  languages: Code,
  package: Package,
  packages: Package,
  'package-manager': Package,
  test: FlaskConical,
  tests: FlaskConical,
  testing: FlaskConical,
  app: AppWindow,
  ui: AppWindow,
  database: Database,
  db: Database,
};

/** A fact's icon on the overview: its section's, or in the stack, what it is about. */
export function factIcon(fact: Pick<Fact, 'key'>): LucideIcon {
  const section = sectionOf(fact.key);
  if (section === 'glance') {
    // One of two of a kind, like glance.database-mongo, is still a database.
    const about = fact.key.split('.')[1] ?? '';
    return (
      STACK_ICONS[about] ?? STACK_ICONS[about.split('-')[0] ?? ''] ?? Layers
    );
  }
  return sectionNamed(section).icon;
}

export interface ItemLook {
  /** Its short name, or for a command or a folder, the command or the path. */
  label: string;
  /** What it says in full, under its name. */
  value?: string;
  /** Its label is a command or a path, shown as code. */
  mono?: true;
}

/** The sections whose label is code: a command, or a folder's path. */
const CODE_LABELS = new Set(['command', 'folder']);

/**
 * How a fact reads as an overview item: its short label, then its value under
 * it. A command's label is the command, like `pnpm dev`, and a folder's is its
 * path: both show as code, without the backticks an agent may wrap them in.
 */
export function overviewItem(
  fact: Pick<Fact, 'key' | 'label' | 'value'>,
): ItemLook {
  const value = fact.value.trim();
  const code = CODE_LABELS.has(sectionOf(fact.key));
  const label = code
    ? fact.label.trim().replace(/^`(.*)`$/s, '$1')
    : fact.label;
  return {label, ...(value ? {value} : {}), ...(code ? {mono: true} : {})};
}

/** The facts with one label, like the two databases of a stack. */
export interface LabelledFacts<T> {
  /** As its first fact has it. */
  label: string;
  facts: T[];
}

/**
 * Facts by label, whatever its case: a label is where its first fact was,
 * its facts in their own order.
 */
export function byLabel<T extends Pick<Fact, 'label'>>(
  facts: readonly T[],
): Array<LabelledFacts<T>> {
  const rows = new Map<string, LabelledFacts<T>>();
  for (const fact of facts) {
    const label = fact.label.trim();
    const row = rows.get(label.toLowerCase());
    if (row) row.facts.push(fact);
    else rows.set(label.toLowerCase(), {label, facts: [fact]});
  }
  return [...rows.values()];
}

export interface FieldNames {
  /** What the label's field is called, like `Rule`. */
  label: string;
  /** What the value's field is called, like `Why`. */
  value: string;
  labelMono?: boolean;
  valueMono?: boolean;
  /** Its section's + in words, like `Add person`. */
  add?: string;
}

/** What an overview editor calls a fact's label and value, by its section. */
export function fieldNamesOf(section: string): FieldNames {
  switch (section) {
    case 'rule':
      return {label: 'Name', value: 'The rule, and why'};
    case 'folder':
      return {label: 'Folder', value: 'What it is for', labelMono: true};
    case 'command':
      return {
        label: 'Command',
        value: 'What it does, and when',
        labelMono: true,
      };
    case 'people':
      return {label: 'Name', value: 'What they do', add: 'Add person'};
    default:
      return {label: 'Name', value: 'Value'};
  }
}

/**
 * What an overview editor says under its fields: for a rule, how to write
 * it; for anything else, when the agents read it.
 */
export function editorHint(section: string): string {
  return section === 'rule'
    ? 'A short name, 2–5 words; the rule and its why go below.'
    : 'Every agent here reads it from its next turn';
}

/** How the facts link reads: `All 23 facts`. */
export function allFactsLabel(count: number): string {
  return count === 1 ? 'The 1 fact' : `All ${count} facts`;
}

export interface FolderEntry {
  /** The fact's key, which names its node. */
  key: string;
  /** The folder's path, from the repo's root or whole. */
  path: string;
  /** What it is for. */
  note: string;
  labels: readonly string[];
}

/** A path with forward slashes, no `./` or slashes at its ends, and the repo's root taken off. */
function relative(path: string, root: string): string {
  const clean = (p: string) =>
    p
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\.\//, '')
      .replace(/^\/+|\/+$/g, '');
  const rooted = clean(root);
  const own = clean(path);
  return rooted !== '' &&
    own.toLowerCase().startsWith(`${rooted.toLowerCase()}/`)
    ? own.slice(rooted.length + 1)
    : own;
}

/** A file's name has an extension, like `schema.ts`; a folder's name ends with `/`. */
function shown(part: string, written: string): string {
  const last = part.split('/').pop() ?? part;
  const file = !/[\\/]\s*$/.test(written) && /^[^.].*\.[a-z0-9]+$/i.test(last);
  return file ? part : `${part}/`;
}

/**
 * The folder facts as a tree, in their order. Each sits under the nearest
 * other one its path is inside, named by the rest of its path, like
 * `src/api/routers/` under `apps/desktop`. One under no other sits under a
 * folder named by its path's first part, like `apps/`, made for it when no
 * fact is that folder. Paths inside the repo's root lose that root.
 */
export function folderTree(
  entries: readonly FolderEntry[],
  root = '',
): FileNode[] {
  const items = entries
    .map(entry => ({...entry, rel: relative(entry.path, root)}))
    .filter(entry => entry.rel !== '');
  type Node = {
    id: string;
    name: string;
    note?: string;
    labels?: readonly string[];
    children: Node[];
  };
  const nodes = new Map<string, Node>(
    items.map(item => [
      item.key,
      {
        id: item.key,
        name: '',
        ...(item.note.trim() ? {note: item.note.trim()} : {}),
        ...(item.labels.length > 0 && {labels: item.labels}),
        children: [],
      },
    ]),
  );
  const parentOf = (rel: string) =>
    items
      .filter(other => rel.startsWith(`${other.rel}/`))
      .sort((a, b) => b.rel.length - a.rel.length)[0];

  const roots: Node[] = [];
  const made = new Map<string, Node>();
  for (const item of items) {
    const node = nodes.get(item.key)!;
    const parent = parentOf(item.rel);
    if (parent) {
      node.name = shown(item.rel.slice(parent.rel.length + 1), item.path);
      nodes.get(parent.key)!.children.push(node);
      continue;
    }
    const slash = item.rel.indexOf('/');
    if (slash < 0) {
      node.name = shown(item.rel, item.path);
      roots.push(node);
      continue;
    }
    const top = item.rel.slice(0, slash);
    let folder = made.get(top);
    if (!folder) {
      // A key has no slash, so this id is no fact's.
      folder = {id: `${top}/`, name: `${top}/`, children: []};
      made.set(top, folder);
      roots.push(folder);
    }
    node.name = shown(item.rel.slice(slash + 1), item.path);
    folder.children.push(node);
  }

  // A name without a trailing slash is a file's, which takes a file's mark.
  const done = (node: Node): FileNode => {
    const {children, ...rest} = node;
    if (children.length > 0) return {...rest, children: children.map(done)};
    return rest.name.endsWith('/') ? rest : {...rest, file: true};
  };
  return roots.map(done);
}

/** Every node in the tree with nodes under it, so all of it shows open. */
export function openFolders(nodes: readonly FileNode[]): string[] {
  return nodes.flatMap(node =>
    node.children && node.children.length > 0
      ? [node.id, ...openFolders(node.children)]
      : [],
  );
}
