// What is tagged in a text after a `#`: a task by its key, like #TUK-9, a part
// of the task the text is in, like #S1, or one of another's, like #TUK-9-S1.

/** A task's key as the backend reads it; a place, question, goal, work item, milestone or code comment by its number; or both. */
const TAG =
  /(?<![\p{L}\p{N}#/])#([a-z][a-z0-9]*-[1-9][0-9]*(?:-[sqgwmc][1-9][0-9]*)?|[sqgwmc][1-9][0-9]*)(?![\p{L}\p{N}])/giu;

/** What a tag names: a task, a part of one, or a part of the task it is in. */
export function namedBy(tag: string): {task?: string; part?: string} {
  const [, task, part] = /^(?:(.+-\d+)-)?([SQGWMC]\d+)$/.exec(tag) ?? [];
  if (part === undefined) return {task: tag};
  return {...(task !== undefined && {task}), part};
}

/** A part of a text: plain words, or what a tag there names. */
export type TextPart = {text: string} | {tag: string; text: string};

/** The text cut at each tag in it, in order. */
export function splitTags(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let from = 0;
  for (const match of text.matchAll(TAG)) {
    if (match.index > from) parts.push({text: text.slice(from, match.index)});
    parts.push({tag: match[1]!.toUpperCase(), text: match[0]});
    from = match.index + match[0].length;
  }
  if (from < text.length) parts.push({text: text.slice(from)});
  return parts;
}
