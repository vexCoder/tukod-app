import {z} from 'zod';
import {autoCompact} from '../trpc/inputs';
import {procedure, router} from '../trpc/procedure';

/**
 * What the UI can ask of the coding agents sessions run on, like Claude Code
 * and Antigravity: what each offers, and its defaults. Each one hands off to
 * CodingAgentService.
 */
export const codingAgentRouter = router({
  /**
   * Every coding agent tukod can start: whether it runs, the modes, models
   * and efforts it offers as it says itself, when it said so, and its
   * defaults. `fresh` asks each again, as after installing one or logging in.
   */
  listAgents: procedure
    .input(z.object({fresh: z.boolean().optional()}).optional())
    .query(({ctx, input}) => ctx.codingAgentService.listAgents(input)),
  /**
   * Logs in to a coding agent one of the ways it lists, as in the browser.
   * Resolves once it is logged in, which can take as long as the person
   * takes there.
   */
  login: procedure
    .input(z.object({agent: z.string(), method: z.string()}))
    .mutation(({ctx, input}) =>
      ctx.codingAgentService.login(input.agent, input.method),
    ),
  /**
   * Logs out of a coding agent, in tukod and in its own program alike.
   * Resolves once it is logged out.
   */
  logout: procedure
    .input(z.object({agent: z.string()}))
    .mutation(({ctx, input}) => ctx.codingAgentService.logout(input.agent)),
  /**
   * What a coding agent does unless a chat or a named agent says otherwise.
   * Only what is given changes; `null` leaves it to the agent itself.
   */
  setDefaults: procedure
    .input(
      z.object({
        agent: z.string(),
        mode: z.string().nullable().optional(),
        model: z.string().nullable().optional(),
        effort: z.string().nullable().optional(),
        autoCompact: autoCompact.optional(),
      }),
    )
    .mutation(({ctx, input: {agent, ...changes}}) =>
      ctx.codingAgentService.setDefaults(agent, changes),
    ),
});
