import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {type LockedBy, ReadOnly} from '../../hooks/read-only';
import {addItem, callsTo, type Seeded, seedTask} from '../../testing/seed';
import {TestCases} from './TestCases';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

type Status = 'passed' | 'failed' | 'untested';

/**
 * W1's test cases, as `tests` gives them: what each checks, should do, its
 * mark and note; on a task locked as `locked` says.
 */
async function openTests(
  tests: Array<[string, string, Status, string | null]> = [],
  locked: LockedBy = null,
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await addItem(b, seeded, 'Google OAuth client');
    for (const [text, expected, status, note] of tests) {
      const made = await b.api.tasks.testCases.addTestCase({
        taskId: seeded.taskId,
        number: 1,
        text,
        expected,
      });
      Object.assign(
        b.testCases.find(t => t.id === made.id)!,
        {status, note},
      );
    }
    const {taskId, projectId} = seeded;
    return (
      <ReadOnly value={locked}>
        <TestCases task={{id: taskId, projectId}} number={1} />
      </ReadOnly>
    );
  });
  await expect.element(section()).toBeVisible();
  return {...mounted, ...seeded};
}

const section = () => page.getByRole('region', {name: 'Test cases'});
const form = () => section().getByRole('form', {name: 'New test case'});
const rows = () =>
  section()
    .getByRole('listitem')
    .elements()
    .map(row => row.textContent);

/** Takes W1 out of the backend, so a new test case for it is refused. */
function removeBehind(backend: FakeBackend) {
  backend.workItems.splice(0, 1);
}

describe('TestCases', () => {
  it('says there are none yet', async () => {
    await openTests();

    await expect.element(section().getByText('None yet')).toBeVisible();
    expect(rows()).toEqual([]);
  });

  it('counts the passed ones, and marks each by how it went', async () => {
    await openTests([
      ['Builds the consent URL', '', 'passed', null],
      [
        'Keeps tokens out of the logs',
        'No token text',
        'failed',
        'A debug line',
      ],
      ['Retries once on a 5xx', '', 'untested', null],
      ['Refreshes an expired token', '', 'passed', null],
    ]);

    await expect.element(section().getByText('2 of 4 passed')).toBeVisible();
    expect(rows()).toEqual([
      'T1Builds the consent URL',
      'T2Keeps tokens out of the logs· No token textA debug line',
      'T3Retries once on a 5xx',
      'T4Refreshes an expired token',
    ]);
    expect(
      section()
        .getByRole('img')
        .elements()
        .map(mark => mark.getAttribute('aria-label')),
    ).toEqual(['Passed', 'Failed', 'Not tested yet', 'Passed']);
  });

  it('only shows them on a task that can only be read', async () => {
    await openTests(
      [['Builds the consent URL', '', 'passed', null]],
      'approved',
    );

    await expect.element(section().getByText('1 of 1 passed')).toBeVisible();
    expect(section().getByRole('button').elements()).toEqual([]);
  });

  it('says what the next one becomes', async () => {
    await openTests([
      ['Builds the consent URL', '', 'passed', null],
      ['Refreshes an expired token', '', 'passed', null],
    ]);

    await section().getByRole('button', {name: 'Add a test case'}).click();

    await expect.element(form().getByText('Becomes T3')).toBeVisible();
    await expect.element(form().getByLabelText('What it checks')).toHaveFocus();
  });

  it('calls the first one T1', async () => {
    await openTests();

    await section().getByRole('button', {name: 'Add a test case'}).click();

    await expect.element(form().getByText('Becomes T1')).toBeVisible();
  });

  it('can’t add one that says nothing of what it checks', async () => {
    await openTests();
    await section().getByRole('button', {name: 'Add a test case'}).click();

    await form().getByLabelText('What it checks').fill('  ');

    await expect
      .element(form().getByRole('button', {name: 'Add'}))
      .toBeDisabled();
  });

  it('adds one with what should happen trimmed, then closes, empty for the next', async () => {
    const {backend, taskId} = await openTests();
    await section().getByRole('button', {name: 'Add a test case'}).click();

    await form().getByLabelText('What it checks').fill('Signs out cleanly');
    await form()
      .getByLabelText('What should happen')
      .fill('  No token in the keychain ');
    await form().getByRole('button', {name: 'Add'}).click();

    await expect.element(form()).not.toBeInTheDocument();
    expect(rows()).toEqual(['T1Signs out cleanly· No token in the keychain']);
    await expect.element(section().getByText('0 of 1 passed')).toBeVisible();
    expect(callsTo(backend, 'tasks.testCases.addTestCase')).toEqual([
      {
        taskId,
        number: 1,
        text: 'Signs out cleanly',
        expected: 'No token in the keychain',
      },
    ]);
    await section().getByRole('button', {name: 'Add a test case'}).click();
    await expect
      .element(form().getByLabelText('What it checks'))
      .toHaveValue('');
    await expect
      .element(form().getByLabelText('What should happen'))
      .toHaveValue('');
  });

  it('sends nothing for what should happen when it is left blank', async () => {
    const {backend, taskId} = await openTests();
    await section().getByRole('button', {name: 'Add a test case'}).click();

    await form().getByLabelText('What it checks').fill('Signs out cleanly');
    await form().getByLabelText('What should happen').fill('   ');
    await form().getByRole('button', {name: 'Add'}).click();

    await expect.element(form()).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.testCases.addTestCase')).toEqual([
      {taskId, number: 1, text: 'Signs out cleanly'},
    ]);
  });

  it('closes on Cancel, adding nothing', async () => {
    const {backend} = await openTests();
    await section().getByRole('button', {name: 'Add a test case'}).click();

    await form().getByLabelText('What it checks').fill('Signs out cleanly');
    await form().getByRole('button', {name: 'Cancel'}).click();

    await expect.element(form()).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.testCases.addTestCase')).toEqual([]);
  });

  it('says why one was refused, keeping it open, until it is opened again', async () => {
    const {backend} = await openTests();
    await section().getByRole('button', {name: 'Add a test case'}).click();
    await form().getByLabelText('What it checks').fill('Signs out cleanly');
    removeBehind(backend);

    await form().getByRole('button', {name: 'Add'}).click();

    await expect
      .element(section().getByRole('alert'))
      .toHaveTextContent('The task has no work item W1.');
    await expect
      .element(form().getByLabelText('What it checks'))
      .toHaveValue('Signs out cleanly');
    await form().getByRole('button', {name: 'Cancel'}).click();
    await section().getByRole('button', {name: 'Add a test case'}).click();
    await expect.element(section().getByRole('alert')).not.toBeInTheDocument();
  });
});
