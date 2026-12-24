import type {RefObject} from 'react';
import {useTaskMentions} from '../marks/TaskTags';
import {type Naming, useNaming} from './use-naming';

/**
 * Tagging tasks in a field with a `#`: the list opens under it. In an area
 * that scrolls it `floats`, so that it isn't cut off: over the page, by the
 * field named `--tagging`.
 */
export function useTagging({
  area,
  value,
  onValueChange,
  off = false,
  floats = false,
}: {
  area: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onValueChange: (value: string) => void;
  off?: boolean;
  floats?: boolean;
}): Naming {
  const tasks = useTaskMentions();
  return useNaming({
    field: area,
    value,
    onValueChange,
    lists: [{sign: '#', label: 'Tasks to tag', of: off ? [] : tasks}],
    deckClassName: floats
      ? 'fixed my-4 [position-anchor:--tagging] [position-area:bottom_span-right] [position-try-fallbacks:flip-inline,flip-block,flip-block_flip-inline]'
      : 'absolute top-[calc(100%+4px)] left-0',
  });
}
