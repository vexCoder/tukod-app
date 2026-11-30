import {
  DecryptedText,
  EmptyState,
  Icon,
  IconButton,
  ListGroup,
  ListRow,
  PageTitle,
  Tag,
  WindowCell,
} from '@tukod/ui';
import {List, Pencil, Plus, X} from 'lucide-react';
import {useState} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import {SlideIn, SlideList} from '@/components/motion/SlideIn';
import {useTags} from '@/features/tags/api/tags';
import {type Fact, messageOf} from '@/lib/api';
import {useFacts, useRemoveFact} from '../api/facts';
import {groupFacts, type Section} from '../utils/sections';
import {CrossFade} from './CrossFade';
import {FactEditor} from './FactEditor';

/** The project's facts, by section, each opening in place to edit. */
export function FactsScreen({projectId}: {projectId: string}) {
  const {data: facts} = useFacts(projectId);
  const {data: tags} = useTags(projectId);
  const remove = useRemoveFact(projectId);
  /** The fact open in its editor, by id. */
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  /** The fact last saved in an editor, by key: its value fades in as its row shows. */
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tagName = (id: string) => tags.find(tag => tag.id === id)?.name;

  function edit(fact: Fact): void {
    setAdding(false);
    setEditing(fact.id);
  }

  async function removeFact(fact: Fact): Promise<void> {
    setError(null);
    try {
      await remove.mutateAsync({projectId, key: fact.key});
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <>
      <ScreenBar
        cells={
          <WindowCell
            icon={Plus}
            label="Add fact"
            tone="accent"
            onClick={() => {
              setEditing(null);
              setAdding(true);
            }}
          />
        }
      >
        <PageTitle title="Facts" count={facts.length}>
          <span className="text-small text-faint">
            · you and the project chat keep these
          </span>
        </PageTitle>
      </ScreenBar>
      <div className="flex flex-col pt-6 pb-20">
        {error && (
          <p role="alert" className="px-20 py-8 text-small text-failed">
            {error}
          </p>
        )}
        {adding && (
          <FactEditor
            projectId={projectId}
            facts={facts}
            tags={tags}
            onDone={() => setAdding(false)}
          />
        )}
        {facts.length === 0 && !adding ? (
          <EmptyState
            icon={List}
            title="No facts yet"
            ask="Look over the repo and write down what you find."
          >
            Ask the project chat to look over the repo.
          </EmptyState>
        ) : (
          groupFacts(facts).map(({section, facts: inSection}) => (
            <ListGroup
              key={section.id}
              icon={<Icon icon={section.icon} className="text-muted" />}
              title={section.title}
              count={inSection.length}
            >
              <SlideList>
                {inSection.map(fact => (
                  <SlideIn key={fact.id}>
                    {editing === fact.id ? (
                      <FactEditor
                        projectId={projectId}
                        fact={fact}
                        facts={facts}
                        tags={tags}
                        indent
                        onSaved={kept => setSaved(kept.key)}
                        onDone={() => setEditing(null)}
                      />
                    ) : (
                      <FactRow
                        fact={fact}
                        section={section}
                        appear={saved === fact.key}
                        tags={fact.tagIds.flatMap(id => tagName(id) ?? [])}
                        onEdit={() => edit(fact)}
                        onRemove={() => removeFact(fact)}
                      />
                    )}
                  </SlideIn>
                ))}
              </SlideList>
            </ListGroup>
          ))
        )}
      </div>
    </>
  );
}

interface FactRowProps {
  fact: Fact;
  section: Section;
  /** It was just saved: its value fades in. */
  appear: boolean;
  /** Its tags' names. */
  tags: string[];
  onEdit: () => void;
  onRemove: () => unknown;
}

/** A fact's row: its label, its value, its tags and its key; it opens to edit. */
function FactRow({
  fact,
  section,
  appear,
  tags,
  onEdit,
  onRemove,
}: FactRowProps) {
  return (
    <ListRow
      icon={<Icon icon={section.icon} className="text-faint" />}
      title={fact.label}
      // A folder's label is its path.
      mono={section.id === 'folder'}
      onOpen={onEdit}
      // Saved here, the new value cross-fades in as the row comes back; changed
      // by the chat while you look, it plays its new words in (React Bits'
      // Decrypted Text). A new fact slides in with the list.
      line={
        appear ? (
          <CrossFade
            text={fact.value}
            appear
            className="text-small text-faint"
          />
        ) : (
          <DecryptedText
            text={fact.value}
            className="truncate text-small text-faint"
          />
        )
      }
      meta={
        <>
          <span className="flex min-w-44 justify-end gap-6">
            {tags.map(tag => (
              <Tag key={tag} name={tag} quiet />
            ))}
          </span>
          <span className="w-170 truncate text-right font-mono text-small text-faint">
            {fact.key}
          </span>
        </>
      }
      actions={
        <>
          <IconButton
            icon={Pencil}
            label={`Edit ${fact.label}`}
            onClick={onEdit}
          />
          <IconButton
            icon={X}
            size={14}
            label={`Remove ${fact.label}`}
            onClick={onRemove}
          />
        </>
      }
      className="pl-40"
    />
  );
}
