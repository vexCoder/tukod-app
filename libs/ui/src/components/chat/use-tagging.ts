import type {RefObject} from 'react';
import {useTaskMentions} from '../marks/TaskTags';
import {type Naming, useNaming} from './use-naming';

/** Tagging tasks in a field with a `#`: the list opens under it. */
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
  const tasks = useTaskMentions();
  return useNaming({
    field: area,
    value,
    onValueChange,
    lists: [{sign: '#', label: 'Tasks to tag', of: off ? [] : tasks}],
    deckClassName: 'absolute top-[calc(100%+4px)] left-0',
  });
}
