// What a Send's agent gets (handover §6, The inspector; The Agents tab), as
// the backend builds it: tukod's own instructions, the agent's role, and
// the message. Nothing else is added: project, rules, task and item reach
// the agent only through the message's blocks. Only a task's work item has
// tukod's part and the message's blocks and blanks filled; without one, the
// message is as written.
import type {PromptPart} from '@tukod/ui';
import type {SendPreview, WorkflowAgent} from '@/lib/api';

/** Said in tukod's part when there is no work item to build it for. */
export const TUKOD_LATER =
  'Added when the agent starts on a work item. Follow one on a task’s board to see it.';

/** Said in the agent's part when it has no role. */
export const NO_ROLE = 'No role yet: write one in the Agents tab.';

/** Said in the message's part when it has no text yet. */
export const NO_MESSAGE = 'Nothing yet.';

/** The title over a Send's preview: as the followed item gets it, or as written. */
export function sendPreviewTitle(number: number | null): string {
  return number === null
    ? 'Preview · as written'
    : `Preview · as W${number} gets it`;
}

/** The title over a named agent's preview, like `Preview · what Build starts with`. */
export function instructionsPreviewTitle(name: string): string {
  return `Preview · what ${name} starts with`;
}

/**
 * What a named agent's conversation starts with, part by part: tukod's own
 * instructions, or why they aren't there yet, then the agent's role, and
 * nothing else; or that it has no role.
 */
export function instructionsParts(
  preview: SendPreview,
  agent: Pick<WorkflowAgent, 'name'> | undefined,
): PromptPart[] {
  const tukod: PromptPart =
    preview.tukod === null
      ? {label: 'tukod · always', text: TUKOD_LATER, empty: true}
      : {label: 'tukod · always', text: preview.tukod};
  if (!agent) return [tukod];
  const label = `${agent.name} · Role`;
  return [
    tukod,
    preview.agent.trim() === ''
      ? {label, text: NO_ROLE, empty: true}
      : {label, text: preview.agent},
  ];
}

/** What a Send's agent gets, part by part: its instructions, then this message. */
export function sendParts(
  preview: SendPreview,
  agent: Pick<WorkflowAgent, 'name'> | undefined,
): PromptPart[] {
  return [
    ...instructionsParts(preview, agent),
    preview.message.trim() === ''
      ? {label: 'This message', text: NO_MESSAGE, empty: true}
      : {label: 'This message', text: preview.message},
  ];
}
