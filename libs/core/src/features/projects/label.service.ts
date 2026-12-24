import type {
  ProjectRepository,
  LabelRecord,
  LabelRepository,
} from '@tukod/infra-db';
import {ProjectNotFoundError} from './project.errors';
import {
  BlankLabelNameError,
  LabelNameTakenError,
  LabelNotFoundError,
} from './label.errors';

export interface LabelServiceDeps {
  projectRepository: ProjectRepository;
  labelRepository: LabelRepository;
}

/** A project's labels. Facts, and later work items, are labelled with them. */
export class LabelService {
  private readonly projectRepository: ProjectRepository;
  private readonly labelRepository: LabelRepository;

  constructor({projectRepository, labelRepository}: LabelServiceDeps) {
    this.projectRepository = projectRepository;
    this.labelRepository = labelRepository;
  }

  /** By name, ignoring case. */
  listLabels(projectId: string): Promise<LabelRecord[]> {
    return this.labelRepository.listLabelsByProject(projectId);
  }

  async addLabel(projectId: string, name: string): Promise<LabelRecord> {
    const labelName = checkedName(name);
    if ((await this.projectRepository.getProject(projectId)) === null) {
      throw new ProjectNotFoundError(projectId);
    }
    if (
      (await this.labelRepository.getLabelByName(projectId, labelName)) !== null
    ) {
      throw new LabelNameTakenError(labelName);
    }
    return this.labelRepository.createLabel({projectId, name: labelName});
  }

  /** Facts keep the label, since they point at it by id. */
  async renameLabel(id: string, name: string): Promise<void> {
    const labelName = checkedName(name);
    const label = await this.labelRepository.getLabel(id);
    if (label === null) throw new LabelNotFoundError(id);
    const holder = await this.labelRepository.getLabelByName(
      label.projectId,
      labelName,
    );
    if (holder !== null && holder.id !== id) {
      throw new LabelNameTakenError(labelName);
    }
    await this.labelRepository.updateLabel(id, {name: labelName});
  }

  /** Also takes the label off every fact that has it. */
  async removeLabel(id: string): Promise<void> {
    if (!(await this.labelRepository.deleteLabel(id))) {
      throw new LabelNotFoundError(id);
    }
  }
}

/** A label's name, trimmed. A blank name is refused. */
function checkedName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') throw new BlankLabelNameError();
  return trimmed;
}
