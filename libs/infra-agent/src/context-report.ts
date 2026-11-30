// tukod's report of what fills a session's context window: one schema, the
// same for every agent. Each agent reports its context its own way, if at
// all; its profile maps that into this shape, and the session checks it here.
import {z} from 'zod';

/** What a row of the report is. A kind this doesn't know counts as used. */
export const ContextKind = z
  .enum([
    // In the window, like the system prompt or the messages.
    'used',
    // The window's room left.
    'free',
    // Kept back for compaction.
    'buffer',
    // Out of the window, like tool schemas loaded only when needed.
    'deferred',
  ])
  .catch('used');
export type ContextKind = z.infer<typeof ContextKind>;

/** One row of the report, like System prompt, Messages or Free space. */
export const ContextRow = z.object({
  name: z.string(),
  tokens: z.number(),
  kind: ContextKind,
});
export type ContextRow = z.infer<typeof ContextRow>;

/**
 * Some of what the rows are made of, in a group the agent names, like its
 * MCP tools or memory files, each item with its tokens.
 */
export const ContextDetail = z.object({
  name: z.string(),
  items: z.array(
    z.object({
      name: z.string(),
      tokens: z.number(),
      /** Where it comes from, like its MCP server, its source or its plugin. */
      from: z.string().nullable().default(null),
    }),
  ),
});
export type ContextDetail = z.infer<typeof ContextDetail>;

/**
 * How full a session's context window is, and with what: its total, its
 * rows, and what the agent says the rows are made of.
 */
export const ContextReport = z.object({
  /** The model it was worked out for, if the agent says. */
  model: z.string().nullable().default(null),
  /** Tokens in use. More than `size` once over. */
  used: z.number(),
  /** The window it is measured against. */
  size: z.number(),
  /** Its rows, in the agent's order. */
  rows: z.array(ContextRow).default([]),
  /** What some rows are made of, as far as the agent says; none if it doesn't. */
  details: z.array(ContextDetail).default([]),
});
export type ContextReport = z.infer<typeof ContextReport>;

/** An agent's report that isn't in tukod's shape. */
export class InvalidContextReportError extends Error {
  constructor(readonly issues: string) {
    super(`The agent's context report isn't one tukod can read: ${issues}`);
    this.name = 'InvalidContextReportError';
  }
}

/** An agent's report, checked against tukod's shape. Throws if it isn't in it. */
export function checkReport(report: unknown): ContextReport {
  const checked = ContextReport.safeParse(report);
  if (!checked.success) {
    throw new InvalidContextReportError(z.prettifyError(checked.error));
  }
  return checked.data;
}
