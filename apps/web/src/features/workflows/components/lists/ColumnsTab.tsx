import {
  AddRow,
  Checkbox,
  ColorSwatches,
  ColumnMark,
  Icon,
  InspectorField,
  ListEditor,
  ListLayout,
  ListRow,
  MoreMenu,
  RowMeta,
  Select,
  SPRING,
  TextField,
} from '@tukod/ui';
import {
  Columns3,
  GripVertical,
  MessageSquare,
  Pencil,
  Split,
  Trash2,
} from 'lucide-react';
import {Reorder, useDragControls} from 'motion/react';
import {type KeyboardEvent, useRef, useState} from 'react';
import {type Column, messageOf, type Workflow} from '@/lib/api';
import {
  useAddColumn,
  useMoveColumn,
  useRemoveColumn,
  useUpdateColumn,
} from '../../api/workflows';
import {
  categoryOf,
  type ColumnDraft,
  columnLine,
  counted,
  draftOf,
  nodesUsing,
  othersToStart,
} from '../../utils/lists';

/** What the comment agent's Select offers for none. */
const NO_AGENT = 'none';

/** What is open in place: a column by id, `new` for a new one, or nothing. */
type Editing = string | null;

/**
 * The workflow's columns as a list (handover §6, The Columns tab): each with
 * its colour, what it counts as, who gets its comments and what uses it, dragged into order by its
 * grip, edited in place, ending in Add column.
 */
export function ColumnsTab({whole}: {whole: Workflow}) {
  const [editing, setEditing] = useState<Editing>(null);
  const [error, setError] = useState<string | null>(null);
  /** The order while a column is dragged or its move is saved. */
  const [moving, setMoving] = useState<string[] | null>(null);
  const latest = useRef<string[] | null>(null);
  const remove = useRemoveColumn(whole.workflow);
  const move = useMoveColumn(whole.workflow);
  const order = moving ?? whole.columns.map(c => c.id);
  const columns = order.flatMap(id => {
    const column = whole.columns.find(c => c.id === id);
    return column ? [column] : [];
  });

  async function removeColumn(column: Column): Promise<void> {
    setError(null);
    try {
      await remove.mutateAsync({id: column.id});
    } catch (e) {
      setError(messageOf(e));
    }
  }

  /** Puts the column at place `to`, 1 being the left end, showing the order at once. */
  async function moveTo(id: string, to: number, shown: string[]) {
    setError(null);
    setMoving(shown);
    try {
      await move.mutateAsync({id, to});
    } catch (e) {
      setError(messageOf(e));
    } finally {
      latest.current = null;
      setMoving(null);
    }
  }

  function dragTo(next: string[]): void {
    latest.current = next;
    setMoving(next);
  }

  function dropped(id: string): void {
    const next = latest.current;
    if (next === null) return;
    const to = next.indexOf(id) + 1;
    if (to === whole.columns.findIndex(c => c.id === id) + 1) {
      latest.current = null;
      setMoving(null);
      return;
    }
    void moveTo(id, to, next);
  }

  /** Moves it one place left (-1) or right (1), if there is one. */
  function step(id: string, by: -1 | 1): void {
    const at = order.indexOf(id);
    const to = at + by;
    if (to < 0 || to >= order.length) return;
    const shown = order.filter(c => c !== id);
    shown.splice(to, 0, id);
    void moveTo(id, to + 1, shown);
  }

  return (
    <ListLayout notice={error}>
      <Reorder.Group
        as="div"
        axis="y"
        values={order}
        onReorder={dragTo}
        role="list"
        aria-label="Columns"
      >
        {columns.map(column =>
          editing === column.id ? (
            <ColumnEditor
              key={column.id}
              whole={whole}
              column={column}
              onDone={() => setEditing(null)}
            />
          ) : (
            <ColumnRow
              key={column.id}
              whole={whole}
              column={column}
              onDrop={() => dropped(column.id)}
              onStep={by => step(column.id, by)}
              onEdit={() => setEditing(column.id)}
              onRemove={() => void removeColumn(column)}
            />
          ),
        )}
      </Reorder.Group>
      {editing === 'new' ? (
        <ColumnEditor
          whole={whole}
          column={null}
          onDone={() => setEditing(null)}
        />
      ) : (
        <AddRow label="Add column" onAdd={() => setEditing('new')} />
      )}
    </ListLayout>
  );
}

interface ColumnRowProps {
  whole: Workflow;
  column: Column;
  /** Let go after dragging it. */
  onDrop: () => void;
  /** Moves it one place up (-1) or down (1). */
  onStep: (by: -1 | 1) => void;
  onEdit: () => void;
  onRemove: () => void;
}

/**
 * One column. Hovered, a grip at its left drags it into order: the others
 * make room and it settles where it is let go; the arrow keys on the grip
 * move it one place.
 */
