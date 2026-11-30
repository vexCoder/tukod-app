import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {OneLine} from '@/features/board/utils/one-line';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {
  addItem,
  callsTo,
  type Seeded,
  seedTask,
  WithItem,
} from '../testing/seed';
import {WorkItemProperties} from './WorkItemProperties';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

/** W1's properties, once `more` has set it up, with its one line `line`. */
async function openProperties(
  more?: (b: FakeBackend, seeded: Seeded) => Promise<unknown>,
  line: OneLine | null = null,
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await (more ?? (() => addItem(b, seeded, 'Google OAuth client')))(
      b,
      seeded,
    );
    return (
      <WithItem taskId={seeded.taskId} number={1}>
        {({task, board, item}) => (
          <WorkItemProperties
            task={task}
            item={item}
            board={board}
            line={line}
          />
        )}
      </WithItem>
    );
  });
  await expect.element(properties()).toBeVisible();
  return {...mounted, ...seeded};
}

const properties = () => page.getByRole('complementary', {name: 'Properties'});
const property = (name: string) => properties().getByRole('region', {name});
const inColumn =
  (column: keyof Seeded['column']) => (b: FakeBackend, seeded: Seeded) =>
    addItem(b, seeded, 'Google OAuth client', {column});

describe('WorkItemProperties', () => {
  it('says where it is, that it waits for you, and that you work it there', async () => {
    await openProperties(inColumn('todo'));

    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusTodo· Waits for youYou work it here');
  });

  it('says what its agent may do in an agent’s column, and that it is idle', async () => {
    await openProperties(inColumn('review'));

    await expect
      .element(property('Status'))
      .toHaveTextContent(
        'StatusReview· Claude Code is idleClaude Code can only read here',
      );
  });

  it('says what its one line says', async () => {
    await openProperties(inColumn('doing'), {
      tone: 'failed',
      about: 'check',
      text: 'pnpm lint failed',
    } as OneLine);

    await expect
      .element(property('Status'))
      .toHaveTextContent(
        'StatusIn progress· pnpm lint failedClaude Code can change code here',
      );
  });

  it('says so when it is in no column', async () => {
    await openProperties(async (b, seeded) => {
      const item = await addItem(b, seeded, 'Google OAuth client');
      b.changeWorkItem(seeded.taskId, item.number, {columnId: null});
    });

    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusIn no column· Waits for youYou work it here');
  });

  it('offers each way you move it on, and to where', async () => {
    await openProperties(inColumn('review'));

    expect(
      property('Move to')
        .getByRole('button')
        .elements()
        .map(button => button.textContent),
    ).toEqual(['Approve→ Done', 'Changes requested→ In progress']);
  });

  it('says when you move it nowhere from its column, and how it goes on by itself', async () => {
    await openProperties(inColumn('doing'));

    await expect
      .element(property('Move to'))
      .toHaveTextContent(
        'Move toNothing you move from hereGoes to Review by itself when Claude Code finishes.',
      );
  });

  it('moves it along a transition that asks for nothing', async () => {
    const {backend, taskId, transition} = await openProperties(
      inColumn('todo'),
    );

    await property('Move to')
      .getByRole('button', {name: 'Start → In progress'})
      .click();

    await expect
      .element(property('Status'))
      .toHaveTextContent(
        'StatusIn progress· Claude Code is idleClaude Code can change code here',
      );
    expect(callsTo(backend, 'tasks.board.moveWorkItem')).toEqual([
      {taskId, number: 1, transitionId: transition.start},
    ]);
  });

  it('asks what a transition needs first, and sends it trimmed', async () => {
    const {backend, taskId, transition} = await openProperties(
      inColumn('review'),
    );
    const form = () =>
      page.getByRole('form', {name: 'Move W1 along Changes requested'});

    await property('Move to')
      .getByRole('button', {name: 'Changes requested → In progress'})
      .click();
    await expect
      .element(form().getByText('W1 goes to In progress'))
      .toBeVisible();
    await expect.element(form().getByLabelText('What to fix')).toHaveFocus();
    await expect
      .element(form().getByRole('button', {name: 'Changes requested'}))
      .toBeDisabled();
    await form().getByLabelText('What to fix').fill('  Keep auth.provider ');
    await form().getByRole('button', {name: 'Changes requested'}).click();

    await expect.element(form()).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.board.moveWorkItem')).toEqual([
      {
        taskId,
        number: 1,
        transitionId: transition.changes,
        form: 'Keep auth.provider',
      },
    ]);
  });

  it('gives up a transition’s question on Cancel, and asks it afresh next time', async () => {
    const {backend} = await openProperties(inColumn('review'));
    const form = () =>
      page.getByRole('form', {name: 'Move W1 along Changes requested'});
    const changes = property('Move to').getByRole('button', {
      name: 'Changes requested → In progress',
    });

    await changes.click();
    await form().getByLabelText('What to fix').fill('Keep auth.provider');
    await form().getByRole('button', {name: 'Cancel'}).click();
    await expect.element(form()).not.toBeInTheDocument();
    await changes.click();

    await expect.element(form().getByLabelText('What to fix')).toHaveValue('');
    expect(callsTo(backend, 'tasks.board.moveWorkItem')).toEqual([]);
  });

  it('says why a check refused the move', async () => {
    await openProperties(async (b, seeded) => {
      await addItem(b, seeded, 'Google OAuth client', {column: 'review'});
      b.transitions.find(t => t.id === seeded.transition.approve)!.before = [
        {type: 'run_check', command: 'pnpm lint'},
      ];
      b.checkResults.set('pnpm lint', {exitCode: 1, output: ''});
    });

    await property('Move to')
      .getByRole('button', {name: 'Approve → Done'})
      .click();

    await expect
      .element(property('Move to').getByRole('alert'))
      .toHaveTextContent(
        'Approve refused: `pnpm lint` failed, with exit code 1.',
      );
  });

  it('says why a move was refused outright', async () => {
    const {backend} = await openProperties(inColumn('todo'));
    backend.workItems.splice(0, 1);

    await property('Move to')
      .getByRole('button', {name: 'Start → In progress'})
      .click();

    await expect
      .element(property('Move to').getByRole('alert'))
      .toHaveTextContent('The task has no work item W1.');
  });

  it('approves it, and takes the approval back', async () => {
    const {backend, taskId} = await openProperties();

    await expect
      .element(property('Approval'))
      .toHaveTextContent('ApprovalNot approvedApprove');
    await property('Approval').getByRole('button', {name: 'Approve'}).click();
    await expect
      .element(property('Approval'))
      .toHaveTextContent('ApprovalApprovedTake back');
    await property('Approval').getByRole('button', {name: 'Take back'}).click();

    await expect
      .element(property('Approval'))
      .toHaveTextContent('ApprovalNot approvedApprove');
    expect(callsTo(backend, 'tasks.workItems.approveWorkItem')).toEqual([
      {taskId, number: 1},
    ]);
    expect(callsTo(backend, 'tasks.workItems.unapproveWorkItem')).toEqual([
      {taskId, number: 1},
    ]);
  });

  it('says why an approval was refused', async () => {
    const {backend} = await openProperties();
    backend.workItems.splice(0, 1);

    await property('Approval').getByRole('button', {name: 'Approve'}).click();

    await expect
      .element(properties().getByRole('alert'))
      .toHaveTextContent('The task has no work item W1.');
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

  it('adds a tag to it from the project’s tags', async () => {
    let db = '';
    const {backend, taskId} = await openProperties(async (b, seeded) => {
      const {projectId} = seeded;
      await b.api.projects.tags.addTag({projectId, name: 'api'});
      db = (await b.api.projects.tags.addTag({projectId, name: 'db'})).id;
      await addItem(b, seeded, 'Google OAuth client');
    });

    await property('Tags').getByRole('button', {name: 'Add a tag'}).click();
    await page.getByRole('option', {name: 'db'}).click();

    await expect
      .poll(() => callsTo(backend, 'tasks.workItems.updateWorkItem'))
      .toEqual([{taskId, number: 1, tagIds: [db]}]);
    await expect
      .element(property('Tags').getByRole('button', {name: 'Remove db'}))
      .toBeVisible();
  });

  it('shows a tag picked at once, and takes it off again with why once refused', async () => {
    const {backend} = await openProperties(async (b, seeded) => {
      await b.api.projects.tags.addTag({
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
      property('Tags').getByRole('button', {name: 'Remove db'});

    await property('Tags').getByRole('button', {name: 'Add a tag'}).click();
    await page.getByRole('option', {name: 'db'}).click();
    await expect.element(chip()).toBeVisible();
    await expect.poll(() => refuse).toBeTypeOf('function');
    refuse();

    await expect
      .element(properties().getByRole('alert'))
      .toHaveTextContent('The task has no work item W1.');
    await expect.element(chip()).not.toBeInTheDocument();
  });
});
