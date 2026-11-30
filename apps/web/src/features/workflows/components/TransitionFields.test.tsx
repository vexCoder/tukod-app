import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {Transition, Workflow} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {useWorkflow} from '../api/workflows';
import {TransitionFields, TransitionRoute} from './TransitionFields';

const field = (label: string) =>
  page.getByRole('region', {name: label, exact: true});

/** The inputs of every call to this procedure, in order. */
const inputsOf = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);

/** The fields of the Default workflow's transition called `name`. */
/** The transition's fields fed from the cache, as the workflow editor feeds them. */
function Live({
  workflowId,
  transitionId,
}: {
  workflowId: string;
  transitionId: string;
}) {
  const {data: whole} = useWorkflow(workflowId);
  const transition = whole.transitions.find(t => t.id === transitionId)!;
  return <TransitionFields transition={transition} whole={whole} />;
}

async function openTransition(
  name: string,
  edit?: (transition: Transition) => Transition,
) {
  let whole = {} as Workflow;
  let transition = {} as Transition;
  const mounted = await renderComponent(async backend => {
    const workflow = backend.workflows.find(w => w.name === 'Default')!;
    if (edit) {
      // The change goes into the backend, for the cache to carry it.
      const kept = backend.transitions.find(
        t => t.workflowId === workflow.id && t.name === name,
      )!;
      Object.assign(kept, edit({...kept}));
    }
    whole = await backend.api.workflows.getWorkflow({id: workflow.id});
    transition = whole.transitions.find(t => t.name === name)!;
    return <Live workflowId={workflow.id} transitionId={transition.id} />;
  });
  await expect
    .element(page.getByRole('textbox', {name: 'Its prompt'}))
    .toBeVisible();
  return {...mounted, whole, transition};
}

describe('TransitionRoute', () => {
  it('shows the column it leaves, then the one it leads to', async () => {
    await renderComponent(async backend => {
      const workflow = backend.workflows.find(w => w.name === 'Default')!;
      const whole = await backend.api.workflows.getWorkflow({id: workflow.id});
      const back = whole.transitions.find(t => t.name === 'Changes requested')!;
      return <TransitionRoute transition={back} whole={whole} />;
    });

    await expect
      .element(page.getByRole('paragraph'))
      .toHaveTextContent('ReviewIn progress');
    await expect.element(page.getByRole('img', {name: 'to'})).toBeVisible();
    expect(
      page
        .getByRole('paragraph')
        .getByText(/Review|In progress/)
        .elements()
        .map(e => e.textContent),
    ).toEqual(['Review', 'In progress']);
  });

  it('shows nothing, and breaks nothing, for a column that is gone', async () => {
    await renderComponent(async backend => {
      const workflow = backend.workflows.find(w => w.name === 'Default')!;
      const whole = await backend.api.workflows.getWorkflow({id: workflow.id});
      const start = whole.transitions.find(t => t.name === 'Start')!;
      return (
        <section aria-label="Start">
          Start
          <TransitionRoute
            transition={start}
            whole={{...whole, columns: whole.columns.slice(1)}}
          />
        </section>
      );
    });

    // What it is in still shows, with no route under it.
    await expect
      .element(page.getByRole('region', {name: 'Start'}))
      .toBeVisible();
    expect(
      page.getByRole('region', {name: 'Start'}).element().textContent,
    ).toBe('Start');
  });
});

