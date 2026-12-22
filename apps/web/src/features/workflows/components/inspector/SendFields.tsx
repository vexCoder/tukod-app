import {InspectorField, MessageField, Select} from '@tukod/ui';
import {useState} from 'react';
import {useCodingAgents} from '@/api/coding-agents';
import {blanksFor, thenOf} from '../../utils/blanks';
import {agentLine} from '../../utils/lists';
import {textIn} from '../../utils/summary';
import type {NodeFieldsProps} from './NodeFields';

/**
 * A Send's settings (handover §6, The inspector): the agent it goes to, what
 * it says with the blanks it can fill in, and where the task goes after.
 */
export function SendFields({node, whole, types, onConfig}: NodeFieldsProps) {
  const {agents: codingAgents} = useCodingAgents();
  const agentId = textIn(node.config, 'agentId');
  const agent = whole.agents.find(a => a.id === agentId);
  const saved = textIn(node.config, 'text') ?? '';
  const [text, setText] = useState(saved);
  const commit = (value: string) => {
    if (value !== saved) void onConfig({text: value});
  };
  const name = agent?.name ?? 'the agent';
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
      </div>
      <MessageField
        value={text}
        onValueChange={setText}
        onCommit={commit}
        blanks={blanksFor(node.id, whole, types)}
        note={`As if you typed it to ${name}, who already has its instructions. If the task or the rules changed since the last message, a short note of what changed is added.`}
        placeholder="Review what {task.key} changed."
      />
      <InspectorField label="Then">
        <p className="text-small text-faint">{thenOf(node.id, whole, types)}</p>
      </InspectorField>
    </>
  );
}
