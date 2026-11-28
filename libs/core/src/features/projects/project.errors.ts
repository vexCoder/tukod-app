// What ProjectService refuses to do, one class per reason. Anything else it
// throws, like git missing or a broken database, is a real failure.

/** The folder isn't inside a git repo, so it can't be added. */
export class NotAGitRepoError extends Error {
  override readonly name = 'NotAGitRepoError';

  constructor(readonly folder: string) {
    super(`${folder} is not in a git repo.`);
  }
}

/** The folder is already inside a git repo, so it can't be created. */
export class AlreadyAGitRepoError extends Error {
  override readonly name = 'AlreadyAGitRepoError';

  constructor(readonly folder: string) {
    super(`${folder} is already in a git repo. Add it instead.`);
  }
}

/** The repo is already a project. */
export class ProjectAlreadyAddedError extends Error {
  override readonly name = 'ProjectAlreadyAddedError';

  constructor(readonly path: string) {
    super(`${path} is already a project.`);
  }
}

/** The repo has no branch by that name. */
export class UnknownBaseBranchError extends Error {
  override readonly name = 'UnknownBaseBranchError';

  constructor(
    readonly repo: string,
    readonly branch: string,
  ) {
    super(`${repo} has no branch "${branch}".`);
  }
}

/** The name is empty, or only spaces. */
export class BlankProjectNameError extends Error {
  override readonly name = 'BlankProjectNameError';

  constructor() {
    super('A project needs a name.');
  }
}

/** No project has that id. */
export class ProjectNotFoundError extends Error {
  override readonly name = 'ProjectNotFoundError';

  constructor(readonly id: string) {
    super(`There is no project "${id}".`);
  }
}
