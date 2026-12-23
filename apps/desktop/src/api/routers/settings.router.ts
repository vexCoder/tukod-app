import {z} from 'zod';
import {procedure, router} from '../trpc/procedure';

const codeFont = z.object({
  family: z.string().trim().min(1),
  size: z.number().int().min(11).max(20),
  weight: z.enum(['regular', 'medium', 'bold']),
});

/** tukod's own settings, for every project. Each one hands off to AppSettingsService. */
export const settingsRouter = router({
  /** Each as set, or its default. */
  getSettings: procedure.query(({ctx}) => ctx.appSettingsService.getSettings()),
  /** Changes how tukod looks: only what is given. Resolves with the settings after. */
  updateLook: procedure
    .input(
      z.object({
        theme: z.enum(['dark', 'wove']).optional(),
        textSize: z.enum(['small', 'normal', 'large']).optional(),
        codeFont: codeFont.optional(),
        /** For diffs alone; `null` draws them as other code. */
        diffFont: codeFont.nullable().optional(),
        reduceMotion: z.boolean().optional(),
      }),
    )
    .mutation(({ctx, input}) => ctx.appSettingsService.updateLook(input)),
  /**
   * Where new tasks' folders go; `null` is tukod's own folder. Refuses a
   * folder in a project, or one tukod can't write to.
   */
  setWorktreeRoot: procedure
    .input(z.object({path: z.string().min(1).nullable()}))
    .mutation(({ctx, input}) =>
      ctx.appSettingsService.setWorktreeRoot(input.path),
    ),
});
