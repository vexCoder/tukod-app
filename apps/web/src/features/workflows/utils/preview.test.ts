import {describe, expect, it} from 'vite-plus/test';
import {agent} from '../testing/fixtures';
import {
  instructionsParts,
  instructionsPreviewTitle,
  NO_MESSAGE,
  NO_ROLE,
  sendParts,
  sendPreviewTitle,
  TUKOD_LATER,
} from './preview';

const build = agent('build', {
  name: 'Build',
  scope: 'item',
  instructions: 'You build work items.',
});

describe('the preview titles', () => {
  it('say which work item gets it, or that it is as written', () => {
    expect(sendPreviewTitle(2)).toBe('Preview · as W2 gets it');
    expect(sendPreviewTitle(null)).toBe('Preview · as written');
    expect(instructionsPreviewTitle('Build')).toBe(
      'Preview · what Build starts with',
    );
  });
});

describe('sendParts', () => {
  it('gives the three parts as a work item’s agent gets them: tukod’s, the agent’s role, and the message', () => {
    expect(
      sendParts(
        {
          tukod: 'You are Build.',
          agent: '## Your role as Build',
          message: '# W2\n\nDo W2.',
        },
        build,
      ),
    ).toEqual([
      {label: 'tukod · always', text: 'You are Build.'},
      {label: 'Build · Role', text: '## Your role as Build'},
      {label: 'This message', text: '# W2\n\nDo W2.'},
    ]);
  });

  it('names an agent per task’s part the same way: its role and nothing else', () => {
    const [, part] = sendParts(
      {tukod: 'You are Reviewer.', agent: '## Your role', message: 'Look.'},
      agent('r', {name: 'Reviewer', scope: 'task'}),
    );

    expect(part).toEqual({label: 'Reviewer · Role', text: '## Your role'});
  });

  it('says why tukod’s part is absent without a work item, and that the role and message are empty', () => {
    expect(sendParts({tukod: null, agent: '', message: ' '}, build)).toEqual([
      {label: 'tukod · always', text: TUKOD_LATER, empty: true},
      {label: 'Build · Role', text: NO_ROLE, empty: true},
      {label: 'This message', text: NO_MESSAGE, empty: true},
    ]);
  });

  it('has no agent’s part for a Send to no agent', () => {
    expect(
      sendParts({tukod: null, agent: '', message: 'Hi'}, undefined).map(
        p => p.label,
      ),
    ).toEqual(['tukod · always', 'This message']);
  });
});

describe('instructionsParts', () => {
  it('gives tukod’s part and the agent’s, without the message', () => {
    expect(
      instructionsParts(
        {tukod: null, agent: '## Your role as Build', message: 'Do it.'},
        build,
      ),
    ).toEqual([
      {label: 'tukod · always', text: TUKOD_LATER, empty: true},
      {label: 'Build · Role', text: '## Your role as Build'},
    ]);
  });
});
