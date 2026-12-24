// What a search looks in of a task's activity, in the order its page draws it.
import type {Question} from '@/lib/api';
import type {SearchPart} from '@/utils/search/matches';
import {
  answersText,
  askedText,
  linePart,
  partsOfLine,
  partsOfSaid,
} from '@/utils/session-feed/search';
import type {StoryEvent} from './activity';
import {waitingPart} from './questions';
import type {Row} from './rows';

/** What a story event's line says, each piece on a line of its own. */
function storyText(event: StoryEvent): string[] {
  switch (event.type) {
    case 'moved':
      return [`${event.by} moved it`, event.from?.name ?? '', event.to.name];
    case 'refused':
      return [`Move to ${event.to} refused`, event.message];
    case 'stuck':
      return [`${event.agent} stopped`, event.message];
    case 'loop':
      return [
        `${event.agent} stopped`,
        `went round ${event.rounds} times on its own`,
      ];
    case 'paused':
      return [event.message];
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

function partsOfRow(
  {id, of}: Row,
  words: (markdown: string) => string,
  answering: Question | undefined,
): SearchPart[] {
  switch (of.kind) {
    case 'said':
      if (of.answers) return linePart(id, answersText(of.answers));
      return linePart(id, of.mine ? of.text : words(of.text));
    case 'sent':
      // Its line starts what it opens to, so that is found there.
      return linePart(id, `Workflow → ${of.to}`, words(of.text));
    case 'event':
      return linePart(
        id,
        storyText(of.event).join('\n'),
        of.event.type === 'item_finished' ? words(of.event.outcome) : undefined,
      );
    case 'message':
    case 'thinking':
      return partsOfSaid(of.item, words);
    case 'line':
      return partsOfLine(of.line, words);
    case 'open': {
      const {number, text} = of.question;
      return of.question.id === answering?.id
        ? partsOfQuestion(of.question)
        : linePart(id, askedText({number, question: text, answer: null}));
    }
  }
}

/** What a question that is up to answer asks, and the options it has. */
export function partsOfQuestion(question: Question): SearchPart[] {
  return linePart(
    waitingPart(question),
    question.text,
    question.options
      .flatMap(({label, description}) => [label, description ?? []].flat())
      .join('\n'),
  );
}

/** Everything there is to find in the rows, from the top. */
export function partsOfRows(
  rows: readonly Row[],
  words: (markdown: string) => string,
  /** The question open to answer in its row, if one is. */
  answering?: Question,
): SearchPart[] {
  return rows.flatMap(row => partsOfRow(row, words, answering));
}
