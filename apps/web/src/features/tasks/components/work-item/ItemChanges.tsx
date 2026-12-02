import {Link} from '@tanstack/react-router';
import {ChangesSection, TextAction} from '@tukod/ui';
import {useState} from 'react';
import type {BoardWorkItem, Task, Workflow} from '@/lib/api';
import {useReadOnly} from '../../hooks/read-only';
import {type FoldMemory, remembered} from '../../utils/changes/folds';
import {totalOf} from '../../utils/changes/patch';
import {listed, workingNames} from '../../utils/changes/views';
import {FileBlock} from '../changes/FileBlock';
import {useItemDiff} from '../changes/use-diffs';

export interface ItemChangesProps {
  task: Task;
  item: BoardWorkItem;
  board: Workflow;
}

/**
 * A work item's own changes on its page: the same file blocks as its row
 * on the task's Changes, the first open and the rest collapsed, following
 * its agents live, with the way to see them there. Nothing while it has
 * changed nothing.
 */
export function ItemChanges({task, item, board}: ItemChangesProps) {
  const files = useItemDiff(task.id, item);
  // Its page says when the task can only be read.
  const readOnly = useReadOnly();
  const [memory, setMemory] = useState<Record<string, FoldMemory>>({});
  if (files === null || files.length === 0) return null;
  const names = workingNames(item, board.agents);
  return (
    <ChangesSection
      {...totalOf(files)}
      live={
        names.length > 0
          ? `updating as ${listed(names)} ${names.length === 1 ? 'works' : 'work'}`
          : undefined
      }
      action={
        <TextAction
          kind="link"
          className="text-small"
          render={
            <Link
              to="/projects/$projectId/tasks/$taskId/changes"
              params={{projectId: task.projectId, taskId: task.id}}
              search={{item: item.number}}
            />
          }
        >
          See in Changes
        </TextAction>
      }
    >
      {files.map((file, at) => (
        <FileBlock
          key={file.path}
          taskId={task.id}
          file={file}
          number={item.number}
          readOnly={readOnly}
          memory={memory[file.path]}
          onRemember={change =>
            setMemory(old => ({
              ...old,
              [file.path]: remembered(old[file.path], file.fingerprint, change),
            }))
          }
          openAtFirst={at === 0}
        />
      ))}
    </ChangesSection>
  );
}
