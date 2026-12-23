import {Link, useNavigate} from '@tanstack/react-router';
import {
  BackButton,
  ChangesFiles,
  ChangesHead,
  ChangesLayout,
  ChangesList,
  type ChangesListItem,
  CodeFontButton,
  DiffTotals,
  EmptyLayout,
  EmptyState,
  PageTitle,
  Updating,
} from '@tukod/ui';
import {FileDiff, FileQuestion, GitCompare} from 'lucide-react';
import {type ReactNode, useEffect, useRef, useState} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import {useSettings, useUpdateLook} from '@/api/settings';
import {
  type BoardTask,
  type CodeFont,
  messageOf,
  type Task,
  type Workflow,
} from '@/lib/api';
import {useBoard, useBoardTasks, useWatchBoard} from '../../api/board';
import {useWorkItems} from '../../api/plan';
import {useTask} from '../../api/tasks';
import {lockedBy} from '../../hooks/read-only';
import {isWorking, workingNames} from '../../utils/board/board';
import {totalOf} from '../../utils/changes/patch';
import {
  type ChangesPick,
  countsOfItem,
  filesOf,
  itemColor,
  liveLine,
  totalOfItem,
  unchangedLine,
  wholeLine,
} from '../../utils/changes/views';
import {TaskBanner} from '../TaskBanner';
import {FileBlock} from './FileBlock';
import {RequestPanel} from './RequestPanel';
import {useReview, useTaskFolds, useTaskNotes} from './review-store';
import {useTaskChanges} from './use-diffs';

export interface ChangesScreenProps {
  projectId: string;
  taskId: string;
  /** The work item picked, by number; all the task's changes without one. */
  item?: number;
}

/**
 * A task's Changes: everything it changed since it started, as it is now.
 * Down the left, All changes and its work items with their files; on the
 * right, the files, each changed line tinted by the work items that changed
 * it. Picking a work item shows its files, with the other changes in them
 * faded. Notes on the lines, or words about the whole, ask for changes.
 */
export function ChangesScreen({projectId, taskId, item}: ChangesScreenProps) {
  useWatchBoard(projectId);
  const {data: task} = useTask(taskId);
  const {data: board} = useBoard(projectId);
  const {data: tasks} = useBoardTasks(projectId);
  const onBoard = tasks.find(t => t.id === taskId);
  if (!task || !onBoard) {
    return (
      <>
        <ScreenBar>
          <PageTitle title="Changes" />
        </ScreenBar>
        <EmptyLayout>
          <EmptyState icon={GitCompare} title="This task is gone">
            It was removed, or its link is from somewhere else.
          </EmptyState>
        </EmptyLayout>
      </>
    );
  }
  return (
    <TaskChanges task={task} onBoard={onBoard} board={board} item={item} />
  );
}

/** Where a file's fold is kept: what it shows in, and the file. */
const viewOf = (pick: ChangesPick) => (pick === 'whole' ? pick : `W${pick}`);

