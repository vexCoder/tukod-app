import {join, resolve} from 'node:path';
import {describe, expect, it} from 'vite-plus/test';
import {
  BlankVersionNameError,
  OutsideProjectError,
  VersionNameTakenError,
} from './files.errors';
import {checkedName, isEnvFile, pathInProject} from './naming';

describe('checkedName', () => {
  it('trims it', () => {
    expect(checkedName('  Local ', ['Staging'])).toBe('Local');
  });

  it.each([
    ['local', 'Local'],
    [' STAGING', 'Staging'],
    ['default', 'Default'],
  ])('refuses %j, which is taken by %s', (name, taken) => {
    expect(() => checkedName(name, ['Local', 'Staging'])).toThrow(
      new VersionNameTakenError(taken),
    );
  });

  it('refuses a blank one', () => {
    expect(() => checkedName('  ', [])).toThrow(BlankVersionNameError);
  });
});

describe('isEnvFile', () => {
  it.each(['.env', 'api/.env', '.env.local', 'a/b/.env.test.local'])(
    'is one: %s',
    path => expect(isEnvFile(path)).toBe(true),
  );
  it.each(['env', '.envrc', '.env.', 'api/.env/key.json', 'my.env'])(
    'is not one: %s',
    path => expect(isEnvFile(path)).toBe(false),
  );
});

describe('pathInProject', () => {
  const folder = resolve('/work/app');

  it.each([
    ['config/key.json', 'config/key.json'],
    [' ./config/../key.json ', 'key.json'],
    [join(folder, 'config', 'key.json'), 'config/key.json'],
    ['..key', '..key'],
  ])('takes %j as %s', (typed, path) => {
    expect(pathInProject(folder, typed)).toBe(path);
  });

  it.each([
    '',
    '.',
    '../other/key.json',
    'a/../../key.json',
    resolve('/work/other/key.json'),
    '.git/config',
    '.GIT/config',
  ])('refuses %j', typed => {
    expect(() => pathInProject(folder, typed)).toThrow(OutsideProjectError);
  });

  it.runIf(process.platform === 'win32')('refuses another drive', () => {
    expect(() => pathInProject('C:\\work\\app', 'D:\\key.json')).toThrow(
      OutsideProjectError,
    );
  });
});
