import {readFile, stat} from 'node:fs/promises';
import {join} from 'node:path';
import type {
  FileVersionInfo,
  FileVersionRecord,
  FileVersionRepository,
  ProjectFileRecord,
  ProjectFileRepository,
  ProjectRecord,
  ProjectRepository,
} from '@tukod/infra-db';
import type {Git} from '@tukod/infra-git';
import {ProjectNotFoundError} from '../projects/project.errors';
import {
  EnvFileError,
  FileTooLargeError,
  FileVersionNotFoundError,
  NoFileThereError,
  NotIgnoredError,
  ProjectFileNotFoundError,
  ProjectFileTakenError,
  VersionInUseError,
} from './files.errors';
import {checkedName, isEnvFile, pathInProject} from './naming';
import type {TaskFilesService} from './task-files.service';

/** The largest file kept as a version, in bytes. */
const LARGEST = 10 * 1024 * 1024;

export interface ProjectFileServiceDeps {
  projectRepository: ProjectRepository;
  projectFileRepository: ProjectFileRepository;
  fileVersionRepository: FileVersionRepository;
  git: Pick<Git, 'isIgnored'>;
  taskFilesService: Pick<
    TaskFilesService,
    'versionChanged' | 'tasksWithVersion'
  >;
}

/** One of the project's files, with its versions by name. */
export interface ProjectFile extends ProjectFileRecord {
  /** Whether the project has one of its own there, which is Default. */
  inProject: boolean;
  versions: FileVersionInfo[];
}

/** What a new version has in it: another version's, `null` for Default's, a file's from the computer, or text. */
export type VersionSource =
  | {copyOf: string | null}
  | {upload: string}
  | {text: string};

/** What is in a version. */
export interface FileContent {
  /** `null` for one that isn't text. */
  text: string | null;
  /** In bytes. */
  size: number;
}

/**
 * The files git ignores that a project's tasks get in their folders, each by
 * its path, with the versions a task can have in place of the project's own.
 * That one is Default, and is only ever read.
 */
export class ProjectFileService {
  private readonly projectRepository: ProjectRepository;
  private readonly projectFileRepository: ProjectFileRepository;
  private readonly fileVersionRepository: FileVersionRepository;
  private readonly git: Pick<Git, 'isIgnored'>;
  private readonly taskFilesService: Pick<
    TaskFilesService,
    'versionChanged' | 'tasksWithVersion'
  >;

  constructor({
    projectRepository,
    projectFileRepository,
    fileVersionRepository,
    git,
    taskFilesService,
  }: ProjectFileServiceDeps) {
    this.projectRepository = projectRepository;
    this.projectFileRepository = projectFileRepository;
    this.fileVersionRepository = fileVersionRepository;
    this.git = git;
    this.taskFilesService = taskFilesService;
  }

  /** By path. */
  async listFiles(projectId: string): Promise<ProjectFile[]> {
    const project = await this.project(projectId);
    const files =
      await this.projectFileRepository.listFilesByProject(projectId);
    return Promise.all(files.map(file => this.fileOf(project, file)));
  }

  /**
   * Adds a file by its path, whether or not the project has one there yet.
   * New tasks get it. One git keeps, or a .env file, is refused.
   */
  async addFile(projectId: string, typed: string): Promise<ProjectFile> {
    const project = await this.project(projectId);
    const path = pathInProject(project.path, typed);
    if (isEnvFile(path)) throw new EnvFileError(path);
    const files =
      await this.projectFileRepository.listFilesByProject(projectId);
    if (files.some(file => file.path === path)) {
      throw new ProjectFileTakenError(path);
    }
    const found = await stat(join(project.path, path)).catch(() => null);
    if (found?.isDirectory()) throw new NoFileThereError(path);
    if (!(await this.git.isIgnored(project.path, path))) {
      throw new NotIgnoredError(path);
    }
    return this.fileOf(
      project,
      await this.projectFileRepository.createFile({projectId, path}),
    );
  }

  /** Takes the file off the list, with its versions. The project's own stays where it is. */
  async removeFile(fileId: string): Promise<void> {
    const file = await this.file(fileId);
    const versions = await this.fileVersionRepository.listVersionsByFile(
      file.id,
    );
    for (const version of versions) await this.unused(file, version);
    await this.projectFileRepository.deleteFile(fileId);
  }

