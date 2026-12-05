import type {SessionConfigOption} from '@agentclientprotocol/sdk/unstable';
import type {Setting} from './types';

/** Turns the agent's config options into tukod's settings, choice groups flattened. */
export function toSettings(options: SessionConfigOption[]): Setting[] {
  return options.map(option => ({
    id: option.id,
    name: option.name,
    description: option.description ?? null,
    category: option.category ?? null,
    value: option.currentValue,
    choices:
      option.type === 'select'
        ? option.options
            .flatMap(entry => ('group' in entry ? entry.options : [entry]))
            .map(choice => ({
              value: choice.value,
              name: choice.name,
              description: choice.description ?? null,
            }))
        : [],
  }));
}
