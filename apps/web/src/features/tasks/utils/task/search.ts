// What a search looks in of a task's activity, in the order its page draws it.
import type {SearchPart} from '@/utils/search/matches';
import {linePart, partsOfFeed} from '@/utils/session-feed/search';
import type {ActivityEntry, StoryEvent} from './activity';
import {stretchOf} from './asks';
import type {Step} from './steps';

/** What a story event's line says, each piece on a line of its own. */
function storyText(event: StoryEvent): string[] {
  switch (event.type) {
    case 'moved':
      return [`${event.by} moved it`, event.from?.name ?? '', event.to.name];
    case 'refused':
      return [`Move to ${event.to} refused: ${event.message}`];
    case 'stuck':
      return [`${event.agent} failed: ${event.message}`];
    case 'loop':
      return [`Stopped after ${event.rounds} rounds`];
    case 'cleared':
      return [
        `Workflow ended ${event.agent}'s conversation`,
        'the next message to it starts a new one',
      ];
    case 'item_started':
      return [`${event.agent} started`, `W${event.number}`, event.title];
    case 'item_finished':
      return ['Done with', `W${event.number}`, event.title];
    case 'note':
      return [event.text];
  }
}

function partsOfEntry(
  entry: ActivityEntry,
  words: (markdown: string) => string,
  readOnly: boolean,
): SearchPart[] {
  switch (entry.kind) {
    case 'said':
      return linePart(entry.id, entry.mine ? entry.text : words(entry.text));
    case 'sent':
      // Its line starts what it opens to, so that is found there.
      return linePart(entry.id, `Workflow → ${entry.to}`, words(entry.text));
    case 'event':
      return linePart(
        entry.id,
        storyText(entry.event).join('\n'),
        entry.event.type === 'item_finished'
          ? words(entry.event.outcome)
          : undefined,
      );
    case 'agent':
      return partsOfFeed(stretchOf(entry, readOnly), words);
  }
}

/** Everything there is to find in the steps, from the top. */
export function partsOfSteps(
  steps: readonly Step[],
  words: (markdown: string) => string,
  readOnly: boolean,
): SearchPart[] {
  return steps.flatMap(step =>
    step.entries.flatMap(entry => partsOfEntry(entry, words, readOnly)),
  );
}
