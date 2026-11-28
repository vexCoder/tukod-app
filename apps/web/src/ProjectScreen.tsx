import {useEffect, useState} from 'react';
import {messageOf, type Api, type Project, type Rule, type Tag} from './api';
import {FactsPanel} from './facts.panel';
import {RulesPanel} from './rules.panel';
import {TagsPanel} from './tags.panel';

/** One project's details: its facts, rules and tags. */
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
  const [rules, setRules] = useState<Rule[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function refresh(): Promise<void> {
    const [loaded, loadedRules, loadedTags] = await Promise.all([
      api.projects.getProject.query({id: projectId}),
      api.projects.rules.listRules.query({projectId}),
      api.projects.tags.listTags.query({projectId}),
    ]);
    setProject(loaded);
    setRules(loadedRules);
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

      <FactsPanel
        facts={project.facts}
        tags={tags}
        onSave={fact =>
          change(() => api.projects.facts.setFact.mutate({projectId, ...fact}))
        }
        onRemove={key =>
          change(() => api.projects.facts.removeFact.mutate({projectId, key}))
        }
      />
      <RulesPanel
        rules={rules}
        onAdd={rule =>
          change(() => api.projects.rules.addRule.mutate({projectId, ...rule}))
        }
        onUpdate={(id, rule) =>
          change(() => api.projects.rules.updateRule.mutate({id, ...rule}))
        }
        onRemove={id =>
          change(() => api.projects.rules.removeRule.mutate({id}))
        }
      />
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