describe('TransitionFields', () => {
  it('says its prompt joins the next column’s, for a way forward', async () => {
    await openTransition('Finish');

    await expect
      .element(page.getByRole('radio', {name: 'Claude Code finishing'}))
      .toBeChecked();
    await expect
      .element(page.getByRole('textbox', {name: 'Its prompt'}))
      .toHaveAccessibleDescription(
        'Added to Review’s prompt when a work item comes this way',
      );
  });

  it('says its prompt joins the column’s it brings the work item back to', async () => {
    await openTransition('Changes requested');

    await expect
      .element(page.getByRole('textbox', {name: 'Its prompt'}))
      .toHaveAccessibleDescription(
        'Added to In progress’s prompt when a work item comes back this way',
      );
  });

  it('asks what you say as you move it only when you move it', async () => {
    await openTransition('Approve');

    await expect.element(page.getByRole('radio', {name: 'You'})).toBeChecked();
    await expect
      .element(page.getByRole('textbox', {name: 'Asks when you move it'}))
      .toHaveValue('');
  });

  it('asks nothing as it moves when Claude Code or itself moves it', async () => {
    await openTransition('Finish', t => ({...t, trigger: 'auto'}));

    await expect
      .element(page.getByRole('radio', {name: 'Itself'}))
      .toBeChecked();
    await expect
      .element(page.getByRole('textbox', {name: 'Asks when you move it'}))
      .not.toBeInTheDocument();
  });

  it('saves who moves it at once', async () => {
    const {backend, transition} = await openTransition('Approve');

    await page.getByRole('radio', {name: 'Claude Code finishing'}).click();

    await expect
      .poll(() => inputsOf(backend, 'workflows.transitions.updateTransition'))
      .toEqual([{id: transition.id, trigger: 'agent_finished'}]);
  });

  it('saves its prompt and what it asks as you leave them, only when they changed', async () => {
    const {backend, transition} = await openTransition('Approve');
    const prompt = page.getByRole('textbox', {name: 'Its prompt'});
    const asks = page.getByRole('textbox', {name: 'Asks when you move it'});

    await prompt.click();
    await asks.click();
    await userEvent.tab();
    expect(inputsOf(backend, 'workflows.transitions.updateTransition')).toEqual(
      [],
    );
    await prompt.fill('Merge it.');
    await asks.fill('Anything to add');
    await userEvent.tab();

    await expect
      .poll(() => inputsOf(backend, 'workflows.transitions.updateTransition'))
      .toEqual([
        {id: transition.id, prompt: 'Merge it.'},
        {id: transition.id, formLabel: 'Anything to add'},
      ]);
  });

  it('saves its checks before it and what runs after it, each in its own list', async () => {
    const {backend, transition} = await openTransition('Approve');

    const checks = field('Checks before it');
    await checks.getByRole('button', {name: 'Run a check'}).click();
    await checks
      .getByRole('radio', {name: 'Its questions are answered'})
      .click();
    await checks.getByRole('button', {name: 'Add'}).click();
    await expect
      .poll(() => inputsOf(backend, 'workflows.transitions.updateTransition'))
      .toHaveLength(1);
    const after = field('After it');
    await after
      .getByRole('button', {name: 'Approve, or tell the agent'})
      .click();
    await after.getByRole('button', {name: 'Add'}).click();

    await expect
      .poll(() => inputsOf(backend, 'workflows.transitions.updateTransition'))
      .toEqual([
        {id: transition.id, before: [{type: 'questions_answered'}]},
        {id: transition.id, after: [{type: 'approve'}]},
      ]);
  });

  it('shows why a change is refused, and clears it once one is saved', async () => {
    const {backend, transition} = await openTransition('Approve');
    const transitions = backend.api.workflows.transitions;
    const update = transitions.updateTransition;
    // The transition is gone for the first change, as if removed meanwhile.
    transitions.updateTransition = async input => {
      transitions.updateTransition = update;
      throw new Error(`The workflow has no transition "${input.id}".`);
    };

    await page.getByRole('radio', {name: 'Itself'}).click();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(`The workflow has no transition "${transition.id}".`);
    await page.getByRole('radio', {name: 'Claude Code finishing'}).click();

    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
    expect(inputsOf(backend, 'workflows.transitions.updateTransition')).toEqual(
      [{id: transition.id, trigger: 'agent_finished'}],
    );
  });
});
