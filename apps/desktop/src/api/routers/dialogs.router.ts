import {procedure, router} from '../trpc/procedure';

/** The platform's own dialogs. */
export const dialogsRouter = router({
  pickFolder: procedure.mutation(({ctx}) => ctx.folderPicker.pickFolder()),
});
