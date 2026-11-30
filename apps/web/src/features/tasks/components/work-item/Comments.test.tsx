import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {BoardWorkItem, Task, Workflow} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {useSessionFeeds} from '../../hooks/use-session-feeds';
import {
  addItem,
  callsTo,
  type Seeded,
  seedTask,
  WithItem,
} from '../../testing/seed';
import {Comments} from './Comments';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

/** The comments fed by the streams of W1's sessions, as its page feeds them. */
function Fed({
  task,
  board,
  item,
}: {
  task: Task;
  board: Workflow;
  item: BoardWorkItem;
}) {
  const {feeds, listeners} = useSessionFeeds(item.sessions.map(s => s.id));
  return (
    <>
      {listeners}
      <Comments task={task} item={item} columns={board.columns} feeds={feeds} />
    </>
  );
}

/** W1's comments, once `more` has given it its sessions. */
async function openComments(
  more?: (b: FakeBackend, seeded: Seeded) => void | Promise<void>,
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await addItem(b, seeded, 'Google OAuth client', {column: 'doing'});
    await more?.(b, seeded);
    return (
      <WithItem taskId={seeded.taskId} number={1}>
        {given => <Fed {...given} />}
      </WithItem>
    );
  });
  await expect.element(comments()).toBeVisible();
  return {...mounted, ...seeded};
}

const comments = () => page.getByRole('region', {name: 'Comments'});
const thread = () => comments().getByRole('log', {name: 'Thread'});
const composer = () => comments().getByRole('textbox', {name: 'Message'});

