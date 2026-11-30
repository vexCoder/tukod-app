import {
  Button,
  DURATION,
  EASE_IN,
  EmptyState,
  Filter,
  ListGroup,
  PageTitle,
  Status,
  WindowCell,
} from '@tukod/ui';
import {ListChecks, Plus} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import {useState} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import {SlideIn, SlideList} from '@/components/motion/SlideIn';
import {useDialogs} from '@/stores/dialogs';
import {useTasks} from '../api/tasks';
import {useNow} from '../hooks/use-now';
import {useReports} from '../hooks/use-reports';
import {
  filterTasks,
  NO_FILTERS,
  statusOptions,
  type TaskFilters,
  typeOptions,
} from '../utils/filters';
import {groupByStatus} from '../utils/status';
import {type TaskInfo, TaskRow, TaskWatch} from './TaskRow';

/** The project's tasks, grouped by where each is, filtered from the window bar. */
export function TasksScreen({projectId}: {projectId: string}) {
  const {data: tasks} = useTasks(projectId);
  const openNewTask = useDialogs(s => s.openNewTask);
  const [filters, setFilters] = useState<TaskFilters>(NO_FILTERS);
  const [infos, report] = useReports<TaskInfo>();
  const now = useNow();
  const shown = filterTasks(tasks, filters);
  const none = tasks.length === 0;

  return (
    <>
      <ScreenBar
        cells={
          <WindowCell
            icon={Plus}
            label="New task"
            tone="accent"
            onClick={() => openNewTask(projectId)}
          />
        }
      >
        <PageTitle title="Tasks" count={shown.length}>
          {!none && (
            <>
              <Filter
                label="Type"
                options={typeOptions(tasks)}
                value={filters.types}
                onValueChange={types => setFilters(f => ({...f, types}))}
              />
              <Filter
                label="Status"
                options={statusOptions(tasks)}
                value={filters.statuses}
                onValueChange={statuses => setFilters(f => ({...f, statuses}))}
              />
            </>
          )}
        </PageTitle>
      </ScreenBar>
      {tasks.map(task => (
        <TaskWatch key={task.id} task={task} onReport={report} />
      ))}
      <AnimatePresence initial={false} mode="popLayout">
        {none ? (
          <motion.div
            key="empty"
            exit={{
              opacity: 0,
              transition: {duration: DURATION.fast, ease: EASE_IN},
            }}
            className="px-48 pt-28 pb-40"
          >
            <EmptyState
              icon={ListChecks}
              title="No tasks yet"
              action={
                <Button
                  kind="primary"
                  icon={Plus}
                  onClick={() => openNewTask(projectId)}
                >
                  New task
                </Button>
              }
              ask="Plan a task for signing in with Google."
            >
              A task is planned with Claude Code, then worked across its own
              board.
            </EmptyState>
          </motion.div>
        ) : (
          <motion.div key="list" className="pt-6 pb-20">
            {shown.length === 0 && (
              <p className="px-20 py-12 text-small text-faint">
                No tasks match these filters.
              </p>
            )}
            <SlideList>
              {groupByStatus(shown).map(group => (
                <SlideIn key={group.status}>
                  <ListGroup
                    icon={<Status status={group.status} iconOnly />}
                    title={group.title}
                    count={group.tasks.length}
                    defaultOpen={group.status !== 'cancelled'}
                  >
                    <SlideList>
                      {group.tasks.map(task => (
                        <SlideIn key={task.id}>
                          <TaskRow
                            task={task}
                            info={infos[task.id]}
                            now={now}
                          />
                        </SlideIn>
                      ))}
                    </SlideList>
                  </ListGroup>
                </SlideIn>
              ))}
            </SlideList>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
