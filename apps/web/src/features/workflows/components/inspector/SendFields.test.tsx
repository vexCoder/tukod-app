import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {useNodeTypes, useUpdateNode, useWorkflow} from '../../api/workflows';
import {NO_MESSAGE, TUKOD_LATER} from '../../utils/preview';
import {SendFields} from './SendFields';

/** A Send's fields in a workflow, saving each change through the editor's own hook. */
function Fields({
  workflowId,
  nodeId,
  follow,
}: {
  workflowId: string;
  nodeId: string;
  follow: number | null;
}) {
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
        follow={follow}
        onConfig={config => update.mutateAsync({id: node.id, config})}
      />
    </div>
  );
}

/** The workflow's first Send, which goes to Build. */
const firstSend = (backend: FakeBackend, workflowId: string) =>
  backend.nodes.find(n => n.workflowId === workflowId && n.type === 'send')!;

/** The saved Default workflow's first Send, with no work item followed. */
async function onSaved(seed?: (backend: FakeBackend) => Promise<unknown>) {
  return renderComponent(async backend => {
    await seed?.(backend);
    const workflowId = backend.workflows[0]!.id;
    return (
      <Fields
        workflowId={workflowId}
        nodeId={firstSend(backend, workflowId).id}
        follow={null}
      />
    );
  });
}

/** The first Send on the board of a task with the work item W1 `Users table`, following W1 or none. */
async function onBoard(follow: number | null) {
  let key = '';
  const app = await renderComponent(async backend => {
    const {projectId} = withProject(backend);
    const task = await backend.api.tasks.createTask({
      projectId,
      title: 'Google auth',
      type: 'feat',
    });
    key = (await backend.api.tasks.getTask({id: task.id}))!.key;
    await backend.api.tasks.workItems.addWorkItem({
      taskId: task.id,
      title: 'Users table',
    });
    const board = backend.workflows.find(w => w.taskId === task.id)!;
    return (
      <Fields
        workflowId={board.id}
        nodeId={firstSend(backend, board.id).id}
        follow={follow}
      />
    );
  });
  return {...app, key};
}

const preview = (title: string) => page.getByRole('group', {name: title});
const part = (label: string) => page.getByRole('region', {name: label});
const inputsOf = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);

/** Build's role, as the backend gives it to the agent. */
const BUILD_ROLE =
  "## Your role as Build\nYou build work items: make the change, run its tests in the combined folder, and fix what fails until they pass. Follow the project's rules.";
const DO_IT =
  'Do W{item.number}, "{item.title}": make the change in your folder, send it to the combined folder, run the tests there and fix what fails until they pass, and mark each of its test cases with set_test_result. End your turn once it is done.';
/** The Default's first Send: the four blocks, then what to do. */
const FIRST_SEND = `{project}\n\n{rules}\n\n{task}\n\n{item}\n\n${DO_IT}`;

