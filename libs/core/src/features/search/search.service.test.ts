import type {SearchHit, SearchRepository} from '@tukod/infra-db';
import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {SearchService} from './search.service';

const HIT: SearchHit = {
  kind: 'task',
  id: 't12',
  title: 'Sign in with Google',
  passage: null,
  project: {id: 'p1', key: 'TUK', name: 'tukod'},
  task: {
    id: 't12',
    number: 12,
    title: 'Sign in with Google',
    column: {name: 'In progress', color: 'amber'},
  },
  number: null,
  workItemNumber: null,
  status: null,
  workflow: null,
  sessionId: null,
  agent: null,
  at: null,
};

const FOUND = {
  ...HIT,
  task: {
    id: 't12',
    key: 'TUK-12',
    title: 'Sign in with Google',
    column: {name: 'In progress', color: 'amber'},
  },
};

const searchRepository = {
  search: vi.fn<SearchRepository['search']>(),
  listWaiting: vi.fn<SearchRepository['listWaiting']>(),
  listHits: vi.fn<SearchRepository['listHits']>(),
};

let search: SearchService;
beforeEach(() => {
  searchRepository.search.mockReset().mockResolvedValue([HIT]);
  searchRepository.listWaiting.mockReset().mockResolvedValue([HIT]);
  searchRepository.listHits.mockReset().mockResolvedValue([HIT]);
  search = new SearchService({searchRepository});
});

describe('SearchService', () => {
  it('finds by the words, from the project the person is in, each task by its key', async () => {
    expect(await search.search('sign in', 'p1')).toEqual([FOUND]);

    expect(searchRepository.search).toHaveBeenCalledExactlyOnceWith('sign in', {
      projectId: 'p1',
      each: 30,
    });
  });

  it('finds from no project', async () => {
    const chat: SearchHit = {
      ...HIT,
      kind: 'chat',
      project: null,
      task: null,
    };
    searchRepository.search.mockResolvedValue([chat]);

    expect(await search.search('sign')).toEqual([chat]);
    expect(searchRepository.search).toHaveBeenCalledWith('sign', {
      projectId: null,
      each: 30,
    });
  });

  it.each([
    ['**Bold** and `code`', 'Bold and code'],
    ['…done.\n\n## Next\n- one\n2. two', '…done. Next one two'],
    ['see [the docs](https://x.dev/a) now', 'see the docs now'],
    ['| A | B |\n> said', 'A B said'],
    ['user_id is 2 * 3', 'user_id is 2 * 3'],
  ])('says the passage %j plainly', async (passage, said) => {
    searchRepository.search.mockResolvedValue([{...HIT, passage}]);

    expect((await search.search('x'))[0]?.passage).toBe(said);
  });

  it('lists what has the ids given', async () => {
    expect(await search.listFound(['t12', 'w1'])).toEqual([FOUND]);

    expect(searchRepository.listHits).toHaveBeenCalledExactlyOnceWith([
      't12',
      'w1',
    ]);
  });

  it('lists the first few questions that wait', async () => {
    expect(await search.listWaiting('p1')).toEqual([FOUND]);

    expect(searchRepository.listWaiting).toHaveBeenCalledExactlyOnceWith({
      projectId: 'p1',
      limit: 5,
    });
  });
});
