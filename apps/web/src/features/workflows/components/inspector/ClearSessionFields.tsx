import {InspectorField, Select} from '@tukod/ui';
import {useCodingAgents} from '@/api/coding-agents';
import {clearsWhat, clearThen} from '../../utils/clear';
import {agentLine} from '../../utils/lists';
import {textIn} from '../../utils/summary';
import type {NodeFieldsProps} from './NodeFields';

/**
 * A Clear session's settings (handover §6, The Clear session inspector):
 * the named agent whose conversation it ends, said red until one is picked,
 * and what the Send after it starts that agent on.
 */
export function ClearSessionFields({node, whole, onConfig}: NodeFieldsProps) {
  const {agents: codingAgents} = useCodingAgents();
  const agent = whole.agents.find(a => a.id === textIn(node.config, 'agentId'));
  return (
    <>
      <div className="flex flex-col gap-8">
        <Select
          label="Agent"
          options={whole.agents.map(a => ({value: a.id, label: a.name}))}
          value={agent ? agent.id : null}
          onValueChange={next => void onConfig({agentId: next})}
          placeholder="Pick an agent"
          invalid={!agent}
        />
        {agent && (
          <>
            <span className="truncate text-small text-faint">
              {agentLine(agent, codingAgents)}
            </span>
            <p className="text-small text-faint">{clearsWhat(agent)}</p>
          </>
        )}
      </div>
      <InspectorField label="Then">
        <p className="text-small text-faint">
          {clearThen(agent?.name ?? null)}
        </p>
      </InspectorField>
    </>
  );
}