describe('a Send’s fields', () => {
  it('picks its agent, saying how that agent is set up in its coding agent’s words', async () => {
    const {backend} = await onSaved(b =>
      b.api.workflows.agents.addAgent({
        workflowId: b.workflows[0]!.id,
        name: 'Reviewer',
        mode: 'plan',
        effort: 'high',
        scope: 'task',
      }),
    );

    await expect
      .element(page.getByRole('combobox', {name: 'Agent'}))
      .toHaveTextContent('Build');
    await expect
      .element(page.getByText('Claude Code · auto · one per item'))
      .toBeVisible();
    await page.getByRole('combobox', {name: 'Agent'}).click();
    await page.getByRole('option', {name: 'Reviewer'}).click();

    await expect
      .element(page.getByText('Claude Code · plan · high · one per task'))
      .toBeVisible();
    await expect
      .element(
        page.getByText(
          'Agents are named and set up in the Agents tab. Reviewer starts working on the first Send to it.',
        ),
      )
      .toBeVisible();
    expect(inputsOf(backend, 'workflows.nodes.updateNode')).toEqual([
      {
        id: firstSend(backend, backend.workflows[0]!.id).id,
        config: {agentId: backend.agents.at(-1)!.id},
      },
    ]);
  });

  it('previews a saved workflow’s Send as written: no tukod part yet, the role, and the message unfilled', async () => {
    await onSaved();

    const shown = preview('Preview · as written');
    await expect
      .element(shown.getByRole('region', {name: 'tukod · always'}))
      .toHaveTextContent(`tukod · always${TUKOD_LATER}`);
    await expect
      .element(shown.getByRole('region', {name: 'Build · Role'}))
      .toHaveTextContent(`Build · Role${BUILD_ROLE}`, {
        normalizeWhitespace: false,
      });
    await expect
      .element(shown.getByRole('region', {name: 'This message'}))
      .toHaveTextContent(`This message${FIRST_SEND}`, {
        normalizeWhitespace: false,
      });
  });

  it('offers the four blocks, filled, before the blanks, and says what a block is', async () => {
    await onSaved();

    expect(
      page
        .getByRole('group', {name: 'Blocks'})
        .getByRole('button')
        .elements()
        .map(b => b.textContent),
    ).toEqual(['{project}', '{rules}', '{task}', '{item}']);
    await expect
      .element(
        page.getByText(
          'A block is the whole current text, filled in when the Send runs. The message is exactly what Build gets: leave the blocks out for a clean slate.',
        ),
      )
      .toBeVisible();
  });

  it('previews exactly what the followed work item’s agent gets: tukod’s part, its role, and the message with its blocks filled', async () => {
    const {key} = await onBoard(1);

    const shown = preview('Preview · as W1 gets it');
    await expect
      .element(shown.getByRole('region', {name: 'tukod · always'}))
      .toHaveTextContent(
        `tukod · alwaysYou are Build, an agent in tukod, on ${key}.`,
      );
    await expect
      .element(shown.getByRole('region', {name: 'Build · Role'}))
      .toHaveTextContent(`Build · Role${BUILD_ROLE}`, {
        normalizeWhitespace: false,
      });
    await expect
      .element(shown.getByRole('region', {name: 'This message'}))
      .toHaveTextContent(
        `This message# Project: linkhq\n\n# Rules of linkhq\n\n# Task ${key}: Google auth\n\n# W1 of ${key}\nTitle: Users table\n\n${DO_IT.replace('{item.number}', '1').replace('{item.title}', 'Users table')}`,
        {normalizeWhitespace: false},
      );
    expect(
      shown
        .getByRole('region')
        .elements()
        .map(e => e.getAttribute('aria-label')),
    ).toEqual(['tukod · always', 'Build · Role', 'This message']);
    await expect
      .element(part('Then'))
      .toHaveTextContent(
        'ThenThe item goes on along its arrow; nothing is wired after this Send, so W1 waits here until Build finishes.',
      );
  });

  it('previews a board’s Send as written when no work item is followed', async () => {
    await onBoard(null);

    const shown = preview('Preview · as written');
    await expect
      .element(shown.getByRole('region', {name: 'tukod · always'}))
      .toHaveTextContent(`tukod · always${TUKOD_LATER}`);
    await expect
      .element(shown.getByRole('region', {name: 'This message'}))
      .toHaveTextContent(`This message${FIRST_SEND}`, {
        normalizeWhitespace: false,
      });
    await expect
      .element(part('Then'))
      .toHaveTextContent(
        'ThenThe item goes on along its arrow; nothing is wired after this Send, so the item waits here until Build finishes.',
      );
  });

  it('saves its message once you leave it, and previews what was saved', async () => {
    const {backend} = await onSaved();
    const box = page.getByRole('textbox', {name: 'Message'});

    await box.fill('');
    await userEvent.tab();
    await expect
      .element(part('This message'))
      .toHaveTextContent(`This message${NO_MESSAGE}`);
    await box.fill('Look at {item.title}');
    await userEvent.tab();

    await expect
      .element(part('This message'))
      .toHaveTextContent('This messageLook at {item.title}');
    const id = firstSend(backend, backend.workflows[0]!.id).id;
    expect(inputsOf(backend, 'workflows.nodes.updateNode')).toEqual([
      {id, config: {text: ''}},
      {id, config: {text: 'Look at {item.title}'}},
    ]);
  });
});
