import {Link} from '@tanstack/react-router';
import {TestCaseRow, WorkItemTag} from '@tukod/ui';
import type {Task} from '@/lib/api';
import {useTaskTestCases} from '../../api/plan';
import {NothingYet, PlanSection} from './parts';

/**
 * Every test case of the task, in its work items' order, each with the work
 * item it is for: what it checks, opening to what should happen and what its
 * agent said.
 */
export function TaskTestCases({task}: {task: Pick<Task, 'id' | 'projectId'>}) {
  const tests = useTaskTestCases(task.id);
  return (
    <PlanSection title="Test cases">
      {tests.length === 0 && (
        <NothingYet>
          None yet. They are added to a work item, on its page.
        </NothingYet>
      )}
      <ul className="flex flex-col">
        {tests.map(({item, test}) => (
          <li key={test.id}>
            <TestCaseRow
              number={test.number}
              text={test.text}
              expected={test.expected}
              note={test.note}
              status={test.status}
              opens
              tag={
                <WorkItemTag
                  number={item}
                  render={
                    <Link
                      to="/projects/$projectId/tasks/$taskId/items/$number"
                      params={{
                        projectId: task.projectId,
                        taskId: task.id,
                        number: item,
                      }}
                    />
                  }
                />
              }
            />
          </li>
        ))}
      </ul>
    </PlanSection>
  );
}
