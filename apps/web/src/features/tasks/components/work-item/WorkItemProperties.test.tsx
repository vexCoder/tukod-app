import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {type LockedBy, ReadOnly} from '../../hooks/read-only';
import {
  addItem,
  callsTo,
  type Seeded,
  seedTask,
  WithItem,
} from '../../testing/seed';
import {WorkItemProperties} from './WorkItemProperties';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

/** W1's properties, once `more` has set it up, on a task locked as `locked` says. */
async function openProperties(
  more: (b: FakeBackend, seeded: Seeded) => Promise<unknown> = (b, seeded) =>
    addItem(b, seeded, 'Google OAuth client'),
  locked: LockedBy = null,
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await more(b, seeded);
    return (
      <ReadOnly value={locked}>
        <WithItem taskId={seeded.taskId} number={1}>
          {({task, item}) => <WorkItemProperties task={task} item={item} />}
        </WithItem>
      </ReadOnly>
    );
  });
  await expect.element(properties()).toBeVisible();
  return {...mounted, ...seeded};
}

const properties = () => page.getByRole('complementary', {name: 'Properties'});
const property = (name: string) => properties().getByRole('region', {name});

describe('WorkItemProperties', () => {
  it('says whether it is to do, being done or done, as its agent goes on', async () => {
    const {backend, taskId} = await openProperties();
    await expect.element(property('Status')).toHaveTextContent('StatusTo do');

    backend.startItem(taskId, 1);
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusBeing done now');
    backend.finishItem(taskId, 1);

    await expect.element(property('Status')).toHaveTextContent('StatusDone');
  });

  it('says it is to do again for the changes asked for', async () => {
    await openProperties(async (b, seeded) => {
      await addItem(b, seeded, 'Google OAuth client');
      b.changeWorkItem(seeded.taskId, 1, {request: 'Check the state too.'});
    });

    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusTo doChanges asked for');
  });

  it('has only its status, milestone, goals and labels: agents, folder and moves are its task’s', async () => {
    await openProperties();

    expect(
      [...properties().element().querySelectorAll('section')].map(section =>
        section.getAttribute('aria-label'),
      ),
    ).toEqual(['Status', 'Milestone', 'Goals', 'Labels']);
  });

  it('says when it is in no milestone and serves no goal', async () => {
    await openProperties();

    await expect
      .element(property('Milestone'))
      .toHaveTextContent('MilestoneIn no milestone');
    await expect
      .element(property('Goals'))
      .toHaveTextContent('GoalsIt serves no goal yet');
  });

  it('shows its milestone, and only the goals it serves', async () => {
    await openProperties(async (b, seeded) => {
      const {taskId} = seeded;
      await b.api.tasks.milestones.addMilestone({
        taskId,
        title: 'Sign-in works',
        description: 'The OAuth client and its callback',
      });
      await b.api.tasks.goals.addGoal({
        taskId,
        text: 'People sign in with Google',
        description: '',
      });
      await b.api.tasks.goals.addGoal({
        taskId,
        text: 'Sessions survive a restart',
        description: 'Tokens live in the OS keychain',
      });
      await addItem(b, seeded, 'Google OAuth client', {
        milestone: 1,
        goals: [2],
      });
    });

    await expect
      .element(property('Milestone'))
      .toHaveTextContent(
        'MilestoneM1Sign-in worksThe OAuth client and its callback',
      );
    await expect
      .element(property('Goals'))
      .toHaveTextContent(
        'GoalsG2Sessions survive a restartTokens live in the OS keychain',
      );
  });

  it('adds a label to it from the project’s labels', async () => {
    let db = '';
    const {backend, taskId} = await openProperties(async (b, seeded) => {
      const {projectId} = seeded;
      await b.api.projects.labels.addLabel({projectId, name: 'api'});
      db = (await b.api.projects.labels.addLabel({projectId, name: 'db'})).id;
      await addItem(b, seeded, 'Google OAuth client');
    });

    await property('Labels').getByRole('button', {name: 'Add a label'}).click();
    await page.getByRole('option', {name: 'db'}).click();

    await expect
      .poll(() => callsTo(backend, 'tasks.workItems.updateWorkItem'))
      .toEqual([{taskId, number: 1, labelIds: [db]}]);
    await expect
      .element(property('Labels').getByRole('button', {name: 'Remove db'}))
      .toBeVisible();
  });

  it('shows a label picked at once, and takes it off again with why once refused', async () => {
    const {backend} = await openProperties(async (b, seeded) => {
      await b.api.projects.labels.addLabel({
        projectId: seeded.projectId,
        name: 'db',
      });
      await addItem(b, seeded, 'Google OAuth client');
    });
    let refuse!: () => void;
    backend.api.tasks.workItems.updateWorkItem = () =>
      new Promise((_, reject) => {
        refuse = () => reject(new Error('The task has no work item W1.'));
      });
    const chip = () =>
      property('Labels').getByRole('button', {name: 'Remove db'});

    await property('Labels').getByRole('button', {name: 'Add a label'}).click();
    await page.getByRole('option', {name: 'db'}).click();
    await expect.element(chip()).toBeVisible();
    await expect.poll(() => refuse).toBeTypeOf('function');
    refuse();

    await expect
      .element(properties().getByRole('alert'))
      .toHaveTextContent('The task has no work item W1.');
    await expect.element(chip()).not.toBeInTheDocument();
  });

  it('only shows its labels on a task that can only be read', async () => {
    await openProperties(async (b, seeded) => {
      const {projectId} = seeded;
      await b.api.projects.labels.addLabel({projectId, name: 'api'});
      const db = await b.api.projects.labels.addLabel({projectId, name: 'db'});
      await addItem(b, seeded, 'Google OAuth client', {labelIds: [db.id]});
    }, 'archived');

    await expect.element(property('Labels')).toHaveTextContent('Labelsdb');
    expect(property('Labels').getByRole('button').elements()).toEqual([]);
  });

  it('says it has no labels on a task that can only be read', async () => {
    await openProperties(undefined, 'cancelled');

    await expect
      .element(property('Labels'))
      .toHaveTextContent('LabelsNo labels');
  });
});
