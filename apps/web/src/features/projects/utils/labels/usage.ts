// What a project's labels are on: its facts and the work items of its tasks.
import type {Fact, Label} from '@/lib/api';

/** By name, ignoring case, as the backend lists them. */
export function byName<T extends Pick<Label, 'name'>>(
  labels: readonly T[],
): T[] {
  return [...labels].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, {sensitivity: 'base'}),
  );
}

export interface LabelUse {
  /** The facts it is on, in their order. */
  facts: Fact[];
  /** How many work items it is on. */
  workItems: number;
}

/** What the label is on. */
export function usageOf(
  labelId: string,
  facts: readonly Fact[],
  workItems: ReadonlyArray<{labelIds: readonly string[]}>,
): LabelUse {
  return {
    facts: facts.filter(fact => fact.labelIds.includes(labelId)),
    workItems: workItems.filter(item => item.labelIds.includes(labelId)).length,
  };
}

/** A fact or work item with the label taken off; the same one when it had none. */
export function withoutLabel<T extends {labelIds: string[]}>(
  item: T,
  labelId: string,
): T {
  return item.labelIds.includes(labelId)
    ? {...item, labelIds: item.labelIds.filter(id => id !== labelId)}
    : item;
}

/** A label's line: the facts it is on, by what each is called. */
export function labelLine(use: LabelUse): string {
  return use.facts.map(fact => fact.label).join(' · ');
}

/** `1 fact`, `2 facts`. */
function counted(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** What the label is on, in words: `2 facts and 1 work item`. */
function onWhat({facts, workItems}: {facts: number; workItems: number}) {
  return [
    facts > 0 && counted(facts, 'fact', 'facts'),
    workItems > 0 && counted(workItems, 'work item', 'work items'),
  ].filter(part => part !== false);
}

/** What renaming says before it is done: what keeps the label. */
export function renameHint(counts: {facts: number; workItems: number}): string {
  const parts = onWhat(counts);
  if (parts.length === 0) return 'Nothing has it yet';
  const one = parts.length === 1 && counts.facts + counts.workItems === 1;
  return `Its ${parts.join(' and ')} ${one ? 'keeps' : 'keep'} it, under the new name`;
}

/** What removing a label that is on something does, asked first. `null` when it is on nothing. */
export function removeNote(counts: {
  facts: number;
  workItems: number;
}): string | null {
  const parts = onWhat(counts);
  return parts.length === 0 ? null : `It comes off its ${parts.join(' and ')}.`;
}
