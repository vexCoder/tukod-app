import type {
  ProjectRepository,
  RuleChanges,
  RuleRecord,
  RuleRepository,
} from '@tukod/infra-db';
import {ProjectNotFoundError} from './project.errors';
import {BlankRuleTextError, RuleNotFoundError} from './rule.errors';

export interface RuleServiceDeps {
  projectRepository: ProjectRepository;
  ruleRepository: RuleRepository;
}

export interface RuleInput {
  text: string;
  /** Why the rule exists. May be empty. */
  why: string;
}

/** A project's rules. Every session gets them, and Review checks them. */
export class RuleService {
  private readonly projectRepository: ProjectRepository;
  private readonly ruleRepository: RuleRepository;

  constructor({projectRepository, ruleRepository}: RuleServiceDeps) {
    this.projectRepository = projectRepository;
    this.ruleRepository = ruleRepository;
  }

  /** In their order. */
  listRules(projectId: string): Promise<RuleRecord[]> {
    return this.ruleRepository.listRulesByProject(projectId);
  }

  /** Adds the rule at the end of the project's list. */
  async addRule(projectId: string, rule: RuleInput): Promise<RuleRecord> {
    const text = checkedText(rule.text);
    if ((await this.projectRepository.getProject(projectId)) === null) {
      throw new ProjectNotFoundError(projectId);
    }
    return this.ruleRepository.createRule({
      projectId,
      text,
      why: rule.why.trim(),
    });
  }

  /** Changes only what it's given. */
  async updateRule(id: string, rule: Partial<RuleInput>): Promise<void> {
    const changes: RuleChanges = {};
    if (rule.text !== undefined) changes.text = checkedText(rule.text);
    if (rule.why !== undefined) changes.why = rule.why.trim();
    if (!(await this.ruleRepository.updateRule(id, changes))) {
      throw new RuleNotFoundError(id);
    }
  }

  async removeRule(id: string): Promise<void> {
    if (!(await this.ruleRepository.deleteRule(id))) {
      throw new RuleNotFoundError(id);
    }
  }
}

/** A rule's text, trimmed. Blank text is refused. */
function checkedText(text: string): string {
  const trimmed = text.trim();
  if (trimmed === '') throw new BlankRuleTextError();
  return trimmed;
}
