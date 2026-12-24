import {
  DocumentLayout,
  EmptyLayout,
  EmptyState,
  FileTree,
  OverviewItem,
  OverviewRow,
  OverviewSection,
  OverviewValue,
  PageTitle,
  SlideIn,
  SlideList,
} from '@tukod/ui';
import {NotebookText} from 'lucide-react';
import {useState} from 'react';
import {useProject} from '@/api/projects';
import {ScreenBar} from '@/components/layout/bar-slots';
import {type Fact, messageOf, type Project, type Label} from '@/lib/api';
import {useChatDock} from '@/stores/chat-dock';
import {useFacts, useRemoveFact} from '../../api/facts';
import {useLabels} from '../../api/labels';
import {groupFacts, type Section} from '../../utils/facts/sections';
import {
  ABOUT_KEY,
  byLabel,
  factIcon,
  fieldNamesOf,
  folderTree,
  openFolders,
  overviewItem,
} from '../../utils/overview/overview';
import {OverviewEditor} from './OverviewEditor';
import {ProjectHead} from './ProjectHead';

/** The project at a glance: what it is, then its facts by section. */
export function OverviewScreen({projectId}: {projectId: string}) {
  const {data: project} = useProject(projectId);
  const {data: facts} = useFacts(projectId);
  const {data: labels} = useLabels(projectId);
  return (
    <>
      <ScreenBar>
        <PageTitle title="Overview">
          <span className="text-small text-faint">
            you and the chat keep these
          </span>
        </PageTitle>
      </ScreenBar>
      {/* The project's layout shows that it is gone. */}
      {project &&
        (facts.length === 0 ? (
          <EmptyLayout>
            <EmptyState
              icon={NotebookText}
              title="No facts yet"
              ask="Look over the repo and write down what you find."
            >
              Ask the chat to look over the repo.
            </EmptyState>
          </EmptyLayout>
        ) : (
          <Overview project={project} facts={facts} labels={labels} />
        ))}
    </>
  );
}

interface OverviewProps {
  project: Project;
  facts: Fact[];
  labels: Label[];
}

function Overview({project, facts, labels}: OverviewProps) {
  const remove = useRemoveFact(project.id);
  const askChat = useChatDock(s => s.ask);
  /** The fact open in its editor, by id, or the section a new one is being added to. */
  const [open, setOpen] = useState<{fact: string} | {adding: string} | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const about = facts.find(fact => fact.key === ABOUT_KEY);
  const labelNames = (fact: Fact) =>
    fact.labelIds.flatMap(
      id => labels.find(label => label.id === id)?.name ?? [],
    );
  const groups = groupFacts(facts.filter(fact => fact.key !== ABOUT_KEY));
  const adding = (section: Section) =>
    open !== null && 'adding' in open && open.adding === section.id;

  async function removeFact(fact: Fact): Promise<void> {
    setError(null);
    try {
      await remove.mutateAsync({projectId: project.id, key: fact.key});
    } catch (e) {
      setError(messageOf(e));
    }
  }

  const editor = (section: Section, fact?: Fact) => (
    <OverviewEditor
      projectId={project.id}
      section={section.id}
      fact={fact}
      facts={facts}
      labels={labels}
      onDone={() => setOpen(null)}
    />
  );

  /** Whether the fact is open in its editor, in its own place. */
  const editing = (fact: Fact) =>
    open !== null && 'fact' in open && open.fact === fact.id;
  /** What a fact offers while it is hovered. */
  const actionsOf = (fact: Fact) => ({
    // Drops the fact into the composer as its fact chip, with React Bits'
    // Click Spark.
    onAsk: () => askChat(project.id, fact.key),
    onEdit: () => setOpen({fact: fact.id}),
    onRemove: () => removeFact(fact),
  });

  return (
    <DocumentLayout
      notice={error}
      head={
        <ProjectHead project={project} about={about} factCount={facts.length} />
      }
    >
      {groups.map(({section, facts: inSection}) =>
        section.id === 'folder' ? (
          <OverviewSection
            key={section.id}
            title={section.title}
            onAdd={() => setOpen({adding: section.id})}
          >
            {/* React Bits: Animated Content — a folder opens and closes with
                a short slide. */}
            <FolderTree
              root={project.path}
              facts={inSection}
              labelNames={labelNames}
            />
            {adding(section) && editor(section)}
          </OverviewSection>
        ) : (
          <OverviewSection
            key={section.id}
            title={section.title}
            count={inSection.length}
            onAdd={() => setOpen({adding: section.id})}
            addLabel={fieldNamesOf(section.id).add}
          >
            <SlideList>
              {/* A stack fact's label is what kind of piece it is, which
                  several can share; any other's is its own name. */}
              {section.id === 'glance'
                ? byLabel(inSection).map(({label, facts: labelled}) => (
                    <SlideIn key={label.toLowerCase()}>
                      <OverviewRow icon={factIcon(labelled[0]!)} label={label}>
                        <SlideList>
                          {labelled.map(fact => (
                            <SlideIn key={fact.id}>
                              {editing(fact) ? (
                                editor(section, fact)
                              ) : (
                                <OverviewValue
                                  label={label}
                                  value={fact.value.trim()}
                                  labels={labelNames(fact)}
                                  {...actionsOf(fact)}
                                />
                              )}
                            </SlideIn>
                          ))}
                        </SlideList>
                      </OverviewRow>
                    </SlideIn>
                  ))
                : inSection.map(fact => (
                    <SlideIn key={fact.id}>
                      {editing(fact) ? (
                        editor(section, fact)
                      ) : (
                        <OverviewItem
                          icon={factIcon(fact)}
                          {...overviewItem(fact)}
                          labels={labelNames(fact)}
                          {...actionsOf(fact)}
                        />
                      )}
                    </SlideIn>
                  ))}
            </SlideList>
            {adding(section) && editor(section)}
          </OverviewSection>
        ),
      )}
    </DocumentLayout>
  );
}

interface FolderTreeProps {
  /** The repo's folder, taken off the folders' paths. */
  root: string;
  facts: Fact[];
  labelNames: (fact: Fact) => string[];
}

/** The folder facts as the repo's tree, open all the way down. */
function FolderTree({root, facts, labelNames}: FolderTreeProps) {
  const nodes = folderTree(
    facts.map(fact => ({
      key: fact.key,
      path: fact.label,
      note: fact.value,
      labels: labelNames(fact),
    })),
    root,
  );
  return (
    <FileTree
      label="Folders"
      nodes={nodes}
      defaultExpanded={openFolders(nodes)}
    />
  );
}