function ColumnRow({
  whole,
  column,
  onDrop,
  onStep,
  onEdit,
  onRemove,
}: ColumnRowProps) {
  const controls = useDragControls();

  function keyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    const by = {ArrowUp: -1, ArrowDown: 1}[event.key] as -1 | 1 | undefined;
    if (by === undefined) return;
    event.preventDefault();
    // Keyed by its column, the row moves with its grip, which keeps the focus.
    onStep(by);
  }

  return (
    <Reorder.Item
      as="div"
      role="listitem"
      value={column.id}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDrop}
      transition={{layout: SPRING}}
      className="relative bg-app"
    >
      <ListRow
        icon={
          <>
            <button
              type="button"
              aria-label={`Move ${column.name}`}
              aria-keyshortcuts="ArrowUp ArrowDown"
              onPointerDown={event => controls.start(event)}
              onKeyDown={keyDown}
              className="absolute top-1/2 left-3 z-1 inline-flex -translate-y-1/2 cursor-grab touch-none text-faint opacity-0 outline-none transition-opacity duration-120 group-hover:opacity-100 focus-visible:text-fg focus-visible:opacity-100 active:cursor-grabbing"
            >
              <Icon icon={GripVertical} size={12} />
            </button>
            <span className="flex size-14 shrink-0 items-center justify-center">
              <ColumnMark color={column.color} />
            </span>
          </>
        }
        title={<span className="block w-150 truncate">{column.name}</span>}
        line={
          <span className="truncate text-small text-faint">
            {columnLine(column, whole.columns)}
          </span>
        }
        meta={
          <>
            <RowMeta icon={MessageSquare} width={120}>
              {whole.agents.find(a => a.id === column.agentId)?.name ??
                'no agent'}
            </RowMeta>
            <RowMeta icon={Split} width={84}>
              {counted(nodesUsing(column.id, whole.nodes), 'node')}
            </RowMeta>
          </>
        }
        actions={
          <MoreMenu
            label={`${column.name}'s actions`}
            actions={[
              {label: 'Edit column', icon: Pencil, onSelect: onEdit},
              {
                label: 'Remove column',
                icon: Trash2,
                danger: true,
                onSelect: onRemove,
              },
            ]}
          />
        }
        onOpen={onEdit}
      />
    </Reorder.Item>
  );
}

interface ColumnEditorProps {
  whole: Workflow;
  /** The column edited, or `null` for a new one. */
  column: Column | null;
  onDone: () => void;
}

/**
 * A column opened in place: its name, colour, the agent that gets its
 * comments, and whether new tasks land in it or moving one in approves it.
 * New tasks land in one column only.
 */
function ColumnEditor({whole, column, onDone}: ColumnEditorProps) {
  const [draft, setDraft] = useState<ColumnDraft>(() =>
    column
      ? draftOf(column, whole.columns)
      : {
          name: '',
          color: 'gray',
          agentId: whole.agents[0]?.id ?? null,
          landing: false,
          done: false,
        },
  );
  const [error, setError] = useState<string | null>(null);
  const add = useAddColumn(whole.workflow);
  const update = useUpdateColumn(whole.workflow);

  async function save(): Promise<void> {
    setError(null);
    const fields = {
      name: draft.name,
      color: draft.color,
      agentId: draft.agentId,
      category: categoryOf(draft),
    };
    try {
      if (column) await update.mutateAsync({id: column.id, ...fields});
      else await add.mutateAsync({workflowId: whole.workflow.id, ...fields});
      for (const id of othersToStart(
        column?.id ?? null,
        draft,
        whole.columns,
      )) {
        await update.mutateAsync({id, category: 'started'});
      }
      onDone();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <ListEditor
      icon={Columns3}
      confirmLabel={column ? 'Save' : 'Add column'}
      onConfirm={save}
      onCancel={onDone}
      hint={
        column
          ? `Nodes that use ${column.name} keep it under its new name`
          : 'It goes at the right end of the board'
      }
    >
      <TextField
        label="Name"
        value={draft.name}
        onValueChange={name => setDraft(d => ({...d, name}))}
        placeholder="Review"
        error={error}
        autoFocus
      />
      <InspectorField label="Colour">
        <ColorSwatches
          value={draft.color}
          onValueChange={color => setDraft(d => ({...d, color}))}
        />
      </InspectorField>
      <Select
        label="Comments go to"
        options={[
          {value: NO_AGENT, label: 'No agent'},
          ...whole.agents.map(a => ({value: a.id, label: a.name})),
        ]}
        value={draft.agentId ?? NO_AGENT}
        onValueChange={next =>
          setDraft(d => ({...d, agentId: next === NO_AGENT ? null : next}))
        }
        hint="Who reads what you say on a task in this column. Name another with an @."
      />
      <div className="flex flex-col gap-8">
        <Checkbox
          checked={draft.landing}
          onCheckedChange={landing =>
            setDraft(d => ({...d, landing, done: landing ? false : d.done}))
          }
          description="Only one column: the others that took them are started."
        >
          New tasks land here
        </Checkbox>
        <Checkbox
          checked={draft.done}
          onCheckedChange={done =>
            setDraft(d => ({...d, done, landing: done ? false : d.landing}))
          }
          description="Moving a task here approves it."
        >
          Done
        </Checkbox>
      </div>
    </ListEditor>
  );
}
