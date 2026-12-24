// What a search looks in of a feed: every word it is drawn with, also those
// in folds no one opened. Each part has the id its line or message is drawn
// with, and what that opens to is a part of its own.
import {detailOf} from '@tukod/ui';
import type {SearchPart} from '@/utils/search/matches';
import {type CallWords, wordsText} from './call-words';
import type {CallOpens, FeedItem, NoteShows, ToldAnswer} from './feed';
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

/** What the line of a question asked says, with its answer once it has one. */
export function askedText({
  number,
  question,
  answer,
}: {
  number: number;
  question: string;
  answer: string | null;
}): string {
  return lines('Asked', `Q${number}`, question, answer);
}

/** What a board's note says beyond its words. */
function noteText(shows: NoteShows, text: string): string {
  switch (shows.kind) {
    case 'move':
      return lines(shows.from.name, shows.to.name, text);
    case 'check':
      return shows.command;
    case 'asked':
      return askedText(shows);
    case 'marked':
      return lines(text, shows.note);
  }
}

/** A line of an activity and what is in it, in the order it is drawn in. */
export function partsOfLine(
  line: ActivityLine,
  words: Words,
  inside: readonly string[] = [],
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
        ...part(headOf(line, line.calls[0]?.opens)),
        ...line.calls.flatMap(l => partsOfLine(l, words, [...inside, id])),
      ];
    case 'asked':
      return [
        ...part(`Asked ${line.questions.length} questions`),
        ...line.questions.flatMap(l => partsOfLine(l, words, [...inside, id])),
      ];
    case 'tool':
      return part(
        headOf(line, line.opens),
        line.opens && openedText(line.opens, words),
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
const headOf = (
  {says, words}: {says?: string; words: CallWords},
  opens: CallOpens | undefined,
): string =>
  says ?? (opens?.kind === 'command' ? words.verb : wordsText(words));

/** What a call opens to, as it is drawn. */
function openedText(opens: CallOpens, words: Words): string {
  switch (opens.kind) {
    case 'command':
      return lines(opens.command, opens.output);
    case 'changes':
      return lines(
        ...opens.files.flatMap(({path, lines: changed}) => [
          path,
          ...changed.map(line => line?.text),
        ]),
      );
    case 'file':
      return lines(opens.path, opens.text);
    case 'markdown':
      return words(opens.text);
    case 'json':
    case 'plain':
      return opens.text;
  }
}

/** What was said, or is being thought. */
export function partsOfSaid(
  item: Exclude<FeedItem, {kind: 'activity'}>,
  words: Words,
): SearchPart[] {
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
  }
}

/** Everything there is to find in a feed, in the order it is drawn in. */
export function partsOfFeed(
  items: readonly FeedItem[],
  words: Words,
): SearchPart[] {
  return shownFeed(items).flatMap(item =>
    item.kind === 'activity'
      ? linesOf(item.items).flatMap(line => partsOfLine(line, words))
      : partsOfSaid(item, words),
  );
}
