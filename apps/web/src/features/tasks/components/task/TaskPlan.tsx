import {useNavigate, useSearch} from '@tanstack/react-router';
import {PageTabs, ScopeTable} from '@tukod/ui';
import {useState} from 'react';
import type {BoardTask, Question, Task, WorkflowAgent} from '@/lib/api';
import {
  useGoals,
  useQuestions,
  useTaskTestCases,
  useWorkItems,
} from '../../api/plan';
import {firstTab, planTabs, tabOf} from '../../utils/task/tabs';
import {Goals} from './Goals';
import {Milestones} from './Milestones';
import {NothingYet, PlanSection} from './parts';
import {Questions} from './Questions';
import {TaskTestCases} from './TaskTestCases';

/**
 * The task's plan, a part at a time: every place it changes, its questions,
 * goals, test cases and work items. It opens on its questions while one
 * waits on the person, else on its scope. The one picked is kept in the
 * page's address, so going back to the page opens it again.
 */
export function TaskPlan({
  task,
  onBoard,
  agents,
  onGoTo,
}: {
  task: Task;
  onBoard: BoardTask;
  /** Its board's named agents, to say whose question waits. */
  agents: ReadonlyArray<Pick<WorkflowAgent, 'id' | 'name'>>;
  /** Goes to where a question an agent stopped at is answered. */
  onGoTo: (question: Question) => void;
}) {
  const {data: questions} = useQuestions(task.id);
  const {data: goals} = useGoals(task.id);
  const {data: items} = useWorkItems(task.id);
  const tests = useTaskTestCases(task.id).map(({test}) => test);
  const navigate = useNavigate();
  const search = useSearch({strict: false});
  // Which one it opened on stays, as the last question is answered.
  const [first] = useState(() => firstTab(questions));
  const tab = tabOf(search.tab) ?? first;
  return (
    <PageTabs
      label="The plan"
      tabs={planTabs({scope: task.scope, questions, goals, tests, items})}
      value={tab}
      onValueChange={next =>
        void navigate({
          to: '/projects/$projectId/tasks/$taskId',
          params: {projectId: task.projectId, taskId: task.id},
          search: {tab: next},
          replace: true,
          resetScroll: false,
        })
      }
    >
      {tab === 'scope' && <Scope task={task} />}
      {tab === 'questions' && (
        <Questions
          task={task}
          sessions={onBoard.sessions}
          agents={agents}
          onGoTo={onGoTo}
        />
      )}
      {tab === 'goals' && <Goals taskId={task.id} />}
      {tab === 'tests' && <TaskTestCases task={task} />}
      {tab === 'items' && (
        <Milestones task={task} waits={onBoard.attention !== null} />
      )}
    </PageTabs>
  );
}

/** Every place the task changes, and what it leaves out. Edit task changes them. */
function Scope({task}: {task: Pick<Task, 'scope' | 'leftOut'>}) {
  return (
    <PlanSection title="Scope">
      {task.scope.length === 0 && (
        <NothingYet>
          Nothing yet. Its agent fills it in before it changes any code.
        </NothingYet>
      )}
      <ScopeTable places={task.scope} leftOut={task.leftOut} />
    </PlanSection>
  );
}
