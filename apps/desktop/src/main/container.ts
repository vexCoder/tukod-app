import {
  FactService,
  ProjectService,
  AgentHost,
  SessionService,
  type LiveSession,
  TagService,
  type AgentStarter,
} from '@tukod/core';
import {
  openDatabase,
  type Database,
  type FactRepository,
  type ProjectRepository,
  type SessionEventRepository,
  type SessionRepository,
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
  factRepository: FactRepository;
  tagRepository: TagRepository;
  sessionRepository: SessionRepository;
  sessionEventRepository: SessionEventRepository;
  agentStarter: AgentStarter;
  agentHost: AgentHost<LiveSession>;
}

export interface AppContainerOptions {
  databasePath: string;
  /** The platform's own, like Electron's dialog. */
  folderPicker: FolderPicker;
  logger: Logger;
  /** Starts the agent program that sessions run in. */
  agentStarter: AgentStarter;
}

/**
 * Opens the database file and wires the app's parts. `container.dispose()`
 * closes the database.
 */
export async function createAppContainer({
  databasePath,
  folderPicker,
  logger,
  agentStarter,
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
    factRepository: asFunction(
      ({database}: Cradle) => database.facts,
    ).singleton(),
    tagRepository: asFunction(
      ({database}: Cradle) => database.tags,
    ).singleton(),
    projectService: asClass(ProjectService).singleton(),
    factService: asClass(FactService).singleton(),
    tagService: asClass(TagService).singleton(),

    // Sessions
    sessionRepository: asFunction(
      ({database}: Cradle) => database.sessions,
    ).singleton(),
    sessionEventRepository: asFunction(
      ({database}: Cradle) => database.sessionEvents,
    ).singleton(),
    agentStarter: asValue(agentStarter),
    agentHost: asClass(AgentHost<LiveSession>)
      .singleton()
      .disposer(host => host.close()),
    sessionService: asClass(SessionService).singleton(),

    // Dialogs
    folderPicker: asValue(folderPicker),
  });
  return container;
}
