import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {BoardTask} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {callsTo, type Seeded, seedTask, WithTask} from '../testing/seed';
import {useAgentSwitch} from './use-agent-switch';

/** What a row does with the hook: a button for each agent that says what it is doing. */
function Agents({task}: {task: BoardTask}) {
  const {press, error} = useAgentSwitch(task);
  return (
    <>
      {task.agents.map(agent => (
        <button key={agent.id} type="button" onClick={() => press(agent)}>
          {agent.name}: {agent.running ? 'running' : agent.why}
        </button>
      ))}
      {error !== null && <p role="alert">{error}</p>}
    </>
  );
}

/** TUK-1 with Build told to do it, once `seed` has set it up. */
async function open(seed: (b: FakeBackend, seeded: Seeded) => unknown) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await seed(b, seeded);
    return (
      <WithTask taskId={seeded.taskId}>
        {({card}) => <Agents task={card} />}
      </WithTask>
    );
  });
  return {...mounted, ...seeded};
}

const runs = (b: FakeBackend, {taskId}: Seeded) =>
  b.setStatus(b.addAgentSession(taskId).id, 'working');
const loops = (b: FakeBackend, {taskId}: Seeded) => {
  b.addAgentSession(taskId);
  b.stopLoop(taskId, b.nodes.find(n => n.type === 'send')!.id);
};
const build = (doing: string) =>
  page.getByRole('button', {name: `Build: ${doing}`});
const alert = () => page.getByRole('alert');

describe('useAgentSwitch', () => {
  it('stops an agent that runs', async () => {
    const {backend, taskId, buildId} = await open(runs);

    await build('running').click();

    await expect.element(build('stopped')).toBeVisible();
    expect(callsTo(backend, 'tasks.board.stopAgent')).toEqual([
      {taskId, agentId: buildId},
    ]);
    expect(callsTo(backend, 'tasks.board.continueAgent')).toEqual([]);
  });

  it('has one that stopped go on', async () => {
    const {backend, taskId, buildId} = await open(loops);

    await build('loop').click();

    await expect.element(build('loop')).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.board.continueAgent')).toEqual([
      {taskId, agentId: buildId},
    ]);
    expect(callsTo(backend, 'tasks.board.stopAgent')).toEqual([]);
    expect(alert().elements()).toEqual([]);
  });

  it('says why it can’t go on, and forgets it on the next try', async () => {
    const {backend, taskId, buildId} = await open(loops);
    const [agent] = backend.agents.splice(
      backend.agents.findIndex(a => a.id === buildId),
      1,
    );

    await build('loop').click();
    await expect
      .element(alert())
      .toHaveTextContent(
        'The workflow no longer has the agent it was for. Move the task instead.',
      );
    backend.agents.push(agent!);
    backend.changeTask(taskId, {});
    await build('loop').click();

    await expect.element(alert()).not.toBeInTheDocument();
    await expect.element(build('loop')).not.toBeInTheDocument();
  });

  it('says why a call failed', async () => {
    const {backend} = await open(runs);
    backend.api.tasks.board.stopAgent = async () => {
      throw new Error('The database is locked.');
    };

    await build('running').click();

    await expect.element(alert()).toHaveTextContent('The database is locked.');
    await expect.element(build('running')).toBeVisible();
  });
});
