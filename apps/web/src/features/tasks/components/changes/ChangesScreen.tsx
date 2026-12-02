import {useNavigate} from '@tanstack/react-router';
import {
  ChangesFiles,
  ChangesHead,
  ChangesLayout,
  ChangesList,
  type ChangesListItem,
  type ChangesListPick,
  DiffTotals,
  EmptyLayout,
  EmptyState,
  PageTitle,
  Updating,
} from '@tukod/ui';
import {FileDiff, FileQuestion, GitCompare} from 'lucide-react';
import {type ReactNode, useMemo, useState} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import {
  type BoardWorkItem,
  messageOf,
  type Task,
  type Workflow,
} from '@/lib/api';
import {
  useBoard,
  useBoardItems,
  useMilestones,
  useWatchBoard,
} from '../../api/board';
import {useTask} from '../../api/tasks';
import {lockedBy} from '../../hooks/read-only';
import {type PatchFile, totalOf} from '../../utils/changes/patch';
import {reviewComment} from '../../utils/changes/notes';
import {
  type ChangesPick,
  liveLine,
  looseFiles,
  ownersOf,
  planOrder,
  unchangedLine,
  wholeLine,
  workingNames,
} from '../../utils/changes/views';
import {TaskBanner} from '../TaskBanner';
import {FileBlock} from './FileBlock';
import {useReview, useTaskFolds, useTaskNotes} from './review-store';
import {isWorking, useSendReview, useTaskDiffs} from './use-diffs';

export interface ChangesScreenProps {
  projectId: string;
  taskId: string;
  /** The work item picked, by number; the whole task without one. */
  item?: number;
}

/**
 * A task's Changes: its work items down the left, under the whole task,
 * and the picked one's changes on the right, file by file. A work item's
 * changes are its own folder's; the whole task's are its combined folder's
 * from the branch and commit it started at; what no work item made is the whole task's files
 * none of them touch. A work item's lines take review notes, sent to its
 * agent as one comment.
 */
