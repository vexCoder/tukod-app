import {describe, expect, it} from 'vite-plus/test';
import {taskAgent} from '../../testing/records';
import {interruptedBy} from './comment';

const build = taskAgent();
const lead = taskAgent({id: 'lead', name: 'Build lead'});
const reviewer = taskAgent({id: 'agent-review', name: 'Reviewer'});
const through = {running: false, why: 'finished' as const};

describe('interruptedBy', () => {
  it('interrupts the agent that answers when no one is named', () => {
    expect(interruptedBy('Use port 80', [build, reviewer], 'Build')).toEqual({
      status: 'working',
      hint: 'Enter interrupts Build and sends it',
    });
  });

  it('interrupts the agents named instead, each once, and not one whose name only starts the same', () => {
    const hint = (text: string) =>
      interruptedBy(text, [build, lead, reviewer], 'Build').hint;

    expect(hint('@reviewer look, @Reviewer')).toBe(
      'Enter interrupts Reviewer and sends it',
    );
    expect(hint('@Build lead, plan it')).toBe(
      'Enter interrupts Build lead and sends it',
    );
    expect(hint('@Build lead and @Build')).toBe(
      'Enter interrupts Build lead and Build and sends it',
    );
    expect(hint('@Reviewers, or me@reviewer')).toBe(
      'Enter interrupts Build and sends it',
    );
  });

  it('interrupts no one when whom it goes to doesn’t run, though another does', () => {
    const agents = [{...build, ...through}, reviewer];

    expect(interruptedBy('', agents, 'Build').status).toBe('idle');
    expect(interruptedBy('', agents, null).status).toBe('idle');
    expect(interruptedBy('', agents, undefined).status).toBe('idle');
  });

  it('interrupts no one that waits for an answer, saying it waits on you', () => {
    const asks = {...build, running: false, why: 'question' as const};

    expect(interruptedBy('', [asks], 'Build')).toEqual({
      status: 'waiting',
      hint: 'Enter to send · Shift+Enter for a new line',
    });
    expect(
      interruptedBy('@Build and @Reviewer', [asks, reviewer], null),
    ).toEqual({
      status: 'waiting',
      hint: 'Enter interrupts Reviewer and sends it',
    });
  });

  it('says it waits on you while whom it goes to asks for your OK', () => {
    const asks = {...build, running: false, why: 'permission' as const};

    expect(interruptedBy('', [asks], 'Build')).toEqual({
      status: 'waiting',
      hint: 'Enter interrupts Build and sends it',
    });
  });
});
