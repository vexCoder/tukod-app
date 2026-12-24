import {Link} from '@tanstack/react-router';
import {Property, SideWorkItem, TextAction} from '@tukod/ui';
import {useState} from 'react';
import type {BoardTask} from '@/lib/api';
import {useMilestones, useWorkItems} from '../../api/plan';
import {
  besideItems,
  groupByMilestone,
  workMeta,
} from '../../utils/task/milestones';

/**
 * The task's work items beside its page under their milestones, a line each
 * that opens it, so where
 * its work is stays in view as the page scrolls. Of a lot of them, the one
 * being done and those after it, until the rest is opened.
 */
export function SideWorkItems({
  task,
}: {
  task: Pick<BoardTask, 'id' | 'projectId'>;
}) {
  const {data: items} = useWorkItems(task.id);
  const {data: milestones} = useMilestones(task.id);
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const {shown, more} = besideItems(items);
  const groups = groupByMilestone(milestones, all ? items : shown).filter(
    group => group.items.length > 0,
  );
  return (
    <Property label="Work items" count={workMeta(items)}>
      <div className="flex flex-col gap-14">
        {groups.map(({milestone, items: its}) => (
          <div key={milestone?.id ?? 'none'} className="flex flex-col gap-10">
            {milestone && (
              <span className="text-small font-semibold text-muted">
                {milestone.title}
              </span>
            )}
            <ul className="flex flex-col gap-10">
              {its.map(item => (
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
          </div>
        ))}
      </div>
      {more > 0 && !all && (
        <TextAction kind="link" onClick={() => setAll(true)}>
          {more} more
        </TextAction>
      )}
    </Property>
  );
}
