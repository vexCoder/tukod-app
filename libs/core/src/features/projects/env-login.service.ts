import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import type {
  EnvLoginPick,
  ProjectRecord,
  ProjectRepository,
} from '@tukod/infra-db';
import type {Git} from '@tukod/infra-git';
import {EnvLoginNotLocalError} from './env-login.errors';
import {connectsElsewhere, loginsIn, withPicks} from './env-logins';
import {ProjectNotFoundError} from './project.errors';

export interface EnvLoginServiceDeps {
  projectRepository: ProjectRepository;
  git: Pick<Git, 'ignoredEnvFiles'>;
}

/** A name in the project's .env files that connects to another computer. Never what it is set to. */
export interface EnvLogin {
  name: string;
  /** The files it is in, by path from the project's folder. */
  files: string[];
  /** What was picked for it; `null` until something is, and tasks go without it. */
  choice: EnvLoginPick['choice'] | null;
  /** What goes in its place, for `local`. */
  local: string | null;
}

/**
 * What a project's git-ignored .env files connect to on other computers, and
 * what its tasks get of it: nothing, until the person picks otherwise. So an
 * agent that starts the app doesn't reach a live database by itself.
 */
export class EnvLoginService {
  private readonly projectRepository: ProjectRepository;
  private readonly git: Pick<Git, 'ignoredEnvFiles'>;

  constructor({projectRepository, git}: EnvLoginServiceDeps) {
    this.projectRepository = projectRepository;
    this.git = git;
  }

  /** Those its files have now, in the order they are there. */
  async listLogins(projectId: string): Promise<EnvLogin[]> {
    const project = await this.project(projectId);
    const logins = new Map<string, EnvLogin>();
    for (const {file, text} of await this.files(project)) {
      for (const name of loginsIn(text)) {
        const known = logins.get(name);
        if (known) {
          known.files.push(file);
          continue;
        }
        const pick = project.envLogins.find(p => p.name === name);
        logins.set(name, {
          name,
          files: [file],
          choice: pick?.choice ?? null,
          local: pick?.local ?? null,
        });
      }
    }
    return [...logins.values()];
  }

  /**
   * Keeps what was picked for each name given; the others stay as they were.
   * Tasks made from now on get their files so. One to be on this computer
   * must say what, and be on it.
   */
  async pickLogins(
    projectId: string,
    picks: readonly EnvLoginPick[],
  ): Promise<void> {
    const project = await this.project(projectId);
    const picked = picks.map(({name, choice, local}): EnvLoginPick => {
      if (choice !== 'local') return {name, choice, local: null};
      const value = local?.trim() ?? '';
      if (
        value === '' ||
        /[\r\n]/.test(value) ||
        connectsElsewhere(name, value)
      ) {
        throw new EnvLoginNotLocalError(name);
      }
      return {name, choice, local: value};
    });
    const names = new Set(picked.map(({name}) => name));
    await this.projectRepository.updateProject(projectId, {
      envLogins: [
        ...project.envLogins.filter(({name}) => !names.has(name)),
        ...picked,
      ],
    });
  }

  /** Copies the project's .env files to a task's folder, as was picked. */
  async copyFiles(project: ProjectRecord, folder: string): Promise<void> {
    for (const {file, text} of await this.files(project)) {
      const target = join(folder, file);
      await mkdir(dirname(target), {recursive: true});
      await writeFile(target, withPicks(text, project.envLogins));
    }
  }

  /**
   * The project's own files that have what its tasks go without, each a full
   * path: a task's agent isn't to read them, or it has it after all.
   */
  async heldBack(projectId: string): Promise<string[]> {
    const project = await this.project(projectId);
    return (await this.files(project))
      .filter(({text}) => withPicks(text, project.envLogins) !== text)
      .map(({file}) => join(project.path, file));
  }

  private async files(
    project: ProjectRecord,
  ): Promise<Array<{file: string; text: string}>> {
    const files: Array<{file: string; text: string}> = [];
    for (const file of await this.git.ignoredEnvFiles(project.path)) {
      const text = await readFile(join(project.path, file), 'utf8');
      files.push({file, text});
    }
    return files;
  }

  private async project(id: string): Promise<ProjectRecord> {
    const project = await this.projectRepository.getProject(id);
    if (project === null) throw new ProjectNotFoundError(id);
    return project;
  }
}
