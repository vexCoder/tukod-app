import type {
  ProjectRecord,
  ProjectRepository,
  LabelRecord,
  LabelRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import {ProjectNotFoundError} from './project.errors';
import {
  BlankLabelNameError,
  LabelNameTakenError,
  LabelNotFoundError,
} from './label.errors';
import {LabelService} from './label.service';

const project: ProjectRecord = {
  id: 'p1',
  name: 'linkhq',
  key: 'LIN',
  path: '/work/linkhq',
  folders: [],
  baseBranch: 'dev',
  workflowId: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};
const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};
const dbLabel: LabelRecord = {
  id: 't1',
  projectId: 'p1',
  name: 'db',
  ...stamped,
};

/** Mocks that answer the way the real repositories do. */
function setup() {
  const projectRepository = {
    getProject: vi
      .fn<ProjectRepository['getProject']>()
      .mockImplementation(id =>
        Promise.resolve(id === project.id ? project : null),
      ),
  };
  const labelRepository = {
    createLabel: vi
      .fn<LabelRepository['createLabel']>()
      .mockImplementation(label =>
        Promise.resolve({id: 't9', ...label, ...stamped}),
      ),
    getLabel: vi
      .fn<LabelRepository['getLabel']>()
      .mockImplementation(id =>
        Promise.resolve(id === dbLabel.id ? dbLabel : null),
      ),
    getLabelByName: vi
      .fn<LabelRepository['getLabelByName']>()
      .mockImplementation((projectId, name) =>
        Promise.resolve(
          projectId === dbLabel.projectId && name === dbLabel.name
            ? dbLabel
            : null,
        ),
      ),
    listLabelsByProject: vi
      .fn<LabelRepository['listLabelsByProject']>()
      .mockResolvedValue([dbLabel]),
    updateLabel: vi
      .fn<LabelRepository['updateLabel']>()
      .mockResolvedValue(true),
    deleteLabel: vi
      .fn<LabelRepository['deleteLabel']>()
      .mockResolvedValue(true),
  };
  const service = new LabelService({
    projectRepository: projectRepository as unknown as ProjectRepository,
    labelRepository,
  });
  return {labelRepository, service};
}

describe('addLabel', () => {
  it('saves the name, trimmed, on its project', async () => {
    const {labelRepository, service} = setup();

    expect(await service.addLabel('p1', '  ui ')).toEqual({
      id: 't9',
      projectId: 'p1',
      name: 'ui',
      ...stamped,
    });
    expect(labelRepository.createLabel).toHaveBeenCalledWith({
      projectId: 'p1',
      name: 'ui',
    });
  });

  it('refuses a blank name, a missing project or a taken name', async () => {
    const {labelRepository, service} = setup();

    await expect(service.addLabel('p1', ' ')).rejects.toStrictEqual(
      new BlankLabelNameError(),
    );
    await expect(service.addLabel('nope', 'ui')).rejects.toStrictEqual(
      new ProjectNotFoundError('nope'),
    );
    await expect(service.addLabel('p1', ' db')).rejects.toStrictEqual(
      new LabelNameTakenError('db'),
    );
    expect(labelRepository.createLabel).not.toHaveBeenCalled();
  });
});

describe('renameLabel', () => {
  it('saves the new name, trimmed', async () => {
    const {labelRepository, service} = setup();

    await service.renameLabel('t1', ' database ');

    expect(labelRepository.updateLabel).toHaveBeenCalledWith('t1', {
      name: 'database',
    });
  });

  it('lets a label keep its own name', async () => {
    const {labelRepository, service} = setup();

    await service.renameLabel('t1', 'db');

    expect(labelRepository.updateLabel).toHaveBeenCalledWith('t1', {
      name: 'db',
    });
  });

  it("refuses a blank name, a missing label, or another label's name", async () => {
    const {labelRepository, service} = setup();
    labelRepository.getLabel.mockImplementation(id =>
      Promise.resolve(
        id === 't2'
          ? {id: 't2', projectId: 'p1', name: 'ui', ...stamped}
          : null,
      ),
    );

    await expect(service.renameLabel('t2', '')).rejects.toStrictEqual(
      new BlankLabelNameError(),
    );
    await expect(service.renameLabel('nope', 'x')).rejects.toStrictEqual(
      new LabelNotFoundError('nope'),
    );
    await expect(service.renameLabel('t2', 'db')).rejects.toStrictEqual(
      new LabelNameTakenError('db'),
    );
    expect(labelRepository.updateLabel).not.toHaveBeenCalled();
  });
});

describe('removeLabel', () => {
  it('deletes the label, and refuses one that does not exist', async () => {
    const {labelRepository, service} = setup();

    await service.removeLabel('t1');
    expect(labelRepository.deleteLabel).toHaveBeenCalledWith('t1');

    labelRepository.deleteLabel.mockResolvedValue(false);
    await expect(service.removeLabel('nope')).rejects.toStrictEqual(
      new LabelNotFoundError('nope'),
    );
  });
});
