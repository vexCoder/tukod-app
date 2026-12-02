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
  Tag as TagIcon,
  X,
} from 'lucide-react';
import {useState} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import {messageOf, type Tag} from '@/lib/api';
import {useFacts} from '../../api/facts';
import {
  useAddTag,
  useProjectWorkItems,
  useRemoveTag,
  useRenameTag,
  useTags,
} from '../../api/tags';
import {
  byName,
  removeNote,
  renameHint,
  tagLine,
  type TagUse,
  usageOf,
} from '../../utils/tags/usage';
import {CrossFade} from '../CrossFade';

/**
 * The project's tags, each with what it is on; renamed in place, and added
 * from the row at the end of the list.
 */
export function TagsScreen({projectId}: {projectId: string}) {
  const {data: tags} = useTags(projectId);
  const {data: facts} = useFacts(projectId);
  const workItems = useProjectWorkItems(projectId);
  const remove = useRemoveTag(projectId);
  /** The tag being renamed, by id. */
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The tag last renamed, by id: its new name fades in as its row shows. */
  const [renamed, setRenamed] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  /** The tag on something whose removal was last asked about; kept while the question closes. */
  const [asked, setAsked] = useState<{tag: Tag; note: string} | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const counts = (use: TagUse) => ({
    facts: use.facts.length,
    workItems: use.workItems,
  });

  function startAdding(): void {
    setRenaming(null);
    setAdding(true);
  }

  async function removeTag(tag: Tag): Promise<void> {
    setError(null);
    try {
      await remove.mutateAsync({id: tag.id});
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <>
      <ScreenBar>
        <PageTitle title="Tags" count={tags.length}>
          <span className="text-small text-faint">
            · you and the chat keep these
          </span>
        </PageTitle>
      </ScreenBar>
      <ListLayout
        notice={error}
        empty={
          tags.length === 0 &&
          !adding && (
            <EmptyState
              icon={TagIcon}
              title="No tags yet"
              action={
                <Button kind="primary" icon={Plus} onClick={startAdding}>
                  Add tag
                </Button>
              }
            >
              Tags name the parts of the project facts and work items are about.
            </EmptyState>
          )
        }
      >
        <SlideList>
          {byName(tags).map(tag => {
            const use = usageOf(tag.id, facts, workItems);
            return (
              <SlideIn key={tag.id}>
                {renaming === tag.id ? (
                  <TagEditor
                    projectId={projectId}
                    tag={tag}
                    hint={renameHint(counts(use))}
                    onSaved={() => setRenamed(tag.id)}
                    onDone={() => setRenaming(null)}
                  />
                ) : (
                  <TagRow
                    tag={tag}
                    use={use}
                    appear={renamed === tag.id}
                    onRename={() => {
                      setAdding(false);
                      setRenaming(tag.id);
                    }}
                    onRemove={() => {
                      const note = removeNote(counts(use));
                      if (note === null) return removeTag(tag);
                      setAsked({tag, note});
                      setAsking(true);
                    }}
                  />
                )}
              </SlideIn>
            );
          })}
        </SlideList>
        {/* A new tag is added where the list ends. */}
        {adding ? (
          <TagEditor
            projectId={projectId}
            hint="Facts and work items can be tagged with it"
            onDone={() => setAdding(false)}
          />
        ) : (
          tags.length > 0 && <AddRow label="Add tag" onAdd={startAdding} />
        )}
      </ListLayout>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`Remove ${asked?.tag.name ?? 'the tag'}?`}
        cancelLabel="Keep it"
        confirmLabel="Remove tag"
        onConfirm={async () => {
          if (asked) await removeTag(asked.tag);
          setAsking(false);
        }}
      >
        {asked?.note}
      </ConfirmDialog>
    </>
  );
}

interface TagRowProps {
  tag: Tag;
  use: TagUse;
  /** It was just renamed: its new name fades in. */
  appear: boolean;
  onRename: () => void;
  onRemove: () => unknown;
}

/** A tag's row: its name, the facts it is on, and how many facts and work items. */
function TagRow({tag, use, appear, onRename, onRemove}: TagRowProps) {
  return (
    <ListRow
      icon={<Icon icon={TagIcon} className="text-faint" />}
      // Renaming cross-fades the old name to the new one.
      title={<CrossFade text={tag.name} appear={appear} />}
      onOpen={onRename}
      line={
        <span className="truncate text-small text-faint">{tagLine(use)}</span>
      }
      // React Bits' Count Up: the counts tick when the chat tags or untags a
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
            label={`Rename ${tag.name}`}
            onClick={onRename}
          />
          <IconButton
            icon={X}
            size={14}
            label={`Remove ${tag.name}`}
            onClick={onRemove}
          />
        </>
      }
    />
  );
}

interface TagEditorProps {
  projectId: string;
  /** The tag renamed; none to add one. */
  tag?: Tag;
  /** What saving does, like what keeps the tag. */
  hint: string;
  /** Saved or given up: it closes. */
  onDone: () => void;
  /** Saved, just before it closes. */
  onSaved?: () => void;
}

/** A tag's name opened in place: a new one's, or a new name for one. */
function TagEditor({projectId, tag, hint, onDone, onSaved}: TagEditorProps) {
  const add = useAddTag(projectId);
  const rename = useRenameTag(projectId);
  const [name, setName] = useState(tag?.name ?? '');
  const [error, setError] = useState<string | null>(null);

  async function confirm(): Promise<void> {
    try {
      if (tag) await rename.mutateAsync({id: tag.id, name});
      else await add.mutateAsync({projectId, name});
      onSaved?.();
      onDone();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <ListEditor
      icon={TagIcon}
      hint={hint}
      confirmLabel={tag ? 'Rename' : 'Add'}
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
