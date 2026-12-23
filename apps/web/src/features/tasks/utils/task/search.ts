// What a search looks in of a task's activity, in the order its page draws it.
import type {Question} from '@/lib/api';
import type {SearchPart} from '@/utils/search/matches';
import {answersText, linePart, partsOfFeed} from '@/utils/session-feed/search';
import type {ActivityEntry, StoryEvent} from './activity';
import {type AsksNow, stretchOf} from './asks';
import {waitingPart} from './questions';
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
  now: AsksNow,
): SearchPart[] {
  switch (entry.kind) {
    case 'said':
      if (entry.answers) return linePart(entry.id, answersText(entry.answers));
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
      return partsOfFeed(stretchOf(entry, now), words);
  }
}

/** What a question that waits over the thread asks, and the options it has. */
export function partsOfQuestion(question: Question): SearchPart[] {
  return linePart(
    waitingPart(question),
    question.text,
    question.options
      .flatMap(({label, description}) => [label, description ?? []].flat())
      .join('\n'),
  );
}

/** Everything there is to find in the steps, from the top. */
export function partsOfSteps(
  steps: readonly Step[],
  words: (markdown: string) => string,
  now: AsksNow,
): SearchPart[] {
  return steps.flatMap(step =>
    step.entries.flatMap(entry => partsOfEntry(entry, words, now)),
  );
}
