// What a project's tags are on: its facts and the work items of its tasks.
import type {Fact, Tag} from '@/lib/api';

/** By name, ignoring case, as the backend lists them. */
export function byName<T extends Pick<Tag, 'name'>>(tags: readonly T[]): T[] {
  return [...tags].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, {sensitivity: 'base'}),
  );
}

export interface TagUse {
  /** The facts it is on, in their order. */
  facts: Fact[];
  /** How many work items it is on. */
  workItems: number;
}

/** What the tag is on. */
export function usageOf(
  tagId: string,
  facts: readonly Fact[],
  workItems: ReadonlyArray<{tagIds: readonly string[]}>,
): TagUse {
  return {
    facts: facts.filter(fact => fact.tagIds.includes(tagId)),
    workItems: workItems.filter(item => item.tagIds.includes(tagId)).length,
  };
}

/** A fact or work item with the tag taken off; the same one when it had none. */
export function withoutTag<T extends {tagIds: string[]}>(
  item: T,
  tagId: string,
): T {
  return item.tagIds.includes(tagId)
    ? {...item, tagIds: item.tagIds.filter(id => id !== tagId)}
    : item;
}

/** A tag's line: the facts it is on, by their labels. */
export function tagLine(use: TagUse): string {
  return use.facts.map(fact => fact.label).join(' · ');
}

/** `1 fact`, `2 facts`. */
function counted(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** What the tag is on, in words: `2 facts and 1 work item`. */
function onWhat({facts, workItems}: {facts: number; workItems: number}) {
  return [
    facts > 0 && counted(facts, 'fact', 'facts'),
    workItems > 0 && counted(workItems, 'work item', 'work items'),
  ].filter(part => part !== false);
}

/** What renaming says before it is done: what keeps the tag. */
export function renameHint(counts: {facts: number; workItems: number}): string {
  const parts = onWhat(counts);
  if (parts.length === 0) return 'Nothing has it yet';
  const one = parts.length === 1 && counts.facts + counts.workItems === 1;
  return `Its ${parts.join(' and ')} ${one ? 'keeps' : 'keep'} it, under the new name`;
}

/** What removing a tag that is on something does, asked first. `null` when it is on nothing. */
export function removeNote(counts: {
  facts: number;
  workItems: number;
}): string | null {
  const parts = onWhat(counts);
  return parts.length === 0 ? null : `It comes off its ${parts.join(' and ')}.`;
}
