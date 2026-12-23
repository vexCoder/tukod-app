// What a search looks in of a feed: every word it is drawn with, also those
// in folds no one opened. Each part has the id its line or message is drawn
// with, and what that opens to is a part of its own.
import {detailOf} from '@tukod/ui';
import type {SearchPart} from '@/utils/search/matches';
import type {ActivityItem, FeedItem, NoteShows, ToldAnswer} from './feed';
import {type ActivityLine, linesOf, shownFeed} from './runs';

/** Reads Markdown as it is drawn, without its marks. */
type Words = (markdown: string) => string;

const lines = (...pieces: Array<string | null | undefined>) =>
  pieces.filter(Boolean).join('\n');

/** A line, and what it opens to if anything. */
export function linePart(
  id: string,
  text: string,
  detail = '',
  inside: readonly string[] = [],
): SearchPart[] {
  return [
    {id, text, inside},
    ...(detail === ''
      ? []
      : [{id: detailOf(id), text: detail, inside: [...inside, id]}]),
  ];
}

/** What a message that told answers shows of them. */
export function answersText(answers: readonly ToldAnswer[]): string {
  return lines(
    ...answers.flatMap(({question, answer, was}) => [
      question,
      was,
      answer ?? 'Skipped for now',
    ]),
  );
}

/** What a board's note says beyond its words. */
function noteText(shows: NoteShows, text: string): string {
  switch (shows.kind) {
    case 'move':
      return lines(shows.from.name, shows.to.name, text);
    case 'check':
      return shows.command;
    case 'answered':
      return lines(`Q${shows.number} answered →`, shows.answer);
    case 'asked':
      return shows.answer === null
        ? text
        : lines('Asked', `Q${shows.number}`, shows.question, shows.answer);
    case 'marked':
      return lines(text, shows.note);
  }
}

function partsOfLine(
  line: ActivityLine,
  words: Words,
  inside: readonly string[],
): SearchPart[] {
  const {id} = line;
  const part = (text: string, detail?: string) =>
    linePart(id, text, detail, inside);
  switch (line.kind) {
    case 'fold':
      return [
        ...part(line.summary),
        ...line.lines.flatMap(l => partsOfLine(l, words, [...inside, id])),
      ];
    case 'run':
      return [
        ...part(headOf(line, line.calls[0]?.command)),
        ...line.calls.flatMap(l => partsOfLine(l, words, [...inside, id])),
      ];
    case 'asked':
      return [
        ...part(`Asked ${line.questions.length} questions`),
        ...line.questions.flatMap(l => partsOfLine(l, words, [...inside, id])),
      ];
    case 'tool':
      return part(
        headOf(line, line.command),
        line.command === undefined
          ? words(line.output)
          : lines(line.command, line.output),
      );
    case 'thought':
      return part('', line.text);
    case 'plan':
      return part('', lines(...line.steps.map(step => step.text)));
    case 'permission':
      return part(line.title);
    case 'failed':
      return part(line.message);
    case 'note':
      return part(
        line.shows ? noteText(line.shows, line.text) : line.text,
        line.shows?.kind === 'check' ? line.shows.output : undefined,
      );
    case 'end':
      // Only a stopped one shows.
      return part(line.interrupted ? 'You interrupted' : 'Stopped');
  }
}

/** What a call's line says; a command it shows a piece of is all in what it opens to. */
function headOf(
  {
    says,
    verb,
    target,
  }: Pick<ActivityItem & {kind: 'tool'}, 'says' | 'verb' | 'target'>,
  command: string | undefined,
): string {
  return lines(says ?? verb, command === undefined ? target : undefined);
}

/** Everything there is to find in a feed, in the order it is drawn in. */
export function partsOfFeed(
  items: readonly FeedItem[],
  words: Words,
): SearchPart[] {
  return shownFeed(items).flatMap(item => {
    switch (item.kind) {
      case 'you':
        return linePart(
          item.id,
          item.answers ? answersText(item.answers) : item.text,
        );
      case 'thinking':
        return linePart(item.id, item.text);
      case 'board':
      case 'agent':
        return linePart(item.id, words(item.text));
      case 'activity':
        return linesOf(item.items).flatMap(line =>
          partsOfLine(line, words, []),
        );
    }
  });
}
