import {procedure, router} from '../trpc/procedure';

/** The app's own window, for the window bar's buttons. */
export const windowRouter = router({
  minimize: procedure.mutation(({ctx}) => ctx.windowControls.minimize()),
  /** Maximises it, or puts it back if it is maximised. */
  toggleMaximize: procedure.mutation(({ctx}) =>
    ctx.windowControls.toggleMaximize(),
  ),
  close: procedure.mutation(({ctx}) => ctx.windowControls.close()),
});