function TaskChanges({
  task,
  onBoard,
  board,
  item,
}: {
  task: Task;
  onBoard: BoardTask;
  board: Workflow | null;
  item?: number;
}) {
  const navigate = useNavigate();
  const {data: items} = useWorkItems(task.id);
  const working = isWorking(onBoard);
  const {loaded, files, base, failure} = useTaskChanges(task.id, working);
  const notes = useTaskNotes(task.id);
  const folds = useTaskFolds(task.id);
  const removeNotes = useReview(s => s.removeNotes);
  const remember = useReview(s => s.remember);
  const [asking, setAsking] = useState(false);
  const [fontFailure, setFontFailure] = useState<string | null>(null);
  // The file pressed in the list, to scroll to once it shows.
  const [target, setTarget] = useState<{path: string} | null>(null);
  const shown = useRef<HTMLDivElement>(null);
  // A cancelled or approved task's Changes can only be read.
  const readOnly = lockedBy(task) !== null;

  const pick: ChangesPick = item ?? 'whole';
  const picked = items.find(i => i.number === pick);
  const names = workingNames(onBoard, board?.agents ?? []);
  // Until then, what is asked for waits for the work to start.
  const column = board?.columns.find(c => c.id === onBoard.columnId);
  const started =
    onBoard.lastAgentId !== null && column?.category !== 'unstarted';
  const canAsk = !readOnly && (files.length > 0 || notes.length > 0);

  useEffect(() => {
    if (target === null) return;
    [...(shown.current?.querySelectorAll('section') ?? [])]
      .find(s => s.getAttribute('aria-label') === target.path)
      ?.scrollIntoView({block: 'start'});
  }, [target, pick]);

  const goTo = (to: ChangesPick) => {
    setAsking(false);
    void navigate({
      to: '/projects/$projectId/tasks/$taskId/changes',
      params: {projectId: task.projectId, taskId: task.id},
      search: typeof to === 'number' ? {item: to} : {},
      replace: true,
    });
  };

  const list: ChangesListItem[] = items.map(i => ({
    number: i.number,
    title: i.title,
    color: itemColor(i.number),
    working: working && i.status === 'active',
    files: countsOfItem(files, i.number),
  }));

  const visible = typeof pick === 'number' ? filesOf(files, pick) : files;
  const blocks = (
    <div ref={shown} className="contents">
      <ChangesFiles>
        {visible.map(file => {
          const key = `${viewOf(pick)}:${file.path}`;
          return (
            <FileBlock
              key={file.path}
              taskId={task.id}
              file={file}
              picked={typeof pick === 'number' ? pick : null}
              readOnly={readOnly}
              memory={folds[key]}
              onRemember={change =>
                remember(task.id, key, file.fingerprint, change)
              }
              owners={
                pick === 'whole'
                  ? file.owners.map(n => ({
                      label: `W${n}`,
                      color: itemColor(n),
                      onPick: () => goTo(n),
                    }))
                  : undefined
              }
            />
          );
        })}
      </ChangesFiles>
    </div>
  );
  const panel = asking && (
    <RequestPanel
      task={task}
      about={picked?.number ?? null}
      notes={notes}
      paths={files.map(f => f.path)}
      items={items.map(i => i.number)}
      started={started}
      onAsked={() => {
        removeNotes(
          task.id,
          notes.map(n => n.id),
        );
        setAsking(false);
      }}
      onCancel={() => setAsking(false)}
    />
  );
  const head = {
    tools: files.length > 0 && <DiffFont onFailure={setFontFailure} />,
    notes: notes.length,
    ...(canAsk && {
      onSend: () => setAsking(true),
    }),
  };

  let label: string;
  let right: ReactNode;
  if (typeof pick === 'number' && !picked) {
    label = `W${pick}`;
    right = (
      <Empty icon={FileQuestion} title={`${task.key} has no W${pick}`}>
        It was removed, or its link is from somewhere else.
      </Empty>
    );
  } else if (picked) {
    const live = working && picked.status === 'active';
    label = `W${picked.number} ${picked.title}`;
    right = (
      <>
        <ChangesHead
          kind="item"
          number={picked.number}
          title={picked.title}
          color={itemColor(picked.number)}
          {...totalOfItem(files, picked.number)}
          live={live}
          line={live ? liveLine(names, picked.number) : undefined}
          {...head}
        />
        {panel}
        {visible.length > 0 ? (
          blocks
        ) : (
          <Empty icon={FileDiff} title="Nothing changed yet">
            What changes while W{picked.number} is being done shows here.
          </Empty>
        )}
      </>
    );
  } else {
    label = 'All changes';
    right = (
      <>
        <ChangesHead kind="whole" line={wholeLine(task.key, base)} {...head} />
        {panel}
        {files.length > 0 ? (
          blocks
        ) : (
          <Empty icon={GitCompare} title="No changes yet">
            {unchangedLine(task.key, base)}
          </Empty>
        )}
      </>
    );
  }

  return (
    <>
      <ScreenBar>
        <BackButton
          to={task.key}
          render={
            <Link
              to="/projects/$projectId/tasks/$taskId"
              params={{projectId: task.projectId, taskId: task.id}}
            />
          }
        />
        <PageTitle title="Changes">
          {files.length > 0 && <DiffTotals {...totalOf(files)} />}
          {working && (
            <Updating size="caption">updating as agents work</Updating>
          )}
        </PageTitle>
      </ScreenBar>
      <ChangesLayout
        banner={<TaskBanner task={task} className="px-16" />}
        list={
          // Shown once the diff has come, so no count ticks up from nothing.
          loaded && (
            <ChangesList
              whole={totalOf(files)}
              items={list}
              picked={pick === 'whole' || picked ? pick : null}
              onPick={goTo}
              onPickFile={(number, path) => {
                if (number !== pick) goTo(number);
                setTarget({path});
              }}
            />
          )
        }
        label={label}
        view={viewOf(pick)}
        notice={fontFailure ?? failure}
      >
        {loaded && right}
      </ChangesLayout>
    </>
  );
}

/** The Aa button: what every diff is drawn in, Settings' own until it is changed here. */
function DiffFont({onFailure}: {onFailure: (why: string | null) => void}) {
  const {data: settings} = useSettings();
  const updateLook = useUpdateLook();
  const change = (diffFont: CodeFont | null) => {
    onFailure(null);
    void updateLook({diffFont}).catch((e: unknown) => onFailure(messageOf(e)));
  };
  return (
    <CodeFontButton
      font={settings.diffFont ?? settings.codeFont}
      own={settings.diffFont !== null}
      onFontChange={change}
      onUseDefault={() => change(null)}
    />
  );
}

/** What the right side shows while there's nothing there. */
function Empty({
  icon,
  title,
  children,
}: {
  icon: typeof GitCompare;
  title: string;
  children: ReactNode;
}) {
  return (
    <EmptyState
      icon={icon}
      title={title}
      className="mx-auto max-w-440 px-16 pt-96"
    >
      {children}
    </EmptyState>
  );
}
