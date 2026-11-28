import type {
  ColumnRecord,
  ColumnRepository,
  ProjectRecord,
  ProjectRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import {ProjectNotFoundError} from '../projects/project.errors';
import {ColumnService} from './column.service';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const project: ProjectRecord = {
  id: 'p1',
  name: 'tukod',
  key: 'TUK',
  path: '/work/tukod',
  baseBranch: 'dev',
  ...stamped,
};

/** Mocks that answer the way the real repositories do: `p1` is the only project. */
function setup(names: string[] = []) {
  const columns: ColumnRecord[] = names.map((name, at) => ({
    id: `c${at + 1}`,
    projectId: 'p1',
    name,
    position: at + 1,
    ...stamped,
  }));
  const projectRepository = {
    getProject: vi
      .fn<ProjectRepository['getProject']>()
      .mockImplementation(id => Promise.resolve(id === 'p1' ? project : null)),
  };
  const columnRepository = {
    listColumnsByProject: vi
      .fn<ColumnRepository['listColumnsByProject']>()
      .mockImplementation(projectId =>
        Promise.resolve(columns.filter(c => c.projectId === projectId)),
      ),
  };
  // ColumnService only uses these methods, so only those are mocked.
  const service = new ColumnService({
    projectRepository: projectRepository as unknown as ProjectRepository,
    columnRepository: columnRepository as unknown as ColumnRepository,
  });
  return {service, columnRepository};
}

describe('listColumns', () => {
  it("gives the project's columns, left to right", async () => {
    const {service, columnRepository} = setup(['Backlog', 'Shipped']);

    expect((await service.listColumns('p1')).map(c => c.name)).toEqual([
      'Backlog',
      'Shipped',
    ]);
    expect(columnRepository.listColumnsByProject).toHaveBeenCalledWith('p1');
  });

  it('gives none, and makes none, for a board that has none', async () => {
    const {service} = setup();

    expect(await service.listColumns('p1')).toEqual([]);
  });

  it('refuses a project that does not exist', async () => {
    const {service, columnRepository} = setup();

    await expect(service.listColumns('nope')).rejects.toStrictEqual(
      new ProjectNotFoundError('nope'),
    );
    expect(columnRepository.listColumnsByProject).not.toHaveBeenCalled();
  });
});
