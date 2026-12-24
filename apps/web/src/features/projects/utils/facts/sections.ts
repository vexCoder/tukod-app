// A project's facts by section. A fact's section is its key up to the first
// dot: `rule.no-xero` is a rule, `glance.language` is part of its stack.
import {
  Folder,
  Info,
  Layers,
  List,
  type LucideIcon,
  Rocket,
  ScrollText,
  Terminal,
  User,
} from 'lucide-react';
import type {Fact} from '@/lib/api';

/** Which section a fact is in: its key, up to the first dot. */
export function sectionOf(key: string): string {
  return key.split('.')[0] ?? key;
}

export interface Section {
  /** Its keys' first part, like `rule`. */
  id: string;
  /** What it shows as, like `Rules`. */
  title: string;
  icon: LucideIcon;
}

/** The sections tukod knows, in the order they show. */
const KNOWN: readonly Section[] = [
  {id: 'project', title: 'About', icon: Info},
  {id: 'glance', title: 'Stack', icon: Layers},
  {id: 'rule', title: 'Rules', icon: ScrollText},
  {id: 'folder', title: 'Folders', icon: Folder},
  {id: 'command', title: 'Commands', icon: Terminal},
  {id: 'people', title: 'People', icon: User},
];

/** The icons of sections a chat may make up; any other has a plain one. */
const OTHER_ICONS: Readonly<Record<string, LucideIcon>> = {deploy: Rocket};

/** A section by its id: a known one's title and icon, or its id in words. */
export function sectionNamed(id: string): Section {
  const known = KNOWN.find(section => section.id === id);
  if (known) return known;
  const words = id.replace(/-/g, ' ');
  return {
    id,
    title: words.charAt(0).toUpperCase() + words.slice(1),
    icon: OTHER_ICONS[id] ?? List,
  };
}

export interface FactGroup {
  section: Section;
  facts: Fact[];
}

/**
 * Facts by section: the known sections in their order, then the others in
 * the order each first appears. Facts keep their order within a section.
 */
export function groupFacts(facts: readonly Fact[]): FactGroup[] {
  const bySection = new Map<string, Fact[]>();
  for (const fact of facts) {
    const id = sectionOf(fact.key);
    bySection.set(id, [...(bySection.get(id) ?? []), fact]);
  }
  const known = KNOWN.filter(section => bySection.has(section.id));
  const others = [...bySection.keys()]
    .filter(id => !KNOWN.some(section => section.id === id))
    .map(sectionNamed);
  return [...known, ...others].map(section => ({
    section,
    facts: bySection.get(section.id) ?? [],
  }));
}

/**
 * The sections a fact can be added to from the Facts list, each with its
 * add row's words, in the sections' order.
 */
const ADDABLE: ReadonlyArray<{id: string; add: string}> = [
  {id: 'glance', add: 'Add to the stack'},
  {id: 'rule', add: 'Add rule'},
  {id: 'command', add: 'Add command'},
  {id: 'people', add: 'Add person'},
];

export interface ListedGroup extends FactGroup {
  /** Its add row's words, like `Add rule`, if a fact can be added to it. */
  add?: string;
}

/**
 * The Facts list's groups: the facts by section, as groupFacts has them,
 * with every section a fact can be added to there too, empty or not, each
 * with its add row's words.
 */
export function listedGroups(facts: readonly Fact[]): ListedGroup[] {
  const groups = groupFacts(facts);
  const has = (id: string) => groups.some(group => group.section.id === id);
  const missing = ADDABLE.filter(({id}) => !has(id)).map(({id}) => ({
    section: sectionNamed(id),
    facts: [],
  }));
  const rank = (id: string) => {
    const known = KNOWN.findIndex(section => section.id === id);
    return known === -1 ? KNOWN.length : known;
  };
  return [...groups, ...missing]
    .map((group, at) => ({group, at}))
    .sort(
      (a, b) =>
        rank(a.group.section.id) - rank(b.group.section.id) || a.at - b.at,
    )
    .map(({group}) => {
      const add = ADDABLE.find(({id}) => id === group.section.id)?.add;
      return add === undefined ? group : {...group, add};
    });
}

/** Words as a key's part: lower-case words and digits joined by hyphens. */
export function slugOf(words: string): string {
  return words
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 48)
    .replace(/^-+|-+$/g, '');
}

/**
 * The key for a new fact in a section, made from its label, like
 * `rule.never-call-xero`; with a number after it if another fact has it.
 */
export function newFactKey(
  section: string,
  label: string,
  taken: readonly string[],
): string {
  const base = `${section}.${slugOf(label) || 'fact'}`;
  if (!taken.includes(base)) return base;
  for (let n = 2; ; n += 1) {
    const key = `${base}-${n}`;
    if (!taken.includes(key)) return key;
  }
}

/** Which of a fact editor's fields a refusal is about, by its words. */
export function refusedField(message: string): 'key' | 'label' | null {
  if (/fact key/i.test(message)) return 'key';
  if (/fact needs a name/i.test(message)) return 'label';
  return null;
}
