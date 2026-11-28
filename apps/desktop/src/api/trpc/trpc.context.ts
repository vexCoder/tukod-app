import type {
  FactService,
  ProjectService,
  SessionService,
  TagService,
} from '@tukod/core';

/** Asks the person for a folder. Each platform brings its own, like Electron's dialog. */
export interface FolderPicker {
  /** `null` if they cancel. */
  pickFolder(): Promise<string | null>;
}

/** Where the API writes what happened, one line per call. */
export interface Logger {
  info(line: string): void;
  /** A real failure, with the error that caused it. */
  error(line: string, error: unknown): void;
}

/**
 * What every procedure can use, by the same names the services ask for in
 * their constructors. Main passes the container's cradle as this.
 */
export interface ApiContext {
  projectService: ProjectService;
  factService: FactService;
  tagService: TagService;
  sessionService: SessionService;
  folderPicker: FolderPicker;
  logger: Logger;
}
