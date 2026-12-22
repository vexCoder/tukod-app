import {
  InspectorField,
  MessageField,
  PromptPreview,
  Segmented,
  Select,
} from '@tukod/ui';
import {useState} from 'react';
import {useCodingAgents} from '@/api/coding-agents';
import {usePreviewSend} from '../../api/workflows';
import {blanksFor, blocksFor, thenOf} from '../../utils/blanks';
import {agentLine} from '../../utils/lists';
import {SEND_PREVIEW_TITLE, sendParts} from '../../utils/preview';
import {textIn} from '../../utils/summary';
import type {NodeFieldsProps} from './NodeFields';

/**
 * A Send's settings, or a Do work items' (handover §6, The inspector): the
 * agent it goes to, for a Send one picked or the agent of the column the
 * task is in; the message with its blocks and blanks, said once for each
 * work item by Do work items; exactly what that agent gets; and where the
 * task goes after.
 */
export function SendFields({node, whole, types, onConfig}: NodeFieldsProps) {
  const {agents: codingAgents} = useCodingAgents();
  const {data: preview} = usePreviewSend(whole.workflow.id, node.id);
  const agentId = textIn(node.config, 'agentId');
  const work = node.type === 'do_work_items';
  const toColumn = !work && node.config.to === 'column';
  const agent = toColumn ? undefined : whole.agents.find(a => a.id === agentId);
  const saved = textIn(node.config, 'text') ?? '';
  const [text, setText] = useState(saved);
  const commit = (value: string) => {
    if (value !== saved) void onConfig({text: value});
  };
  const name = agent?.name ?? (toColumn ? 'That agent' : 'The agent');
  return (
    <>
      <div className="flex flex-col gap-8">
        {!work && (
          <Segmented
            label="To"
            options={[
              {value: 'agent', label: 'An agent'},
              {value: 'column', label: 'The column’s agent'},
            ]}
            value={toColumn ? 'column' : 'agent'}
            onValueChange={to => void onConfig({to})}
          />
        )}
        {!toColumn && (
          <Select
            label="Agent"
            options={whole.agents.map(a => ({value: a.id, label: a.name}))}
            value={agent ? agent.id : null}
            onValueChange={next => void onConfig({agentId: next})}
            placeholder="Pick an agent"
          />
        )}
        {agent && (
          <span className="truncate text-small text-faint">
            {agentLine(agent, codingAgents)}
          </span>
        )}
        <p className="text-small text-faint">
          {toColumn
            ? 'Each column’s agent is picked in the Columns tab. After On comment added, an agent named with an @ gets it instead.'
            : `Agents are named and set up in the Agents tab. ${name} starts working on the first message to it.`}
        </p>
      </div>
      <MessageField
        value={text}
        onValueChange={setText}
        onCommit={commit}
        blocks={blocksFor(node)}
        blanks={blanksFor(node.id, whole, types)}
        note={`${work ? 'Said once for each work item, as it is started. ' : ''}A block is the whole current text, filled in when it runs. The message is exactly what ${
          agent?.name ?? 'the agent'
        } gets: leave the blocks out for a clean slate.`}
        placeholder={
          work
            ? 'Do this work item: {item.title}. {item.description}'
            : 'Review the changes of {task.key}: {task.title}'
        }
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
