import {Link} from '@tanstack/react-router';
import {OverviewSection, TestCaseRow, WorkItemTag} from '@tukod/ui';
import type {Task} from '@/lib/api';
import {useTaskTestCases} from '../../api/plan';

/**
 * Every test case of the task, in its work items' order, each with the work
 * item it is for: what it checks, opening to what should happen and what its
 * agent said. Nothing while there are none.
 */
export function TaskTestCases({task}: {task: Pick<Task, 'id' | 'projectId'>}) {
  const tests = useTaskTestCases(task.id);
  if (tests.length === 0) return null;
  const passed = tests.filter(({test}) => test.status === 'passed').length;
  return (
    <OverviewSection
      title="Test cases"
      count={`${passed} of ${tests.length} passed`}
    >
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
    </OverviewSection>
  );
}
