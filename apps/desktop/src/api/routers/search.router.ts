import {z} from 'zod';
import {procedure, router} from '../trpc/procedure';

/** The project the person is in, which comes first. */
const projectId = z.string().nullable();

/** Finds anything in tukod. Each one hands off to SearchService. */
export const searchRouter = router({
  /** What has every one of the words, each the start of a word. */
  search: procedure
    .input(z.object({words: z.string(), projectId}))
    .query(({ctx, input}) =>
      ctx.searchService.search(input.words, input.projectId),
    ),
  /** The questions that wait for an answer. */
  listWaiting: procedure
    .input(z.object({projectId}))
    .query(({ctx, input}) => ctx.searchService.listWaiting(input.projectId)),
  /** What has these ids, in their order, without those that are gone. */
  listFound: procedure
    .input(z.object({ids: z.array(z.string()).max(20)}))
    .query(({ctx, input}) => ctx.searchService.listFound(input.ids)),
});
