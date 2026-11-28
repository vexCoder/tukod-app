import type {
  ColumnRecord,
  ColumnRepository,
  ProjectRepository,
} from '@tukod/infra-db';
import {ProjectNotFoundError} from '../projects/project.errors';

export interface ColumnServiceDeps {
  projectRepository: ProjectRepository;
  columnRepository: ColumnRepository;
}

/**
 * A project's board columns, the same for every task. A work item in the
 * first column hasn't started, and one in the last is done. A board has no
 * columns until some are added.
 */
export class ColumnService {
  private readonly projectRepository: ProjectRepository;
  private readonly columnRepository: ColumnRepository;

  constructor({projectRepository, columnRepository}: ColumnServiceDeps) {
    this.projectRepository = projectRepository;
    this.columnRepository = columnRepository;
  }

  /** Left to right. None if the board has none yet. */
  async listColumns(projectId: string): Promise<ColumnRecord[]> {
    if ((await this.projectRepository.getProject(projectId)) === null) {
      throw new ProjectNotFoundError(projectId);
    }
    return this.columnRepository.listColumnsByProject(projectId);
  }
}
