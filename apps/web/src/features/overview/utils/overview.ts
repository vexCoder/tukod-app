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
import {sectionNamed, sectionOf} from '@/features/facts/utils/sections';
import type {Fact} from '@/lib/api';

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
    return STACK_ICONS[fact.key.split('.')[1] ?? ''] ?? Layers;
  }
  return sectionNamed(section).icon;
}

export interface ItemLook {
  label: string;
  /** The label is code, like a command. */
  mono?: boolean;
  /** A few faint words beside it. */
  note?: string;
  /** More of it, under it, like a rule's why. */
  description?: string;
}

/**
 * How a fact reads as an overview item. A rule is its words with its why
 * under them; in the stack and the commands the value comes first, like
 * `pnpm build`, with the label after it; anything else is its label, then
 * its value.
 */
export function overviewItem(
  fact: Pick<Fact, 'key' | 'label' | 'value'>,
): ItemLook {
  const section = sectionOf(fact.key);
  const value = fact.value.trim();
  return section === 'rule'
    ? {label: fact.label, ...(value ? {description: value} : {})}
    : value && (section === 'glance' || section === 'command')
      ? {
          label: value,
          note: fact.label,
          ...(section === 'command' ? {mono: true} : {}),
        }
      : {label: fact.label, ...(value ? {note: value} : {})};
}

export interface FieldNames {
  /** What the label's field is called, like `Rule`. */
  label: string;
  /** What the value's field is called, like `Why`. */
  value: string;
  labelMono?: boolean;
  valueMono?: boolean;
}

/** What an overview editor calls a fact's label and value, by its section. */
export function fieldNamesOf(section: string): FieldNames {
  switch (section) {
    case 'rule':
      return {label: 'Rule', value: 'Why'};
    case 'folder':
      return {label: 'Folder', value: 'What it is for', labelMono: true};
    case 'command':
      return {label: 'Label', value: 'Command', valueMono: true};
    default:
      return {label: 'Label', value: 'Value'};
  }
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
  tags: readonly string[];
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
    tags?: readonly string[];
    children: Node[];
  };
  const nodes = new Map<string, Node>(
    items.map(item => [
      item.key,
      {
        id: item.key,
        name: '',
        ...(item.note.trim() ? {note: item.note.trim()} : {}),
        ...(item.tags.length > 0 && {tags: item.tags}),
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
