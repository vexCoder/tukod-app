// Tasks and their parts tagged in Markdown, like #TUK-9 and #S1.
import {splitTags} from '../../utils/task-tag';
import type {MarkNode} from './callouts';

/** A remark plugin that finds tags: each becomes a span that says whose it is. Not in code. */
export function remarkTaskTags(): (tree: MarkNode) => void {
  return function visit(node) {
    // A tag in a link's words goes where the link does.
    if (node.type === 'link') return;
    node.children = node.children?.flatMap((child): MarkNode | MarkNode[] => {
      if (child.type !== 'text' || child.value === undefined) {
        visit(child);
        return child;
      }
      return splitTags(child.value).map(part =>
        'tag' in part
          ? {
              type: 'emphasis',
              children: [{type: 'text', value: part.text}],
              data: {hName: 'span', hProperties: {dataTask: part.tag}},
            }
          : {type: 'text', value: part.text},
      );
    });
  };
}