  async addVersion(
    fileId: string,
    name: string,
    source: VersionSource,
  ): Promise<FileVersionInfo> {
    const file = await this.file(fileId);
    const versions = await this.fileVersionRepository.listVersionsByFile(
      file.id,
    );
    const checked = checkedName(
      name,
      versions.map(version => version.name),
    );
    const content =
      'copyOf' in source
        ? await this.contentOf(file, source.copyOf)
        : await given(source);
    const {content: _, ...version} =
      await this.fileVersionRepository.createVersion({
        fileId,
        name: checked,
        content,
      });
    return {...version, size: content.byteLength};
  }

  async renameVersion(versionId: string, name: string): Promise<void> {
    const version = await this.version(versionId);
    const versions = await this.fileVersionRepository.listVersionsByFile(
      version.fileId,
    );
    await this.fileVersionRepository.updateVersion(versionId, {
      name: checkedName(
        name,
        versions.filter(({id}) => id !== versionId).map(other => other.name),
      ),
    });
  }

  /** Replaces what is in it, with a file from the computer or with text, for the tasks that have it too. */
  async saveVersion(
    versionId: string,
    content: {upload: string} | {text: string},
  ): Promise<void> {
    const {fileId} = await this.version(versionId);
    await this.fileVersionRepository.updateVersion(versionId, {
      content: await given(content),
    });
    await this.taskFilesService.versionChanged(fileId, versionId);
  }

  /** What is in a version; in the project's own for `null`. */
  async readVersion(
    fileId: string,
    versionId: string | null,
  ): Promise<FileContent> {
    const content = await this.contentOf(await this.file(fileId), versionId);
    return {text: textOf(content), size: content.byteLength};
  }

  /** Refused while a task that isn't archived has it: it would get Default without a word. */
  async removeVersion(versionId: string): Promise<void> {
    const version = await this.version(versionId);
    await this.unused(await this.file(version.fileId), version);
    await this.fileVersionRepository.deleteVersion(versionId);
  }

  private async fileOf(
    project: ProjectRecord,
    file: ProjectFileRecord,
  ): Promise<ProjectFile> {
    const found = await stat(join(project.path, file.path)).catch(() => null);
    return {
      ...file,
      inProject: found?.isFile() ?? false,
      versions: await this.fileVersionRepository.listVersionsByFile(file.id),
    };
  }

  private async contentOf(
    file: ProjectFileRecord,
    versionId: string | null,
  ): Promise<Uint8Array> {
    if (versionId === null) {
      const project = await this.project(file.projectId);
      return readWhole(join(project.path, file.path));
    }
    const version = await this.version(versionId);
    if (version.fileId !== file.id) {
      throw new FileVersionNotFoundError(versionId);
    }
    return version.content;
  }

  private async unused(
    {projectId}: ProjectFileRecord,
    {id, name}: {id: string; name: string},
  ): Promise<void> {
    const tasks = await this.taskFilesService.tasksWithVersion(projectId, id);
    if (tasks.length > 0) throw new VersionInUseError(name, tasks);
  }

  private async file(id: string): Promise<ProjectFileRecord> {
    const file = await this.projectFileRepository.getFile(id);
    if (file === null) throw new ProjectFileNotFoundError(id);
    return file;
  }

  private async version(id: string): Promise<FileVersionRecord> {
    const version = await this.fileVersionRepository.getVersion(id);
    if (version === null) throw new FileVersionNotFoundError(id);
    return version;
  }

  private async project(id: string): Promise<ProjectRecord> {
    const project = await this.projectRepository.getProject(id);
    if (project === null) throw new ProjectNotFoundError(id);
    return project;
  }
}

/** What is in a file from the computer, or the text. */
async function given(
  source: {upload: string} | {text: string},
): Promise<Uint8Array> {
  return 'upload' in source
    ? readWhole(source.upload)
    : Buffer.from(source.text, 'utf8');
}

/** A file whole. One that isn't there, or is too large to keep, is refused. */
async function readWhole(path: string): Promise<Uint8Array> {
  const found = await stat(path).catch(() => null);
  if (!found?.isFile()) throw new NoFileThereError(path);
  if (found.size > LARGEST) throw new FileTooLargeError(path);
  return readFile(path);
}

/** The bytes as text, or `null` if they aren't any. */
function textOf(content: Uint8Array): string | null {
  if (content.includes(0)) return null;
  try {
    // A mark at its start stays, so saving it back changes nothing else.
    return new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(
      content,
    );
  } catch {
    return null;
  }
}
