import {LARGEST_SENT} from '@tukod/core';
import {z} from 'zod';
import {procedure, router} from '../trpc/procedure';

/** The chat or the task a file is sent in, by its id. */
const byOwner = z.object({ownerId: z.string()});

/** The files the person sends with messages and comments. Each one hands off to SentFileService. */
export const sentFileRouter = router({
  /** Keeps a copy to send, its bytes in base64, and says where it is. */
  keep: procedure
    .input(
      byOwner.extend({
        name: z.string(),
        // Room for one a little too big, which is refused in words.
        data: z.string().max(LARGEST_SENT * 1.5),
      }),
    )
    .mutation(({ctx, input: {ownerId, name, data}}) =>
      ctx.sentFileService.keepFile(ownerId, {
        name,
        content: Buffer.from(data, 'base64'),
      }),
    ),
  /** Lets go of one that isn't sent after all. */
  drop: procedure
    .input(byOwner.extend({path: z.string()}))
    .mutation(({ctx, input}) =>
      ctx.sentFileService.dropFile(input.ownerId, input.path),
    ),
  /** Opens its folder with the file picked. */
  show: procedure
    .input(z.object({path: z.string()}))
    .mutation(async ({ctx, input}) => {
      const {path} = await ctx.sentFileService.findFile(input.path);
      ctx.fileShower.showInFolder(path);
    }),
});
