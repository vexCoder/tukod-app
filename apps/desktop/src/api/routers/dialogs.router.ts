import {z} from 'zod';
import {procedure, router} from '../trpc/procedure';

/** The platform's own dialogs. */
export const dialogsRouter = router({
  pickFolder: procedure.mutation(({ctx}) => ctx.folderPicker.pickFolder()),
  /** Opens in the folder given, like the project's. */
  pickFile: procedure
    .input(z.object({folder: z.string().optional()}))
    .mutation(({ctx, input}) => ctx.folderPicker.pickFile(input.folder)),
});
