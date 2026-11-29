import {useEffect, useState, type FormEvent} from 'react';
import {messageOf, type Api, type Project} from './api';
import {withFolder, withoutFolder} from './FoldersPanel';

/** A project being added or created, once its folder is picked. */
type Draft =
  | {kind: 'add'; folder: string; branches: string[]}
  | {kind: 'create'; folder: string};

/** The last part of a folder's path, on Windows or anywhere else. */
export function folderName(folder: string): string {
  return folder.split(/[\\/]/).filter(Boolean).pop() ?? folder;
}

/** The branch to start from: `dev` if there is one, then `main`, then the first. */
export function defaultBaseBranch(branches: string[]): string {
  if (branches.includes('dev')) return 'dev';
  if (branches.includes('main')) return 'main';
  return branches[0] ?? '';
}

export function ProjectsScreen({
  api,
  onOpen,
}: {
  api: Api;
  onOpen: (projectId: string) => void;
}) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = () =>
    api.projects.listProjects
      .query()
      .then(setProjects)
      .catch((e: unknown) => setError(messageOf(e)));

  // The api never changes while the app runs, so this runs once.
  useEffect(() => {
    void refresh();
  }, []);

  async function pick(kind: Draft['kind']): Promise<void> {
    setError(null);
    try {
      const folder = await api.dialogs.pickFolder.mutate();
      if (folder === null) return;
      if (kind === 'create') {
        setDraft({kind, folder});
        return;
      }
      const {root, branches} = await api.projects.inspectFolder.query({folder});
      setDraft({kind, folder: root, branches});
    } catch (e) {
      setError(messageOf(e));
    }
  }

  async function save(
    name: string,
    baseBranch: string,
    folders: string[],
  ): Promise<void> {
    if (!draft) return;
    setError(null);
    const input = {folder: draft.folder, name, baseBranch, folders};
    try {
      if (draft.kind === 'add') await api.projects.addProject.mutate(input);
      else await api.projects.createProject.mutate(input);
      setDraft(null);
      await refresh();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <main className="projects">
      <header>
        <h1>Projects</h1>
        <div className="actions">
          <button type="button" onClick={() => void pick('add')}>
            Add existing repo
          </button>
          <button type="button" onClick={() => void pick('create')}>
            New project
          </button>
        </div>
      </header>

      {error && <p role="alert">{error}</p>}

      {draft && (
        <ProjectForm
          key={`${draft.kind}:${draft.folder}`}
          draft={draft}
          onSave={(name, baseBranch, folders) =>
            void save(name, baseBranch, folders)
          }
          onPick={() => api.dialogs.pickFolder.mutate()}
          onCancel={() => {
            setDraft(null);
            setError(null);
          }}
        />
      )}

      {projects === null ? (
        <p>Loading…</p>
      ) : projects.length === 0 ? (
        <p>No projects yet. Add a repo you have, or start a new one.</p>
      ) : (
        <ul aria-label="Projects">
          {projects.map(project => (
            <li key={project.id}>
              <button
                type="button"
                className="link"
                onClick={() => onOpen(project.id)}
              >
                {project.name}
              </button>
              <span className="path">{project.path}</span>
              <span className="branch">from {project.baseBranch}</span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function ProjectForm({
  draft,
  onSave,
  onPick,
  onCancel,
}: {
  draft: Draft;
  onSave: (name: string, baseBranch: string, folders: string[]) => void;
  /** Asks the person for a folder. `null` if they cancel. */
  onPick: () => Promise<string | null>;
  onCancel: () => void;
}) {
  const adding = draft.kind === 'add';
  const [name, setName] = useState(folderName(draft.folder));
  const [folders, setFolders] = useState<string[]>([]);
  const [baseBranch, setBaseBranch] = useState(
    adding ? defaultBaseBranch(draft.branches) : 'main',
  );

  function submit(event: FormEvent): void {
    event.preventDefault();
    onSave(name, baseBranch, folders);
  }

  return (
    <form
      className="project-form"
      aria-label={adding ? 'Add project' : 'New project'}
      onSubmit={submit}
    >
      <p className="path">{draft.folder}</p>
      <label>
        Name
        <input value={name} onChange={e => setName(e.target.value)} />
      </label>
      <label>
        Base branch
        {adding ? (
          <select
            value={baseBranch}
            onChange={e => setBaseBranch(e.target.value)}
          >
            {draft.branches.map(branch => (
              <option key={branch}>{branch}</option>
            ))}
          </select>
        ) : (
          <input
            value={baseBranch}
            onChange={e => setBaseBranch(e.target.value)}
          />
        )}
      </label>
      {adding && draft.branches.length === 0 && (
        <p>This repo has no branches yet. Commit something first.</p>
      )}
      <fieldset>
        <legend>Other folders its agents may work in</legend>
        <ol aria-label="Other folders">
          {folders.map(folder => (
            <li key={folder}>
              {folder}
              <button
                type="button"
                className="link"
                onClick={() => setFolders(all => withoutFolder(all, folder))}
              >
                Remove
              </button>
            </li>
          ))}
        </ol>
        <button
          type="button"
          onClick={async () => {
            const picked = await onPick();
            if (picked !== null) setFolders(all => withFolder(all, picked));
          }}
        >
          Add folder
        </button>
      </fieldset>
      <div className="actions">
        <button type="submit" disabled={baseBranch === ''}>
          {adding ? 'Add' : 'Create'}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
