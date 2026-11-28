import {
  FactService,
  ProjectService,
  RuleService,
  TagService,
} from '@tukod/core';
import {
  openDatabase,
  type Database,
  type ProjectRepository,
  type RuleRepository,
  type TagRepository,
} from '@tukod/infra-db';
import {Git} from '@tukod/infra-git';
import {
  asClass,
  asFunction,
  asValue,
  createContainer,
  InjectionMode,
  type AwilixContainer,
} from 'awilix';
import type {ApiContext, FolderPicker, Logger} from '../api/trpc/trpc.context';

/**
 * Everything the app wires together, by the name each part asks for. It holds
 * all of the API's context, so the cradle is what every tRPC call gets.
 */
export interface Cradle extends ApiContext {
  database: Database;
  git: Git;
  projectRepository: ProjectRepository;
  ruleRepository: RuleRepository;
  tagRepository: TagRepository;
}

export interface AppContainerOptions {
  databasePath: string;
  /** The platform's own, like Electron's dialog. */
  folderPicker: FolderPicker;
  logger: Logger;
}

/**
 * Opens the database file and wires the app's parts. `container.dispose()`
 * closes the database.
 */
export async function createAppContainer({
  databasePath,
  folderPicker,
  logger,
}: AppContainerOptions): Promise<AwilixContainer<Cradle>> {
  const database = await openDatabase({kind: 'sqlite', path: databasePath});
  const container = createContainer<Cradle>({
    injectionMode: InjectionMode.PROXY,
    strict: true,
  });
  container.register({
    // Shared
    database: asFunction(() => database)
      .singleton()
      .disposer(db => db.close()),
    git: asClass(Git).singleton(),
    logger: asValue(logger),

    // Projects
    projectRepository: asFunction(
      ({database}: Cradle) => database.projects,
    ).singleton(),
    ruleRepository: asFunction(
      ({database}: Cradle) => database.rules,
    ).singleton(),
    tagRepository: asFunction(
      ({database}: Cradle) => database.tags,
    ).singleton(),
    projectService: asClass(ProjectService).singleton(),
    factService: asClass(FactService).singleton(),
    ruleService: asClass(RuleService).singleton(),
    tagService: asClass(TagService).singleton(),

    // Dialogs
    folderPicker: asValue(folderPicker),
  });
  return container;
}
