import {Link} from '@tanstack/react-router';
import {Property, SideWorkItem, TextAction} from '@tukod/ui';
import {useState} from 'react';
import type {BoardTask} from '@/lib/api';
import {useWorkItems} from '../../api/plan';
import {besideItems, workMeta} from '../../utils/task/milestones';

/**
 * The task's work items beside its page, a line each that opens it, so where
 * its work is stays in view as the page scrolls. Of a lot of them, the one
 * being done and those after it, until the rest is opened.
 */
export function SideWorkItems({
  task,
}: {
  task: Pick<BoardTask, 'id' | 'projectId'>;
}) {
  const {data: items} = useWorkItems(task.id);
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const {shown, more} = besideItems(items);
  const listed = all ? [...items].sort((a, b) => a.number - b.number) : shown;
  return (
    <Property label="Work items" count={workMeta(items)}>
      <ul className="flex flex-col gap-10">
        {listed.map(item => (
          <li key={item.id}>
            <SideWorkItem
              number={item.number}
              title={item.title}
              status={item.status}
              render={
                <Link
                  to="/projects/$projectId/tasks/$taskId/items/$number"
                  params={{
                    projectId: task.projectId,
                    taskId: task.id,
                    number: item.number,
                  }}
                />
              }
            />
          </li>
        ))}
      </ul>
      {more > 0 && !all && (
        <TextAction kind="link" onClick={() => setAll(true)}>
          {more} more
        </TextAction>
      )}
    </Property>
  );
}
