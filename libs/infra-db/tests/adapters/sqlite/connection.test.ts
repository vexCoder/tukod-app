import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, describe, expect, it} from 'vite-plus/test';
import {
  openConnection,
  type Connection,
} from '../../../src/adapters/sqlite/connection';

const temps: string[] = [];
const open: Connection[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tukod-db-'));
  temps.push(dir);
  return dir;
}

function addMigration(folder: string, name: string, sql: string): void {
  mkdirSync(join(folder, name), {recursive: true});
  writeFileSync(join(folder, name, 'migration.sql'), sql);
}

function connect(path: string, migrationsFolder: string): Connection {
  const connection = openConnection({path, migrationsFolder});
  open.push(connection);
  return connection;
}

afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
  for (const dir of temps.splice(0))
    rmSync(dir, {recursive: true, force: true});
});

describe('openConnection', () => {
  it('applies each migration once, and keeps the data between opens', () => {
    const dir = tempDir();
    const migrations = join(dir, 'migrations');
    const file = join(dir, 'tukod.db');
    addMigration(
      migrations,
      '20260101000000_notes',
      'CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT NOT NULL);',
    );

    const first = connect(file, migrations);
    first.client.exec("INSERT INTO notes (text) VALUES ('hello')");
    first.close();
    open.pop();

    addMigration(
      migrations,
      '20260102000000_note_done',
      'ALTER TABLE notes ADD COLUMN done INTEGER NOT NULL DEFAULT 0;',
    );
    const second = connect(file, migrations);

    expect(second.client.prepare('SELECT text, done FROM notes').all()).toEqual(
      [{text: 'hello', done: 0}],
    );
  });

  it('turns foreign keys on', () => {
    const dir = tempDir();
    const connection = connect(':memory:', join(dir, 'empty'));

    expect(connection.client.prepare('PRAGMA foreign_keys').get()).toEqual({
      foreign_keys: 1,
    });
  });

  it('uses write-ahead logging for database files', () => {
    const dir = tempDir();
    const connection = connect(join(dir, 'tukod.db'), join(dir, 'empty'));

    expect(connection.client.prepare('PRAGMA journal_mode').get()).toEqual({
      journal_mode: 'wal',
    });
  });

  it('works with no migrations folder yet', () => {
    const dir = tempDir();
    expect(() => connect(':memory:', join(dir, 'missing'))).not.toThrow();
  });
});
