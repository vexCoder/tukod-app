import {describe, expect, it} from 'vite-plus/test';
import {agent} from '../testing/fixtures';
import {
  instructionsParts,
  instructionsPreviewTitle,
  NO_MESSAGE,
  NO_ROLE,
  sendParts,
  SEND_PREVIEW_TITLE,
  TUKOD_LATER,
} from './preview';

const build = agent('build', {
  name: 'Build',
  instructions: 'You build.',
});

describe('the preview titles', () => {
  it('say a Send’s is as written, and whose a named agent’s is', () => {
    expect(SEND_PREVIEW_TITLE).toBe('Preview · as written');
    expect(instructionsPreviewTitle('Build')).toBe(
      'Preview · what Build starts with',
    );
  });
});

describe('sendParts', () => {
  it('gives the three parts as a task’s agent gets them: tukod’s, the agent’s role, and the message', () => {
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

  it('says why tukod’s part is absent without a task, and that the role and message are empty', () => {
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

describe('what it says where a part is missing', () => {
  it('says when tukod’s part comes, where to write a role, and that there is no message', () => {
    expect([TUKOD_LATER, NO_ROLE, NO_MESSAGE]).toEqual([
      'Added when the agent starts on a task.',
      'No role yet: write one in the Agents tab.',
      'Nothing yet.',
    ]);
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
