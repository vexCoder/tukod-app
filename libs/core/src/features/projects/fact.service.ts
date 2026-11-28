import type {Fact, ProjectRepository, TagRepository} from '@tukod/infra-db';
import {ProjectNotFoundError} from './project.errors';
import {TagNotFoundError} from './tag.errors';
import {
  BlankFactLabelError,
  FactNotFoundError,
  InvalidFactKeyError,
} from './fact.errors';

export interface FactServiceDeps {
  projectRepository: ProjectRepository;
  tagRepository: TagRepository;
}

export interface FactInput {
  key: string;
  label: string;
  value: string;
  /** Tags of the same project. None means the fact applies to everything. */
  tagIds?: string[];
}

/** `section` or `section.name…`: lower-case words, digits and hyphens. */
const KEY = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/;

/**
 * A project's facts: its summary, language, commands, folders and so on. The
 * part of the key before the first dot says which section a fact shows in.
 */
export class FactService {
  private readonly projectRepository: ProjectRepository;
  private readonly tagRepository: TagRepository;

  constructor({projectRepository, tagRepository}: FactServiceDeps) {
    this.projectRepository = projectRepository;
    this.tagRepository = tagRepository;
  }

  /** Adds the fact, or replaces the one with its key and keeps its place. */
  async setFact(projectId: string, input: FactInput): Promise<Fact> {
    const fact = await this.checked(projectId, input);
    const found = await this.projectRepository.updateFacts(projectId, facts =>
      facts.some(f => f.key === fact.key)
        ? facts.map(f => (f.key === fact.key ? fact : f))
        : [...facts, fact],
    );
    if (!found) throw new ProjectNotFoundError(projectId);
    return fact;
  }

  async removeFact(projectId: string, key: string): Promise<void> {
    let removed = false;
    const found = await this.projectRepository.updateFacts(projectId, facts => {
      const kept = facts.filter(f => f.key !== key);
      removed = kept.length < facts.length;
      return kept;
    });
    if (!found) throw new ProjectNotFoundError(projectId);
    if (!removed) throw new FactNotFoundError(key);
  }

  private async checked(projectId: string, input: FactInput): Promise<Fact> {
    if (!KEY.test(input.key)) throw new InvalidFactKeyError(input.key);
    const label = input.label.trim();
    if (label === '') throw new BlankFactLabelError();

    const tagIds = [...new Set(input.tagIds ?? [])];
    for (const tagId of tagIds) {
      const tag = await this.tagRepository.getTag(tagId);
      if (tag?.projectId !== projectId) throw new TagNotFoundError(tagId);
    }
    return {key: input.key, label, value: input.value.trim(), tagIds};
  }
}
