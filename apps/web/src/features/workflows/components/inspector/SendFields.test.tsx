import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {useNodeTypes, useUpdateNode, useWorkflow} from '../../api/workflows';
import {SendFields} from './SendFields';

/** A Send's fields in a workflow, saving each change through the editor's own hook. */
function Fields({workflowId, nodeId}: {workflowId: string; nodeId: string}) {
  const {data: whole} = useWorkflow(workflowId);
  const {data: types} = useNodeTypes();
  const update = useUpdateNode(whole.workflow);
  const node = whole.nodes.find(n => n.id === nodeId)!;
  return (
    <div className="w-300">
      <SendFields
        node={node}
        whole={whole}
        types={types}
        onConfig={config => update.mutateAsync({id: node.id, config})}
      />
    </div>
  );
}

/** The fields of a Send in the saved Default workflow: the one that says `text`. */
async function onSaved({
  text = HAND_OVER,
  seed,
}: {
  text?: string;
  seed?: (backend: FakeBackend) => Promise<unknown>;
} = {}) {
  let nodeId = '';
  const mounted = await renderComponent(async backend => {
    await seed?.(backend);
    const workflowId = backend.workflows[0]!.id;
    nodeId = backend.nodes.find(
      n => n.workflowId === workflowId && n.config.text === text,
    )!.id;
    return <Fields workflowId={workflowId} nodeId={nodeId} />;
  });
  return {...mounted, nodeId};
}

/** What the Default tells Build once a task is approved. */
const HAND_OVER =
  "The person approved {task.key}. Commit its changes and hand them over the way the project's rules say. If they don't say how, commit them on a new branch named {task.type}/{task.slug} and leave it there. The task's folder is deleted once you are done, so nothing may be left only in it.";
/** What it tells Build when work items are left once it finished. */
const CARRY_ON = 'Carry on with the rest of the work items.';

const updates = (backend: FakeBackend) =>
  backend.calls
    .filter(c => c.path === 'workflows.nodes.updateNode')
    .map(c => c.input);
const agentSelect = () => page.getByRole('combobox', {name: 'Agent'});
const message = () => page.getByRole('textbox', {name: 'Message'});

describe('a Send’s fields', () => {
  it('picks its agent, saying how that agent is set up in its coding agent’s words', async () => {
    const {backend, nodeId} = await onSaved({
      seed: b =>
        b.api.workflows.agents.addAgent({
          workflowId: b.workflows[0]!.id,
          name: 'Reviewer',
          mode: 'plan',
          effort: 'high',
        }),
    });

    await expect.element(agentSelect()).toHaveTextContent('Build');
    await expect.element(page.getByText('Claude Code · auto')).toBeVisible();
    await agentSelect().click();
    await page.getByRole('option', {name: 'Reviewer'}).click();

    await expect
      .element(page.getByText('Claude Code · plan · high'))
      .toBeVisible();
    await expect
      .element(page.getByText(/^As if you typed it to Reviewer, /))
      .toBeVisible();
    expect(updates(backend)).toEqual([
      {id: nodeId, config: {agentId: backend.agents.at(-1)!.id}},
    ]);
  });

  it('always goes to one agent picked: no choice of who else', async () => {
    await onSaved();

    await expect.element(agentSelect()).toBeVisible();
    await expect.element(page.getByRole('radio')).not.toBeInTheDocument();
  });

  it('is only its message, with a note of what changed, so it has no blocks', async () => {
    await onSaved();

    await expect.element(message()).toHaveValue(HAND_OVER);
    await expect
      .element(
        page.getByText(
          'As if you typed it to Build, who already has its instructions. If the task or the rules changed since the last message, a short note of what changed is added.',
        ),
      )
      .toBeVisible();
    await expect
      .element(page.getByRole('group', {name: 'Blanks'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('group', {name: 'Blocks'}))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole('group', {name: /^Preview/}))
      .not.toBeInTheDocument();
  });

  it('saves its message once you leave it, and only if it changed', async () => {
    const {backend, nodeId: id} = await onSaved();

    await message().click();
    await userEvent.tab();
    await message().fill('');
    await userEvent.tab();
    await message().fill('Look at {task.title}');
    await userEvent.tab();

    await expect
      .poll(() => updates(backend))
      .toEqual([
        {id, config: {text: ''}},
        {id, config: {text: 'Look at {task.title}'}},
      ]);
  });

  it('offers what the event before it gives as blanks, and puts one in where the cursor was', async () => {
    const {backend, nodeId: id} = await onSaved({text: CARRY_ON});

    expect(
      page
        .getByRole('group', {name: 'Blanks'})
        .getByRole('button')
        .elements()
        .map(b => b.textContent),
    ).toEqual([
      '{task.key}',
      '{task.title}',
      '{task.type}',
      '{task.slug}',
      '{project.key}',
      '{project.name}',
      '{reply}',
      '{agent}',
    ]);
    await message().fill('It said: ');
    await page.getByRole('button', {name: 'Put in {reply}'}).click();
    await expect.element(message()).toHaveValue('It said: {reply}');
    await userEvent.tab();

    await expect
      .poll(() => updates(backend).at(-1))
      .toEqual({id, config: {text: 'It said: {reply}'}});
  });

  it('says where the task goes after it', async () => {
    await onSaved();

    await expect
      .element(page.getByRole('region', {name: 'Then'}))
      .toHaveTextContent(
        'ThenNothing is wired after this Send: the task stays where it is while Build works.',
      );
  });
});
