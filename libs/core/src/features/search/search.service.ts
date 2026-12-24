import type {SearchHit, SearchRepository} from '@tukod/infra-db';
import {keyOf} from '../tasks/task-state';

export interface SearchServiceDeps {
  searchRepository: SearchRepository;
}

/** Something found, with the key of the task it is in, like `TUK-12`. */
export type Found = Omit<SearchHit, 'task'> & {
  task: (Omit<NonNullable<SearchHit['task']>, 'number'> & {key: string}) | null;
};

/** The most found of one kind: more than anyone goes through. */
const EACH = 30;

/** The most questions waiting that are listed. */
const WAITING = 5;

/** Finds anything in tukod by its words, in every project. */
export class SearchService {
  private readonly searchRepository: SearchRepository;

  constructor({searchRepository}: SearchServiceDeps) {
    this.searchRepository = searchRepository;
  }

  /**
   * What has every one of the words, by kind. The project the person is in
   * comes before others.
   */
  async search(
    words: string,
    projectId: string | null = null,
  ): Promise<Found[]> {
    const hits = await this.searchRepository.search(words, {
      projectId,
      each: EACH,
    });
    return hits.map(found);
  }

  /** The questions that wait for an answer, in every project. */
  async listWaiting(projectId: string | null = null): Promise<Found[]> {
    const hits = await this.searchRepository.listWaiting({
      projectId,
      limit: WAITING,
    });
    return hits.map(found);
  }

  /** What has these ids, in their order, without those that are gone. */
  async listFound(ids: readonly string[]): Promise<Found[]> {
    return (await this.searchRepository.listHits(ids)).map(found);
  }
}

function found({task, passage, ...hit}: SearchHit): Found {
  if (task === null) return {...hit, passage: plain(passage), task};
  const {number, ...rest} = task;
  return {
    ...hit,
    passage: plain(passage),
    // What is in a task is in its project.
    task: {...rest, key: keyOf(hit.project!.key, {number})},
  };
}

/** A passage on one line, without the marks of its Markdown. */
function plain(passage: string | null): string | null {
  return (
    passage
      ?.replace(/!?\[([^\]]*)\]\([^)\s]*\)/g, '$1')
      .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
      .replace(/\*\*|`+|\|/g, '')
      .replace(/\s+/g, ' ')
      .trim() ?? null
  );
}
