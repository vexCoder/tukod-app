import type {
  ProjectRecord,
  ProjectRepository,
  RuleRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import {ProjectNotFoundError} from './project.errors';
import {BlankRuleTextError, RuleNotFoundError} from './rule.errors';
import {RuleService} from './rule.service';

const project: ProjectRecord = {
  id: 'p1',
  name: 'linkhq',
  path: '/work/linkhq',
  baseBranch: 'dev',
  facts: [],
  createdAt: new Date(0),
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
  const ruleRepository = {
    createRule: vi
      .fn<RuleRepository['createRule']>()
      .mockImplementation(rule =>
        Promise.resolve({id: 'r1', ...rule, position: 1}),
      ),
    getRule: vi.fn<RuleRepository['getRule']>().mockResolvedValue(null),
    listRulesByProject: vi
      .fn<RuleRepository['listRulesByProject']>()
      .mockResolvedValue([]),
    updateRule: vi.fn<RuleRepository['updateRule']>().mockResolvedValue(true),
    deleteRule: vi.fn<RuleRepository['deleteRule']>().mockResolvedValue(true),
  };
  const service = new RuleService({
    projectRepository: projectRepository as unknown as ProjectRepository,
    ruleRepository,
  });
  return {ruleRepository, service};
}

describe('addRule', () => {
  it('saves the text and why, trimmed, on its project', async () => {
    const {ruleRepository, service} = setup();

    const rule = await service.addRule('p1', {
      text: ' Never call Xero ',
      why: ' It is production \n',
    });

    expect(rule).toEqual({
      id: 'r1',
      projectId: 'p1',
      text: 'Never call Xero',
      why: 'It is production',
      position: 1,
    });
    expect(ruleRepository.createRule).toHaveBeenCalledWith({
      projectId: 'p1',
      text: 'Never call Xero',
      why: 'It is production',
    });
  });

  it('allows an empty why', async () => {
    const {service} = setup();

    expect(
      (await service.addRule('p1', {text: 'Keep it short', why: ' '})).why,
    ).toBe('');
  });

  it('refuses blank text or a missing project, and saves nothing', async () => {
    const {ruleRepository, service} = setup();

    await expect(
      service.addRule('p1', {text: '  ', why: 'x'}),
    ).rejects.toStrictEqual(new BlankRuleTextError());
    await expect(
      service.addRule('nope', {text: 'x', why: 'y'}),
    ).rejects.toStrictEqual(new ProjectNotFoundError('nope'));
    expect(ruleRepository.createRule).not.toHaveBeenCalled();
  });
});

describe('updateRule', () => {
  it('saves only what it is given, trimmed', async () => {
    const {ruleRepository, service} = setup();

    await service.updateRule('r1', {why: ' Now this '});
    expect(ruleRepository.updateRule).toHaveBeenLastCalledWith('r1', {
      why: 'Now this',
    });

    await service.updateRule('r1', {text: ' Only the text '});
    expect(ruleRepository.updateRule).toHaveBeenLastCalledWith('r1', {
      text: 'Only the text',
    });

    await service.updateRule('r1', {text: ' New ', why: ''});
    expect(ruleRepository.updateRule).toHaveBeenLastCalledWith('r1', {
      text: 'New',
      why: '',
    });
  });

  it('refuses blank text, and a rule that does not exist', async () => {
    const {ruleRepository, service} = setup();

    await expect(service.updateRule('r1', {text: ''})).rejects.toStrictEqual(
      new BlankRuleTextError(),
    );
    expect(ruleRepository.updateRule).not.toHaveBeenCalled();

    ruleRepository.updateRule.mockResolvedValue(false);
    await expect(service.updateRule('nope', {why: 'x'})).rejects.toStrictEqual(
      new RuleNotFoundError('nope'),
    );
  });
});

describe('removeRule', () => {
  it('deletes the rule, and refuses one that does not exist', async () => {
    const {ruleRepository, service} = setup();

    await service.removeRule('r1');
    expect(ruleRepository.deleteRule).toHaveBeenCalledWith('r1');

    ruleRepository.deleteRule.mockResolvedValue(false);
    await expect(service.removeRule('nope')).rejects.toStrictEqual(
      new RuleNotFoundError('nope'),
    );
  });
});
