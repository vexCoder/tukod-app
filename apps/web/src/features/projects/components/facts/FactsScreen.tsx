import {
  AddRow,
  Button,
  DecryptedText,
  EmptyState,
  Icon,
  IconButton,
  ListGroup,
  ListLayout,
  ListRow,
  PageTitle,
  SlideIn,
  SlideList,
  LabelChip,
} from '@tukod/ui';
import {List, Pencil, Plus, X} from 'lucide-react';
import {useState} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import {type Fact, messageOf} from '@/lib/api';
import {useAsked} from '@/stores/asks';
import {useFacts, useRemoveFact} from '../../api/facts';
import {useLabels} from '../../api/labels';
import {listedGroups, type Section} from '../../utils/facts/sections';
import {overviewItem} from '../../utils/overview/overview';
import {CrossFade} from '../CrossFade';
import {FactEditor} from './FactEditor';

/** What `adding` is while a fact of any section is being added. */
const ANY = 'any';

/**
 * The project's facts, by section, each opening in place to edit. The
 * stack, the rules, the commands and the people end with a row to add one
 * there.
 */
export function FactsScreen({projectId}: {projectId: string}) {
  const {data: facts} = useFacts(projectId);
  const {data: labels} = useLabels(projectId);
  const remove = useRemoveFact(projectId);
  /** The fact open in its editor, by id. */
  const [editing, setEditing] = useState<string | null>(null);
  /** The section a fact is being added to, by id. */
  const [adding, setAdding] = useState<string | null>(null);
  /** The fact last saved in an editor, by key: its value fades in as its row shows. */
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const labelName = (id: string) => labels.find(label => label.id === id)?.name;

  function edit(fact: Fact): void {
    setAdding(null);
    setEditing(fact.id);
  }

  useAsked('add-fact', projectId, () => {
    setEditing(null);
    setAdding(ANY);
  });
  useAsked('edit-fact', projectId, ({id}) => {
    const fact = facts.find(f => f.id === id);
    if (fact) edit(fact);
  });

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
      <ScreenBar>
        <PageTitle title="Facts" count={facts.length}>
          <span className="text-small text-faint">
            · you and the chat keep these
          </span>
        </PageTitle>
      </ScreenBar>
      <ListLayout
        notice={error}
        empty={
          facts.length === 0 &&
          adding === null && (
            <EmptyState
              icon={List}
              title="No facts yet"
              ask="Look over the repo and write down what you find."
              action={
                <Button
                  kind="primary"
                  icon={Plus}
                  onClick={() => setAdding(ANY)}
                >
                  Add fact
                </Button>
              }
            >
              Ask the chat to look over the repo.
            </EmptyState>
          )
        }
      >
        {/* A fact by hand, like the first: the key typed says its section. */}
        {adding === ANY && (
          <FactEditor
            projectId={projectId}
            facts={facts}
            labels={labels}
            onDone={() => setAdding(null)}
          />
        )}
        {facts.length > 0 &&
          listedGroups(facts).map(({section, facts: inSection, add}) => (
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
                        labels={labels}
                        indent
                        onSaved={kept => setSaved(kept.key)}
                        onDone={() => setEditing(null)}
                      />
                    ) : (
                      <FactRow
                        fact={fact}
                        section={section}
                        appear={saved === fact.key}
                        labels={fact.labelIds.flatMap(
                          id => labelName(id) ?? [],
                        )}
                        onEdit={() => edit(fact)}
                        onRemove={() => removeFact(fact)}
                      />
                    )}
                  </SlideIn>
                ))}
              </SlideList>
              {add !== undefined &&
                (adding === section.id ? (
                  <FactEditor
                    projectId={projectId}
                    section={section.id}
                    facts={facts}
                    labels={labels}
                    indent
                    onDone={() => setAdding(null)}
                  />
                ) : (
                  <AddRow
                    label={add}
                    onAdd={() => {
                      setEditing(null);
                      setAdding(section.id);
                    }}
                  />
                ))}
            </ListGroup>
          ))}
      </ListLayout>
    </>
  );
}

interface FactRowProps {
  fact: Fact;
  section: Section;
  /** It was just saved: its value fades in. */
  appear: boolean;
  /** Its labels' names. */
  labels: string[];
  onEdit: () => void;
  onRemove: () => unknown;
}

/** A fact's row: its label, its value, its labels and its key; it opens to edit. */
function FactRow({
  fact,
  section,
  appear,
  labels,
  onEdit,
  onRemove,
}: FactRowProps) {
  return (
    <ListRow
      icon={<Icon icon={section.icon} className="text-faint" />}
      // A folder's label is its path and a command's the command: as code.
      title={overviewItem(fact).label}
      mono={overviewItem(fact).mono}
      onOpen={onEdit}
      // Its label is in the button that opens it.
      className="**:select-text"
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
            {labels.map(label => (
              <LabelChip key={label} name={label} quiet />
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
    />
  );
}
