import type {RefObject} from 'react';
import {useTagMentions} from '../marks/TaskTags';
import {type Naming, useNaming} from './use-naming';

/** Tagging tasks and their parts in a field with a `#`: the list opens under it. */
export function useTagging({
  area,
  value,
  onValueChange,
  off = false,
}: {
  area: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onValueChange: (value: string) => void;
  off?: boolean;
}): Naming {
  const tasks = useTagMentions();
  return useNaming({
    field: area,
    value,
    onValueChange,
    lists: [{sign: '#', label: 'What to tag', of: off ? [] : tasks}],
    deckClassName: 'absolute top-[calc(100%+4px)] left-0',
  });
}