export function ChangesScreen({taskId, item}: ChangesScreenProps) {
  const {data: task} = useTask(taskId);
  const {data: board} = useBoard(taskId);
  if (task === null) {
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
  return <TaskChanges task={task} board={board} item={item} />;
}

/** Where a file's fold is kept: what it shows in, and the file. */
const viewOf = (pick: ChangesPick) =>
  pick.kind === 'item' ? `W${pick.number}` : pick.kind;

function TaskChanges({
  task,
  board,
  item,
}: {
  task: Task;
  board: Workflow | null;
  item?: number;
}) {
  const navigate = useNavigate();
  useWatchBoard(task);
  const {data: items} = useBoardItems(task.id);
  const {data: milestones} = useMilestones(task.id);
  const ordered = useMemo(
    () => planOrder(items, milestones),
    [items, milestones],
  );
  const diffs = useTaskDiffs(task.id, ordered);
  const notes = useTaskNotes(task.id);
  const folds = useTaskFolds(task.id);
  const removeNotes = useReview(s => s.removeNotes);
  const remember = useReview(s => s.remember);
  const send = useSendReview(task.id);
  // What no work item made isn't in the link; it is picked here.
  const [loosePicked, setLoosePicked] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  // A cancelled or approved task's Changes can only be read.
  const readOnly = lockedBy(task) !== null;

  const loose = looseFiles(diffs.whole, diffs.items);
  const pick: ChangesPick =
    item !== undefined
      ? {kind: 'item', number: item}
      : loosePicked && loose.length > 0
        ? {kind: 'loose'}
        : {kind: 'whole'};
  const picked = ordered.find(
    i => pick.kind === 'item' && i.number === pick.number,
  );
  const anyWorking = ordered.some(isWorking);
  const columnOf = (i: BoardWorkItem) =>
    board?.columns.find(c => c.id === i.columnId) ?? null;

  const goTo = (to: ChangesListPick) => {
    setSendError(null);
    setLoosePicked(to === 'loose');
    void navigate({
      to: '/projects/$projectId/tasks/$taskId/changes',
      params: {projectId: task.projectId, taskId: task.id},
      search: typeof to === 'number' ? {item: to} : {},
      replace: true,
    });
  };

  const list: ChangesListItem[] = ordered.map(i => {
    const files = diffs.items.get(i.number) ?? [];
    const {added, removed} = totalOf(files);
    const column = columnOf(i);
    return {
      number: i.number,
      title: i.title,
      working: isWorking(i),
      column: column && {name: column.name, color: column.color},
      added,
      removed,
      empty: files.length === 0,
    };
  });

  async function sendNotes(number: number): Promise<void> {
    const mine = notes.filter(n => n.number === number);
    const paths = (diffs.items.get(number) ?? []).map(f => f.path);
    setSendError(null);
    try {
      await send.mutateAsync({
        taskId: task.id,
        number,
        text: reviewComment(number, mine, paths),
      });
      removeNotes(
        task.id,
        mine.map(n => n.id),
      );
    } catch (error) {
      setSendError(messageOf(error));
    }
  }

  const blocks = (
    files: readonly PatchFile[],
    more: {owners?: boolean; number?: number} = {},
  ) => (
    <ChangesFiles>
      {files.map(file => (
        <FileBlock
          key={file.path}
          taskId={task.id}
          file={file}
          number={more.number}
          readOnly={readOnly}
          memory={folds[`${viewOf(pick)}:${file.path}`]}
          onRemember={change =>
            remember(
              task.id,
              `${viewOf(pick)}:${file.path}`,
              file.fingerprint,
              change,
            )
          }
          owners={
            more.owners
              ? ownersOf(file, diffs.items).map(n => ({
                  label: `W${n}`,
                  onPick: () => goTo(n),
                }))
              : undefined
          }
        />
      ))}
    </ChangesFiles>
  );

  let label: string;
  let right: ReactNode;
  if (pick.kind === 'item' && !picked) {
    label = `W${pick.number}`;
    right = (
      <Empty icon={FileQuestion} title={`${task.key} has no W${pick.number}`}>
        It was removed, or its link is from somewhere else.
      </Empty>
    );
  } else if (pick.kind === 'item' && picked) {
    const files = diffs.items.get(picked.number) ?? [];
    const names = workingNames(picked, board?.agents ?? []);
    const column = columnOf(picked);
    const count = notes.filter(n => n.number === picked.number).length;
    label = `W${picked.number} ${picked.title}`;
    right = (
      <>
        <ChangesHead
          kind="item"
          number={picked.number}
          title={picked.title}
          column={column && {name: column.name, color: column.color}}
          {...totalOf(files)}
          live={names.length > 0}
          line={names.length > 0 ? liveLine(names, picked.number) : undefined}
          notes={count}
          onSend={readOnly ? undefined : () => sendNotes(picked.number)}
        />
        {files.length > 0 ? (
          blocks(files, {number: picked.number})
        ) : (
          <Empty icon={FileDiff} title="Nothing changed yet">
            {column ? `W${picked.number} is in ${column.name}. ` : ''}
            Its changes show here while its agent works, and stay here once it
            finishes.
          </Empty>
        )}
      </>
    );
  } else if (pick.kind === 'loose') {
    label = 'Not from a work item';
    right = (
      <>
        <ChangesHead
          kind="loose"
          {...totalOf(loose)}
          line={`Changes in ${task.key}'s combined folder that no work item made: your own edits, and what ran there, like installs.`}
        />
        {blocks(loose)}
      </>
    );
  } else {
    label = 'Whole task';
    right = (
      <>
        <ChangesHead
          kind="whole"
          {...totalOf(diffs.whole)}
          line={wholeLine(task.key, diffs.base)}
        />
        {diffs.whole.length > 0 ? (
          blocks(diffs.whole, {owners: true})
        ) : (
          <Empty icon={GitCompare} title="No changes yet">
            {unchangedLine(task.key, diffs.base)}
          </Empty>
        )}
      </>
    );
  }

  return (
    <>
      <ScreenBar>
        <PageTitle title="Changes">
          {diffs.whole.length > 0 && <DiffTotals {...totalOf(diffs.whole)} />}
          {anyWorking && (
            <Updating size="caption">updating as agents work</Updating>
          )}
        </PageTitle>
      </ScreenBar>
      <ChangesLayout
        banner={<TaskBanner task={task} className="px-16" />}
        list={
          // Shown once every diff has come, so no count ticks up from nothing.
          diffs.loaded && (
            <ChangesList
              whole={totalOf(diffs.whole)}
              items={list}
              loose={loose.length}
              picked={
                pick.kind === 'item' ? (picked ? pick.number : null) : pick.kind
              }
              onPick={goTo}
            />
          )
        }
        label={label}
        view={viewOf(pick)}
        notice={sendError ?? diffs.failure}
      >
        {diffs.loaded && right}
      </ChangesLayout>
    </>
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
