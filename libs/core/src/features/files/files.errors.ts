// What the envs and files services refuse to do, one class per reason.

/** No env has that id or name. */
export class EnvNotFoundError extends Error {
  override readonly name = 'EnvNotFoundError';

  constructor(readonly env: string) {
    super(`There is no env "${env}".`);
  }
}

/** The project has no such file listed. */
export class ProjectFileNotFoundError extends Error {
  override readonly name = 'ProjectFileNotFoundError';

  constructor(readonly file: string) {
    super(`"${file}" isn't one of the project's files here.`);
  }
}

/** The file has no such version. */
export class FileVersionNotFoundError extends Error {
  override readonly name = 'FileVersionNotFoundError';

  constructor(readonly version: string) {
    super(`There is no version "${version}".`);
  }
}

/** The name is empty, or only spaces. */
export class BlankVersionNameError extends Error {
  override readonly name = 'BlankVersionNameError';

  constructor() {
    super('It needs a name.');
  }
}

/** There is one by that name already; Default always is. */
export class VersionNameTakenError extends Error {
  override readonly name = 'VersionNameTakenError';

  constructor(readonly taken: string) {
    super(`There is already one called "${taken}".`);
  }
}

/** Tasks that aren't archived have it. */
export class VersionInUseError extends Error {
  override readonly name = 'VersionInUseError';

  constructor(
    readonly version: string,
    readonly tasks: string[],
  ) {
    super(
      `${tasks.join(', ')} ${tasks.length === 1 ? 'has' : 'have'} ${version}. Pick another there first.`,
    );
  }
}

/** The path leads out of the project's folder, or into its .git. */
export class OutsideProjectError extends Error {
  override readonly name = 'OutsideProjectError';

  constructor(readonly path: string) {
    super(`"${path}" isn't a file in the project's folder.`);
  }
}

/** Git keeps the file, or would add it, so another version of it would be a change. */
export class NotIgnoredError extends Error {
  override readonly name = 'NotIgnoredError';

  constructor(readonly path: string) {
    super(
      `Git doesn't ignore ${path}, so another version of it would show as a change of the task. Add it to .gitignore first.`,
    );
  }
}

/** An env only has files named .env, or .env. and more. */
export class NotAnEnvFileError extends Error {
  override readonly name = 'NotAnEnvFileError';

  constructor(readonly path: string) {
    super(`${path} isn't a .env file.`);
  }
}

/** A .env file is an env's, not a file of its own. */
export class EnvFileError extends Error {
  override readonly name = 'EnvFileError';

  constructor(readonly path: string) {
    super(`${path} is on the Env page.`);
  }
}

/** Default is the project's own, which tukod only reads. */
export class DefaultReadOnlyError extends Error {
  override name = 'DefaultReadOnlyError';

  constructor() {
    super(
      "Default is the project's own: it changes in the project's folder. Duplicate it to have one to change.",
    );
  }
}

/** A line of a .env file can't have that name. */
export class LineNameError extends Error {
  override name = 'LineNameError';

  constructor(name: string) {
    super(
      `"${name}" can't name a line: use letters, digits and _, like DB_HOST.`,
    );
  }
}

/** The project's files have that path already. */
export class ProjectFileTakenError extends Error {
  override readonly name = 'ProjectFileTakenError';

  constructor(readonly path: string) {
    super(`${path} is already here.`);
  }
}

/** There is no file there to read. */
export class NoFileThereError extends Error {
  override readonly name = 'NoFileThereError';

  constructor(readonly path: string) {
    super(`There is no file at ${path}.`);
  }
}

/** A version is kept in tukod's own data, so it can only be so large. */
export class FileTooLargeError extends Error {
  override readonly name = 'FileTooLargeError';

  constructor(readonly path: string) {
    super(`${path} is larger than 10 MB.`);
  }
}

/** A file sent with a message is copied into tukod's own data, so it can only be so large. */
export class SentFileTooLargeError extends Error {
  override readonly name = 'SentFileTooLargeError';

  constructor(readonly file: string) {
    super(`${file} is over 50 MB.`);
  }
}

/** No file sent with a message is there, or not one of that chat or task. */
export class SentFileNotFoundError extends Error {
  override readonly name = 'SentFileNotFoundError';

  constructor(readonly path: string) {
    super(`There is no file at ${path} anymore.`);
  }
}
