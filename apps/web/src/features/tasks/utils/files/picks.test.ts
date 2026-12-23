import {expect, it} from 'vite-plus/test';
import type {ProjectFile} from '@/lib/api';
import {pickable, pickedBy, versionOptions} from './picks';

it('offers Default first, then what was added', () => {
  expect(versionOptions([{id: 'e1', name: 'Local'}])).toEqual([
    {value: 'default', label: 'Default'},
    {value: 'e1', label: 'Local'},
  ]);
});

it('offers only the files with a version besides Default', () => {
  const file = (id: string, versions: unknown[]) =>
    ({id, versions}) as unknown as ProjectFile;
  const key = file('key', [{id: 'v1'}]);
  expect(pickable([file('cert', []), key])).toEqual([key]);
});

it('says who picked it', () => {
  expect(pickedBy(null)).toBeNull();
  expect(pickedBy({kind: 'person'})).toBe('set by you');
  expect(pickedBy({kind: 'chat'})).toBe('set by the chat');
  expect(pickedBy({kind: 'agent', name: 'Build'})).toBe('set by Build');
});
