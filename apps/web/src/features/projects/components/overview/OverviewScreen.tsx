import {
  DocumentLayout,
  EmptyLayout,
  EmptyState,
  FileTree,
  OverviewItem,
  OverviewSection,
  PageTitle,
  SlideIn,
  SlideList,
} from '@tukod/ui';
import {NotebookText} from 'lucide-react';
import {useState} from 'react';
import {useProject} from '@/api/projects';
import {ScreenBar} from '@/components/layout/bar-slots';
import {type Fact, messageOf, type Project, type Tag} from '@/lib/api';
import {useChatDock} from '@/stores/chat-dock';
import {useFacts, useRemoveFact} from '../../api/facts';
import {useTags} from '../../api/tags';
import {groupFacts, type Section} from '../../utils/facts/sections';
import {
  ABOUT_KEY,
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
  const {data: tags} = useTags(projectId);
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
          <Overview project={project} facts={facts} tags={tags} />
        ))}
    </>
  );
}

interface OverviewProps {
  project: Project;
  facts: Fact[];
  tags: Tag[];
}

function Overview({project, facts, tags}: OverviewProps) {
  const remove = useRemoveFact(project.id);
  const askChat = useChatDock(s => s.ask);
  /** The fact open in its editor, by id, or the section a new one is being added to. */
  const [open, setOpen] = useState<{fact: string} | {adding: string} | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const about = facts.find(fact => fact.key === ABOUT_KEY);
  const tagNames = (fact: Fact) =>
    fact.tagIds.flatMap(id => tags.find(tag => tag.id === id)?.name ?? []);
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
      tags={tags}
      onDone={() => setOpen(null)}
    />
  );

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
              tagNames={tagNames}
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
              {inSection.map(fact => (
                <SlideIn key={fact.id}>
                  {open !== null && 'fact' in open && open.fact === fact.id ? (
                    editor(section, fact)
                  ) : (
                    <OverviewItem
                      icon={factIcon(fact)}
                      {...overviewItem(fact)}
                      tags={tagNames(fact)}
                      // Drops the fact into the composer as its where-tag,
                      // with React Bits' Click Spark.
                      onAsk={() => askChat(project.id, fact.key)}
                      onEdit={() => setOpen({fact: fact.id})}
                      onRemove={() => removeFact(fact)}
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
  tagNames: (fact: Fact) => string[];
}

/** The folder facts as the repo's tree, open all the way down. */
function FolderTree({root, facts, tagNames}: FolderTreeProps) {
  const nodes = folderTree(
    facts.map(fact => ({
      key: fact.key,
      path: fact.label,
      note: fact.value,
      tags: tagNames(fact),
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
