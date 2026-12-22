import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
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
import {WorkItemHead} from './WorkItemHead';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

/**
 * TUK-1's W1, Google OAuth client, with the description `description`, on a
 * task locked as `locked` says.
 */
async function openHead(
  description = 'Consent URL, token swap and refresh.',
  locked: LockedBy = null,
) {
  const onRemoved = vi.fn<() => void>();
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await addItem(b, seeded, 'Google OAuth client', {description});
    return (
      <ReadOnly value={locked}>
        <WithItem taskId={seeded.taskId} number={1}>
          {({task, item}) => (
            <WorkItemHead task={task} item={item} onRemoved={onRemoved} />
          )}
        </WithItem>
      </ReadOnly>
    );
  });
  await expect
    .element(page.getByRole('heading', {name: 'Google OAuth client'}))
    .toBeVisible();
  return {...mounted, ...seeded, onRemoved};
}

const form = () => page.getByRole('form', {name: 'Edit W1'});
const title = () => form().getByRole('textbox', {name: 'Title'});
const description = () => form().getByRole('textbox', {name: 'Description'});
const removeDialog = () =>
  page.getByRole('alertdialog', {name: 'Remove TUK-1-W1?'});

/** Takes the work item out of the backend, so what is asked of it is refused. */
function removeBehind(backend: FakeBackend, taskId: string) {
  backend.workItems.splice(
    backend.workItems.findIndex(i => i.taskId === taskId && i.number === 1),
    1,
  );
}

describe('WorkItemHead', () => {
  it('shows its key, title and description', async () => {
    await openHead();

    await expect.element(page.getByText('TUK-1-W1')).toBeVisible();
    await expect
      .element(page.getByText('Consent URL, token swap and refresh.'))
      .toBeVisible();
  });

  it('shows no description when it has none', async () => {
    await openHead('');

    const head = page.getByText('TUK-1-W1').element().closest('header')!;
    expect([...head.querySelectorAll('p')].map(p => p.textContent)).toEqual([
      'TUK-1-W1',
    ]);
  });

  it('can’t be edited or removed on a task that can only be read', async () => {
    await openHead(undefined, 'cancelled');

    expect(page.getByRole('button').elements()).toEqual([]);
  });

  it('opens the edit with its title and description, the description focused', async () => {
    await openHead();

    await page.getByRole('button', {name: 'Edit'}).click();

    await expect.element(title()).toHaveValue('Google OAuth client');
    await expect
      .element(description())
      .toHaveValue('Consent URL, token swap and refresh.');
    await expect.element(description()).toHaveFocus();
    await expect
      .element(
        form().getByText(
          'Its agents read the new description on their next turn',
        ),
      )
      .toBeVisible();
    await expect
      .element(page.getByRole('heading', {name: 'Google OAuth client'}))
      .not.toBeInTheDocument();
  });

  it('can’t save a blank title', async () => {
    await openHead();
    await page.getByRole('button', {name: 'Edit'}).click();

    await title().fill('   ');

    await expect
      .element(form().getByRole('button', {name: 'Save'}))
      .toBeDisabled();
  });

  it('saves the title and the description trimmed, and shows them', async () => {
    const {backend, taskId} = await openHead();
    await page.getByRole('button', {name: 'Edit'}).click();

    await title().fill('Google OAuth client, no logs ');
    await description().fill('  Tokens never reach the logs.\n');
    await form().getByRole('button', {name: 'Save'}).click();

    await expect.element(form()).not.toBeInTheDocument();
    await expect
      .element(
        page.getByRole('heading', {name: 'Google OAuth client, no logs'}),
      )
      .toBeVisible();
    await expect
      .element(page.getByText('Tokens never reach the logs.'))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.workItems.updateWorkItem')).toEqual([
      {
        taskId,
        number: 1,
        title: 'Google OAuth client, no logs ',
        description: 'Tokens never reach the logs.',
      },
    ]);
  });

  it('opens the edit afresh after one is cancelled', async () => {
    const {backend} = await openHead();
    await page.getByRole('button', {name: 'Edit'}).click();
    await title().fill('Something else');
    await form().getByRole('button', {name: 'Cancel'}).click();

    await page.getByRole('button', {name: 'Edit'}).click();

    await expect.element(title()).toHaveValue('Google OAuth client');
    expect(callsTo(backend, 'tasks.workItems.updateWorkItem')).toEqual([]);
  });

  it('says why an edit was refused, keeping it open, and forgets the refusal on the next edit', async () => {
    const {backend, taskId} = await openHead();
    await page.getByRole('button', {name: 'Edit'}).click();
    await title().fill('Renamed');
    removeBehind(backend, taskId);

    await form().getByRole('button', {name: 'Save'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The task has no work item W1.');
    await expect.element(title()).toHaveValue('Renamed');
    await form().getByRole('button', {name: 'Cancel'}).click();
    await page.getByRole('button', {name: 'Edit'}).click();
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });

  it('asks before removing it, and keeps it on Keep it', async () => {
    const {backend, onRemoved} = await openHead();

    await page.getByRole('button', {name: 'Remove W1'}).click();
    await expect
      .element(
        removeDialog().getByText(
          'Its test cases go with it. What it changed in the task’s folder stays. This can’t be undone.',
        ),
      )
      .toBeVisible();
    await removeDialog().getByRole('button', {name: 'Keep it'}).click();

    await expect.element(removeDialog()).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.workItems.removeWorkItem')).toEqual([]);
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it('removes it once confirmed, then says so', async () => {
    const {backend, taskId, onRemoved} = await openHead();

    await page.getByRole('button', {name: 'Remove W1'}).click();
    await removeDialog()
      .getByRole('button', {name: 'Remove work item'})
      .click();

    await expect.poll(() => onRemoved.mock.calls.length).toBe(1);
    expect(callsTo(backend, 'tasks.workItems.removeWorkItem')).toEqual([
      {taskId, number: 1},
    ]);
    expect(backend.workItems).toEqual([]);
  });

  it('says why removing it was refused, and stays', async () => {
    const {backend, taskId, onRemoved} = await openHead();
    removeBehind(backend, taskId);

    await page.getByRole('button', {name: 'Remove W1'}).click();
    await removeDialog()
      .getByRole('button', {name: 'Remove work item'})
      .click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The task has no work item W1.');
    await expect.element(removeDialog()).not.toBeInTheDocument();
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it('can’t be removed while it is being done, saying how to stop it', async () => {
    const {backend, taskId, onRemoved} = await openHead();
    backend.startItem(taskId, 1);

    await page.getByRole('button', {name: 'Remove W1'}).click();
    await removeDialog()
      .getByRole('button', {name: 'Remove work item'})
      .click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        'W1 is being done now. Move the task out of its column first, which stops it.',
      );
    expect(backend.workItems).toHaveLength(1);
    expect(onRemoved).not.toHaveBeenCalled();
  });
});
