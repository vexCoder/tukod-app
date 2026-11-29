import {useEffect, useState} from 'react';
import {messageOf, type Api, type Fact, type Project, type Tag} from './api';
import {FactsPanel} from './FactsPanel';
import {FoldersPanel} from './FoldersPanel';
import {SessionPanel} from './SessionPanel';
import {TagsPanel} from './TagsPanel';
import {WorkflowCanvas} from './WorkflowCanvas';

/** One project's details: its facts, rules among them, and its tags. */
export function ProjectScreen({
  api,
  projectId,
  onBack,
}: {
  api: Api;
  projectId: string;
  onBack: () => void;
}) {
  // `undefined` while loading, `null` if the project is gone.
  const [project, setProject] = useState<Project | null | undefined>();
  const [facts, setFacts] = useState<Fact[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function refresh(): Promise<void> {
    const [loaded, loadedFacts, loadedTags] = await Promise.all([
      api.projects.getProject.query({id: projectId}),
      api.projects.facts.listFacts.query({projectId}),
      api.projects.tags.listTags.query({projectId}),
    ]);
    setProject(loaded);
    setFacts(loadedFacts);
    setTags(loadedTags);
  }

  /** Runs a change, then reloads. `false` if it was refused, with why shown. */
  async function change(work: () => Promise<unknown>): Promise<boolean> {
    setError(null);
    try {
      await work();
      await refresh();
      return true;
    } catch (e) {
      setError(messageOf(e));
      return false;
    }
  }

  // The api and the project never change while this screen is open.
  useEffect(() => {
    refresh().catch((e: unknown) => setError(messageOf(e)));
  }, []);

  const back = (
    <button type="button" className="link" onClick={onBack}>
      ← Projects
    </button>
  );

  if (project === undefined) {
    return (
      <main className="projects">
        {error ? <p role="alert">{error}</p> : <p>Loading…</p>}
      </main>
    );
  }
  if (project === null) {
    return (
      <main className="projects">
        {back}
        <p>This project is no longer there.</p>
      </main>
    );
  }

  return (
    <main className="projects">
      {back}
      <h1>{project.name}</h1>
      <p className="path">
        {project.path} · from {project.baseBranch}
      </p>

      {error && <p role="alert">{error}</p>}

      <FoldersPanel
        path={project.path}
        folders={project.folders}
        onChange={folders =>
          change(() =>
            api.projects.updateProject.mutate({id: projectId, folders}),
          )
        }
        onPick={() => api.dialogs.pickFolder.mutate()}
      />
      <FactsPanel
        facts={facts}
        tags={tags}
        onSave={fact =>
          change(() => api.projects.facts.setFact.mutate({projectId, ...fact}))
        }
        onRemove={key =>
          change(() => api.projects.facts.removeFact.mutate({projectId, key}))
        }
      />
      <WorkflowCanvas api={api} />
      <SessionPanel api={api} projectId={projectId} />
      <TagsPanel
        tags={tags}
        onAdd={name =>
          change(() => api.projects.tags.addTag.mutate({projectId, name}))
        }
        onRename={(id, name) =>
          change(() => api.projects.tags.renameTag.mutate({id, name}))
        }
        onRemove={id => change(() => api.projects.tags.removeTag.mutate({id}))}
      />
    </main>
  );
}
