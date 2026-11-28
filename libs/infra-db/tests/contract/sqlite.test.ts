import {openDatabase} from '../../src/index';
import {describeDatabaseContract} from './database.contract';

describeDatabaseContract('SQLite', () =>
  openDatabase({kind: 'sqlite', path: ':memory:'}),
);
