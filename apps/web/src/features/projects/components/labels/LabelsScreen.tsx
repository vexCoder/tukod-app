import {
  AddRow,
  Button,
  ConfirmDialog,
  EmptyState,
  ListLayout,
  Icon,
  IconButton,
  ListEditor,
  ListRow,
  PageTitle,
  RowMeta,
  SlideIn,
  SlideList,
  TextField,
} from '@tukod/ui';
import {
  ListChecks,
  Pencil,
  Plus,
  ScrollText,
  Tag as LabelIcon,
  X,
} from 'lucide-react';
import {useState} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import {messageOf, type Label} from '@/lib/api';
import {useAsked} from '@/stores/asks';
import {useFacts} from '../../api/facts';
import {
  useAddLabel,
  useProjectWorkItems,
  useRemoveLabel,
  useRenameLabel,
  useLabels,
} from '../../api/labels';
import {
  byName,
  removeNote,
  renameHint,
  labelLine,
  type LabelUse,
  usageOf,
} from '../../utils/labels/usage';
import {CrossFade} from '../CrossFade';

/**
 * The project's labels, each with what it is on; renamed in place, and added
 * from the row at the end of the list.
 */
export function LabelsScreen({projectId}: {projectId: string}) {
  const {data: labels} = useLabels(projectId);
  const {data: facts} = useFacts(projectId);
  const workItems = useProjectWorkItems(projectId);
  const remove = useRemoveLabel(projectId);
  /** The label being renamed, by id. */
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The label last renamed, by id: its new name fades in as its row shows. */
  const [renamed, setRenamed] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  /** The label on something whose removal was last asked about; kept while the question closes. */
  const [asked, setAsked] = useState<{label: Label; note: string} | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const counts = (use: LabelUse) => ({
    facts: use.facts.length,
    workItems: use.workItems,
  });

  useAsked('add-label', projectId, startAdding);

  function startAdding(): void {
    setRenaming(null);
    setAdding(true);
  }

  async function removeLabel(label: Label): Promise<void> {
    setError(null);
    try {
      await remove.mutateAsync({id: label.id});
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <>
      <ScreenBar>
        <PageTitle title="Labels" count={labels.length}>
          <span className="text-small text-faint">
            · you and the chat keep these
          </span>
        </PageTitle>
      </ScreenBar>
      <ListLayout
        notice={error}
        empty={
          labels.length === 0 &&
          !adding && (
            <EmptyState
              icon={LabelIcon}
              title="No labels yet"
              action={
                <Button kind="primary" icon={Plus} onClick={startAdding}>
                  Add label
                </Button>
              }
            >
              Labels name the parts of the project facts and work items are
              about.
            </EmptyState>
          )
        }
      >
        <SlideList>
          {byName(labels).map(label => {
            const use = usageOf(label.id, facts, workItems);
            return (
              <SlideIn key={label.id}>
                {renaming === label.id ? (
                  <LabelEditor
                    projectId={projectId}
                    label={label}
                    hint={renameHint(counts(use))}
                    onSaved={() => setRenamed(label.id)}
                    onDone={() => setRenaming(null)}
                  />
                ) : (
                  <LabelRow
                    label={label}
                    use={use}
                    appear={renamed === label.id}
                    onRename={() => {
                      setAdding(false);
                      setRenaming(label.id);
                    }}
                    onRemove={() => {
                      const note = removeNote(counts(use));
                      if (note === null) return removeLabel(label);
                      setAsked({label, note});
                      setAsking(true);
                    }}
                  />
                )}
              </SlideIn>
            );
          })}
        </SlideList>
        {/* A new label is added where the list ends. */}
        {adding ? (
          <LabelEditor
            projectId={projectId}
            hint="Facts and work items can be labelled with it"
            onDone={() => setAdding(false)}
          />
        ) : (
          labels.length > 0 && <AddRow label="Add label" onAdd={startAdding} />
        )}
      </ListLayout>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`Remove ${asked?.label.name ?? 'the label'}?`}
        cancelLabel="Keep it"
        confirmLabel="Remove label"
        onConfirm={async () => {
          if (asked) await removeLabel(asked.label);
          setAsking(false);
        }}
      >
        {asked?.note}
      </ConfirmDialog>
    </>
  );
}

interface LabelRowProps {
  label: Label;
  use: LabelUse;
  /** It was just renamed: its new name fades in. */
  appear: boolean;
  onRename: () => void;
  onRemove: () => unknown;
}

/** A label's row: its name, the facts it is on, and how many facts and work items. */
function LabelRow({label, use, appear, onRename, onRemove}: LabelRowProps) {
  return (
    <ListRow
      icon={<Icon icon={LabelIcon} className="text-faint" />}
      // Renaming cross-fades the old name to the new one.
      title={<CrossFade text={label.name} appear={appear} />}
      onOpen={onRename}
      line={
        <span className="truncate text-small text-faint">{labelLine(use)}</span>
      }
      // React Bits' Count Up: the counts tick when the chat labels or unlabels a
      // fact or a work item.
      meta={
        <>
          <RowMeta
            icon={ScrollText}
            label={use.facts.length === 1 ? 'fact' : 'facts'}
          >
            {use.facts.length}
          </RowMeta>
          <RowMeta
            icon={ListChecks}
            label={use.workItems === 1 ? 'work item' : 'work items'}
          >
            {use.workItems}
          </RowMeta>
        </>
      }
      actions={
        <>
          <IconButton
            icon={Pencil}
            label={`Rename ${label.name}`}
            onClick={onRename}
          />
          <IconButton
            icon={X}
            size={14}
            label={`Remove ${label.name}`}
            onClick={onRemove}
          />
        </>
      }
    />
  );
}

interface LabelEditorProps {
  projectId: string;
  /** The label renamed; none to add one. */
  label?: Label;
  /** What saving does, like what keeps the label. */
  hint: string;
  /** Saved or given up: it closes. */
  onDone: () => void;
  /** Saved, just before it closes. */
  onSaved?: () => void;
}

/** A label's name opened in place: a new one's, or a new name for one. */
function LabelEditor({
  projectId,
  label,
  hint,
  onDone,
  onSaved,
}: LabelEditorProps) {
  const add = useAddLabel(projectId);
  const rename = useRenameLabel(projectId);
  const [name, setName] = useState(label?.name ?? '');
  const [error, setError] = useState<string | null>(null);

  async function confirm(): Promise<void> {
    try {
      if (label) await rename.mutateAsync({id: label.id, name});
      else await add.mutateAsync({projectId, name});
      onSaved?.();
      onDone();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <ListEditor
      icon={LabelIcon}
      hint={hint}
      confirmLabel={label ? 'Rename' : 'Add'}
      onConfirm={confirm}
      onCancel={onDone}
    >
      <TextField
        label="Name"
        value={name}
        onValueChange={value => {
          setName(value);
          setError(null);
        }}
        error={error}
        autoFocus
      />
    </ListEditor>
  );
}
