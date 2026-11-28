import type {Database, DatabaseConfig} from './types';

type Kind = DatabaseConfig['kind'];

/** One database engine behind the shared `Database` contract. */
export abstract class DatabaseAdapter<K extends Kind = Kind> {
  abstract readonly kind: K;
  abstract open(config: Extract<DatabaseConfig, {kind: K}>): Promise<Database>;
}
