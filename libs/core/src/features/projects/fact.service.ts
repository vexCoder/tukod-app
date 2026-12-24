import type {
  FactRecord,
  FactRepository,
  ProjectRepository,
  LabelRepository,
} from '@tukod/infra-db';
import {
  BlankFactLabelError,
  FactNotFoundError,
  InvalidFactKeyError,
} from './fact.errors';
import {ProjectNotFoundError} from './project.errors';
import {LabelNotFoundError} from './label.errors';

export interface FactServiceDeps {
  projectRepository: ProjectRepository;
  factRepository: FactRepository;
  labelRepository: LabelRepository;
}

export interface FactInput {
  key: string;
  label: string;
  value: string;
  /** Labels of the same project. None means the fact applies to everything. */
  labelIds?: string[];
}

/** `section` or `section.name…`: lower-case words, digits and hyphens. */
const KEY = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/;

/**
 * A project's facts: its summary, language, commands, folders, rules and so
 * on. The part of the key before the first dot says which section a fact is
 * in; a rule every agent must follow is in the `rule` section.
 */
export class FactService {
  private readonly projectRepository: ProjectRepository;
  private readonly factRepository: FactRepository;
  private readonly labelRepository: LabelRepository;

  constructor({
    projectRepository,
    factRepository,
    labelRepository,
  }: FactServiceDeps) {
    this.projectRepository = projectRepository;
    this.factRepository = factRepository;
    this.labelRepository = labelRepository;
  }

  /** In their order. */
  listFacts(projectId: string): Promise<FactRecord[]> {
    return this.factRepository.listFactsByProject(projectId);
  }

  /** Adds the fact, or replaces the one with its key and keeps its place. */
  async setFact(projectId: string, input: FactInput): Promise<FactRecord> {
    if (!KEY.test(input.key)) throw new InvalidFactKeyError(input.key);
    const label = input.label.trim();
    if (label === '') throw new BlankFactLabelError();
    if ((await this.projectRepository.getProject(projectId)) === null) {
      throw new ProjectNotFoundError(projectId);
    }

    const labelIds = [...new Set(input.labelIds ?? [])];
    for (const labelId of labelIds) {
      const label = await this.labelRepository.getLabel(labelId);
      if (label?.projectId !== projectId) throw new LabelNotFoundError(labelId);
    }
    return this.factRepository.upsertFact({
      projectId,
      key: input.key,
      label,
      value: input.value.trim(),
      labelIds,
    });
  }

  async removeFact(projectId: string, key: string): Promise<void> {
    const fact = await this.factRepository.getFactByKey(projectId, key);
    if (fact === null || !(await this.factRepository.deleteFact(fact.id))) {
      throw new FactNotFoundError(key);
    }
  }
}
