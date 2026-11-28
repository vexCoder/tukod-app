import type {
  ProjectRepository,
  TagRecord,
  TagRepository,
} from '@tukod/infra-db';
import {ProjectNotFoundError} from './project.errors';
import {
  BlankTagNameError,
  TagNameTakenError,
  TagNotFoundError,
} from './tag.errors';

export interface TagServiceDeps {
  projectRepository: ProjectRepository;
  tagRepository: TagRepository;
}

/** A project's tags. Facts, and later work items, are tagged with them. */
export class TagService {
  private readonly projectRepository: ProjectRepository;
  private readonly tagRepository: TagRepository;

  constructor({projectRepository, tagRepository}: TagServiceDeps) {
    this.projectRepository = projectRepository;
    this.tagRepository = tagRepository;
  }

  /** By name, ignoring case. */
  listTags(projectId: string): Promise<TagRecord[]> {
    return this.tagRepository.listTagsByProject(projectId);
  }

  async addTag(projectId: string, name: string): Promise<TagRecord> {
    const tagName = checkedName(name);
    if ((await this.projectRepository.getProject(projectId)) === null) {
      throw new ProjectNotFoundError(projectId);
    }
    if ((await this.tagRepository.getTagByName(projectId, tagName)) !== null) {
      throw new TagNameTakenError(tagName);
    }
    return this.tagRepository.createTag({projectId, name: tagName});
  }

  /** Facts keep the tag, since they point at it by id. */
  async renameTag(id: string, name: string): Promise<void> {
    const tagName = checkedName(name);
    const tag = await this.tagRepository.getTag(id);
    if (tag === null) throw new TagNotFoundError(id);
    const holder = await this.tagRepository.getTagByName(
      tag.projectId,
      tagName,
    );
    if (holder !== null && holder.id !== id) {
      throw new TagNameTakenError(tagName);
    }
    await this.tagRepository.updateTag(id, {name: tagName});
  }

  /** Also takes the tag off every fact that has it. */
  async removeTag(id: string): Promise<void> {
    if (!(await this.tagRepository.deleteTag(id))) {
      throw new TagNotFoundError(id);
    }
  }
}

/** A tag's name, trimmed. A blank name is refused. */
function checkedName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') throw new BlankTagNameError();
  return trimmed;
}
