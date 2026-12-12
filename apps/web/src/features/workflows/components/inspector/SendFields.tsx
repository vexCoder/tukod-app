import {InspectorField, MessageField, PromptPreview, Select} from '@tukod/ui';
import {useState} from 'react';
import {useCodingAgents} from '@/api/coding-agents';
import {usePreviewSend} from '../../api/workflows';
import {blanksFor, CONTEXT_BLANKS, thenOf} from '../../utils/blanks';
import {agentLine} from '../../utils/lists';
import {SEND_PREVIEW_TITLE, sendParts} from '../../utils/preview';
import {textIn} from '../../utils/summary';
import type {NodeFieldsProps} from './NodeFields';

/**
 * A Send's settings (handover §6, The inspector): the agent it goes to,
 * the message with its blocks and blanks, exactly what that agent gets, and
 * where the item goes after.
 */
export function SendFields({node, whole, types, onConfig}: NodeFieldsProps) {
  const {agents: codingAgents} = useCodingAgents();
  const {data: preview} = usePreviewSend(whole.workflow.id, node.id);
  const agentId = textIn(node.config, 'agentId');
  const agent = whole.agents.find(a => a.id === agentId);
  const saved = textIn(node.config, 'text') ?? '';
  const [text, setText] = useState(saved);
  const commit = (value: string) => {
    if (value !== saved) void onConfig({text: value});
  };
  const name = agent?.name ?? 'The agent';
  return (
    <>
      <div className="flex flex-col gap-8">
        <Select
          label="Agent"
          options={whole.agents.map(a => ({value: a.id, label: a.name}))}
          value={agent ? agent.id : null}
          onValueChange={next => void onConfig({agentId: next})}
          placeholder="Pick an agent"
        />
        {agent && (
          <span className="truncate text-small text-faint">
            {agentLine(agent, codingAgents)}
          </span>
        )}
        <p className="text-small text-faint">
          Agents are named and set up in the Agents tab. {name} starts working
          on the first Send to it.
        </p>
      </div>
      <MessageField
        value={text}
        onValueChange={setText}
        onCommit={commit}
        blocks={CONTEXT_BLANKS}
        blanks={blanksFor(node.id, whole, types)}
        note={`A block is the whole current text, filled in when the Send runs. The message is exactly what ${
          agent?.name ?? 'the agent'
        } gets: leave the blocks out for a clean slate.`}
        placeholder="Do this item: {item.title}. {item.description}"
      />
      <PromptPreview
        title={SEND_PREVIEW_TITLE}
        parts={preview ? sendParts(preview, agent) : []}
      />
      <InspectorField label="Then">
        <p className="text-small text-faint">{thenOf(node.id, whole, types)}</p>
      </InspectorField>
    </>
  );
}