describe('Comments', () => {
  it('says nothing has happened yet while no agent has started on it', async () => {
    await openComments();

    await expect
      .element(
        thread().getByText(
          'Nothing yet: what its agents do shows here once one starts on it.',
        ),
      )
      .toBeVisible();
    await expect
      .element(composer())
      .toHaveAttribute('placeholder', 'Leave a comment for Claude Code…');
  });

  it('offers no session picker for one session', async () => {
    await openComments((b, {taskId}) => {
      const own = b.addWorkItemSession(taskId, 1);
      b.agentDoes(own.id, {type: 'message', text: 'The client is built.'});
    });

    await expect
      .element(thread().getByText('The client is built.'))
      .toBeVisible();
    await expect
      .element(comments().getByRole('combobox', {name: 'Sessions'}))
      .not.toBeInTheDocument();
  });

  it('names its agent by the work item it works on, as Claude Code on W1', async () => {
    await openComments((b, {taskId}) => {
      const own = b.addWorkItemSession(taskId, 1);
      b.agentDoes(own.id, {type: 'message', text: 'The client is built.'});
    });

    await expect
      .element(thread().getByText('The client is built.'))
      .toBeVisible();
    await expect
      .element(thread().getByText('Claude Code on W1', {exact: true}))
      .toBeVisible();
  });

  it('picks its sessions from a quiet list in its head, with no caption', async () => {
    await openComments((b, {taskId}) => {
      b.addWorkItemSession(taskId, 1);
      b.addWorkItemSession(taskId, 1);
    });

    const sessions = comments().getByRole('combobox', {name: 'Sessions'});
    await expect.element(sessions).toHaveTextContent('All sessions');
    expect(comments().getByText('Sessions', {exact: true}).elements()).toEqual(
      [],
    );
    expect(getComputedStyle(sessions.element()).fontSize).toBe('12px');
    expect(getComputedStyle(sessions.element()).borderBottomWidth).toBe('0px');
  });

  it('says a comment typed while an agent works stops its turn, never that it waits', async () => {
    await openComments((b, {taskId}) => {
      b.setStatus(b.addWorkItemSession(taskId, 1).id, 'working');
    });

    await composer().fill('Drop the debug line.');

    await expect
      .element(comments().getByText('Enter stops the turn and sends it now'))
      .toBeVisible();
    expect(
      comments().getByText('sends after this turn', {exact: false}).elements(),
    ).toEqual([]);
    await expect
      .element(comments().getByRole('button', {name: 'Send now'}))
      .toBeVisible();
  });

  it('offers every session by name, and all of them, once it has more than one', async () => {
    await openComments((b, {taskId, column}) => {
      b.addWorkItemSession(taskId, 1);
      const review = b.addWorkItemSession(taskId, 1);
      b.sessions.find(s => s.id === review.id)!.columnId = column.review;
    });

    await comments().getByRole('combobox', {name: 'Sessions'}).click();

    expect(
      page
        .getByRole('option')
        .elements()
        .map(option => option.textContent),
    ).toEqual(['All sessions', 'Its own session', 'Review’s session']);
  });

  it('waits on you while one agent waits, though another works', async () => {
    await openComments((b, {taskId}) => {
      const working = b.addWorkItemSession(taskId, 1);
      const waiting = b.addWorkItemSession(taskId, 1);
      b.setStatus(working.id, 'working');
      b.setStatus(waiting.id, 'waiting');
    });

    await expect.element(comments().getByText('waiting for you')).toBeVisible();
    await expect
      .element(comments().getByText('answer above, or stop the turn'))
      .toBeVisible();
  });

  it('says a comment stops the turn while an agent works', async () => {
    await openComments((b, {taskId}) => {
      b.setStatus(b.addWorkItemSession(taskId, 1).id, 'working');
    });

    await expect.element(comments().getByText('working')).toBeVisible();
    await expect
      .element(comments().getByText('a comment stops its turn and goes next'))
      .toBeVisible();
  });

  it('stops the session whose agent is on a turn, not the last one', async () => {
    const {backend} = await openComments((b, {taskId}) => {
      const working = b.addWorkItemSession(taskId, 1);
      b.addWorkItemSession(taskId, 1);
      b.agentHolds(working.id);
      void b.api.sessions.sendMessage({sessionId: working.id, text: 'Go on.'});
    });
    const working = backend.sessions[0]!;
    await expect.element(comments().getByText('working')).toBeVisible();

    await comments().getByRole('button', {name: 'Stop'}).click();

    await expect
      .poll(() => callsTo(backend, 'sessions.stopSession'))
      .toEqual([{sessionId: working.id}]);
  });

  it('sends a comment to the agent on it, and clears the box', async () => {
    const {backend, taskId} = await openComments();

    await composer().fill('Drop the debug line.');
    await userEvent.keyboard('{Enter}');

    await expect.element(composer()).toHaveValue('');
    expect(callsTo(backend, 'tasks.board.commentOnWorkItem')).toEqual([
      {taskId, number: 1, text: 'Drop the debug line.'},
    ]);
  });

  it('says why a comment was refused, until one is sent', async () => {
    const {backend} = await openComments();
    const [item] = backend.workItems.splice(0, 1);

    await composer().fill('Hello?');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(comments().getByRole('alert'))
      .toHaveTextContent('The task has no work item W1.');
    backend.workItems.push(item!);
    await composer().fill('Hello again?');
    await userEvent.keyboard('{Enter}');
    await expect.element(comments().getByRole('alert')).not.toBeInTheDocument();
  });

  it('answers a question in words, sending only the words', async () => {
    const {backend, taskId} = await openComments((b, {taskId: task}) => {
      const own = b.addWorkItemSession(task, 1);
      const options = [{label: 'openid email profile', description: null}];
      b.questions.push({
        id: 'question-1',
        taskId: task,
        number: 1,
        text: 'Which scopes do we ask for?',
        options,
        multiple: false,
        chosenOptions: [],
        customAnswer: null,
        answeredAt: null,
        workItemId: b.workItems[0]!.id,
        sessionId: own.id,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      b.agentDoes(own.id, {
        type: 'event',
        event: 'question_asked',
        data: {
          number: 1,
          text: 'Which scopes do we ask for?',
          options,
          multiple: false,
        },
      });
    });
    const question = comments().getByRole('form', {
      name: 'Q1 Which scopes do we ask for?',
    });

    await expect
      .element(question.getByText('The answer goes to Claude Code on W1'))
      .toBeVisible();
    await question
      .getByRole('textbox', {name: 'Your own words'})
      .fill('Only email');
    await question.getByRole('button', {name: 'Answer'}).click();

    await expect
      .poll(() => callsTo(backend, 'tasks.questions.answerQuestion'))
      .toEqual([{taskId, number: 1, answer: {text: 'Only email'}}]);
  });

  it('answers what an agent asks to run in the session that asked', async () => {
    const {backend} = await openComments((b, {taskId}) => {
      b.addWorkItemSession(taskId, 1);
      const asker = b.addWorkItemSession(taskId, 1);
      b.setStatus(asker.id, 'working');
      b.agentDoes(asker.id, {
        type: 'permission',
        toolCallId: 't9',
        title: 'pnpm db:migrate',
      });
    });
    const asker = backend.sessions[1]!;

    await thread().getByRole('button', {name: 'Reject'}).click();

    await expect
      .poll(() => callsTo(backend, 'sessions.answerPermission'))
      .toEqual([{sessionId: asker.id, toolCallId: 't9', decision: 'reject'}]);
  });
});
