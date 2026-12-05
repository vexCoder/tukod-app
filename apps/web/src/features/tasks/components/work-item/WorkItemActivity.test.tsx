import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {BoardWorkItem, Task, Workflow} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {type LockedBy, ReadOnly} from '../../hooks/read-only';
import {useSessionFeeds} from '../../hooks/use-session-feeds';
import {
  addItem,
  callsTo,
  type Seeded,
  seedTask,
  WithItem,
} from '../../testing/seed';
import {WorkItemActivity} from './WorkItemActivity';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

/** The activity fed by the streams of W1's sessions, as its page feeds it. */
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
      <WorkItemActivity
        task={task}
        item={item}
        agents={board.agents}
        feeds={feeds}
      />
    </>
  );
}

/** W1's activity, in In progress, once `more` has given it its sessions. */
async function openActivity(
  more?: (b: FakeBackend, seeded: Seeded) => void | Promise<void>,
  locked: LockedBy = null,
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await addItem(b, seeded, 'Google OAuth client', {column: 'doing'});
    await more?.(b, seeded);
    return (
      <ReadOnly value={locked}>
        <WithItem taskId={seeded.taskId} number={1}>
          {given => <Fed {...given} />}
        </WithItem>
      </ReadOnly>
    );
  });
  await expect.element(activity()).toBeVisible();
  return {...mounted, ...seeded};
}

const activity = () => page.getByRole('region', {name: 'Activity'});
/** A one-pixel PNG, in base64. */
const DOT =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const thread = () => activity().getByRole('log', {name: 'Thread'});
const composer = () => activity().getByRole('textbox', {name: 'Message'});
/** Who each message in the thread is from, in order. */
const authors = () =>
  thread()
    .getByRole('article')
    .elements()
    .map(a => a.getAttribute('aria-label')!.replace(/ at \d\d:\d\d$/, ''));

describe('WorkItemActivity', () => {
  it('says nothing has happened yet while no agent has started on it', async () => {
    await openActivity();

    await expect
      .element(
        thread().getByText(
          'Nothing yet: what its agents do shows here once one starts on it.',
        ),
      )
      .toBeVisible();
    await expect
      .element(composer())
      .toHaveAttribute('placeholder', 'Leave a comment…');
  });

  it('says who each part is from: the workflow’s message, Build · Claude Code, and your comment', async () => {
    await openActivity(async (b, {taskId}) => {
      // As the default workflow does on a drag into In progress.
      await b.api.tasks.board.moveWorkItem({taskId, number: 1, to: 'To do'});
      await b.api.tasks.board.moveWorkItem({
        taskId,
        number: 1,
        to: 'In progress',
      });
      const build = b.sessions.find(s => s.agentId !== null)!;
      b.agentDoes(build.id, {type: 'message', text: 'The client is built.'});
      await b.api.tasks.board.commentOnWorkItem({
        taskId,
        number: 1,
        text: 'Keep the old provider.',
      });
    });

    await expect
      .element(thread().getByText('Keep the old provider.'))
      .toBeVisible();
    expect(authors()).toEqual(['Workflow', 'Build · Claude Code', 'You']);
    await expect
      .element(thread().getByText('Do W1, "Google OAuth client".'))
      .toBeVisible();
    await expect
      .element(thread().getByText('The client is built.'))
      .toBeVisible();
  });

  it('puts its moves on the rail, by you and by the workflow', async () => {
    await openActivity(async (b, {taskId}) => {
      await b.api.tasks.board.moveWorkItem({taskId, number: 1, to: 'To do'});
      await b.api.tasks.board.startWorkItems({taskId, numbers: [1]});
    });

    await expect.element(thread().getByText('You moved it')).toBeVisible();
    await expect.element(thread().getByText('Workflow moved it')).toBeVisible();
    expect(
      thread()
        .getByText(/moved it$/)
        .elements()
        .map(line => line.textContent),
    ).toEqual(['You moved it', 'Workflow moved it']);
  });

  it('says a move the workflow refused, and a stopped loop, on the rail', async () => {
    await openActivity(async (b, {taskId, column}) => {
      b.refusals.set(column.done, '3 at a time');
      await b.api.tasks.board.moveWorkItem({taskId, number: 1, to: 'Done'});
      // In the work item's story, as the workflow logs it.
      const story = b.events.find(e => e.type === 'move_refused')!.sessionId;
      b.agentDoes(story, {
        type: 'event',
        event: 'loop_stopped',
        data: {agent: 'Build', rounds: 5},
      });
    });

    await expect
      .element(thread().getByText('Move to Done refused: 3 at a time'))
      .toBeVisible();
    await expect
      .element(thread().getByText('Stopped after 5 rounds'))
      .toBeVisible();
  });

  it('says the workflow cleared Build’s session on the rail, keeps its old conversation, and marks the next Send a new conversation', async () => {
    await openActivity((b, {taskId}) => {
      const first = b.workflowSent(taskId, 1, 'n1', 'Review W1.');
      b.agentDoes(first.id, {type: 'message', text: 'Fix the redirect.'});
      b.clearSession(taskId, 1, 'Build');
      b.workflowSent(taskId, 1, 'n1', 'Review W1 again.');
    });

    const cleared = thread().getByText("Workflow cleared Build's session", {
      exact: true,
    });
    await expect.element(cleared).toBeVisible();
    const rest = thread().getByText(
      'the next Send to it starts a new conversation',
      {exact: true},
    );
    expect(getComputedStyle(rest.element()).color).toBe('rgb(90, 91, 97)');
    expect(
      cleared.element().closest('.min-h-22')?.querySelector('svg')?.classList,
    ).toContain('lucide-eraser');
    await expect.element(thread().getByText('Fix the redirect.')).toBeVisible();
    expect(authors()).toEqual(['Workflow', 'Build · Claude Code', 'Workflow']);
    const sends = thread().getByRole('article', {name: /^Workflow at /});
    await expect
      .element(sends.first())
      .toMatchTextContent(/^WorkflowSend → Build\d\d:\d\dReview W1\.$/);
    await expect
      .element(sends.last())
      .toMatchTextContent(
        /^WorkflowSend → Buildnew conversation\d\d:\d\dReview W1 again\.$/,
      );
    expect(
      sends
        .last()
        .getByText('new conversation', {exact: true})
        .element()
        .querySelector('svg')?.classList,
    ).toContain('lucide-eraser');
  });

  it('shows what Build says while it says it, under its own name', async () => {
    await openActivity((b, {taskId}) => {
      const build = b.addWorkItemSession(taskId, 1);
      b.setStatus(build.id, 'working');
      b.agentDoes(build.id, {
        type: 'text',
        kind: 'message',
        text: 'Reading the routes',
      });
    });

    await expect
      .element(thread().getByText('Reading the routes'))
      .toBeVisible();
    expect(authors()).toEqual(['Build · Claude Code']);
  });

  it('shows what Build says next as it says it, after what was there', async () => {
    const {backend, taskId} = await openActivity((b, {taskId: task}) => {
      const build = b.addWorkItemSession(task, 1);
      b.agentDoes(build.id, {type: 'message', text: 'First.'});
    });
    await expect.element(thread().getByText('First.')).toBeVisible();
    const build = backend.sessions.find(
      s => s.taskId === taskId && s.agentId !== null,
    )!;

    backend.agentDoes(build.id, {type: 'message', text: 'Second.'});

    await expect.element(thread().getByText('Second.')).toBeVisible();
    expect(
      thread()
        .getByText(/^(First|Second)\.$/)
        .elements()
        .map(e => e.textContent),
    ).toEqual(['First.', 'Second.']);
  });

  it('sends a comment, clears the box, and shows it as yours', async () => {
    const {backend, taskId} = await openActivity();

    await composer().fill('Drop the debug line.');
    await userEvent.keyboard('{Enter}');

    await expect.element(composer()).toHaveValue('');
    expect(callsTo(backend, 'tasks.board.commentOnWorkItem')).toEqual([
      {taskId, number: 1, text: 'Drop the debug line.'},
    ]);
    await expect
      .element(thread().getByText('Drop the debug line.'))
      .toBeVisible();
    expect(authors()).toEqual(['You']);
  });

  it('sends pictures with a comment, even with nothing typed, shows them, and says why a file is refused', async () => {
    const {backend, taskId} = await openActivity();
    const shot = new File(
      [Uint8Array.from(atob(DOT), c => c.charCodeAt(0))],
      'shot.png',
      {
        type: 'image/png',
      },
    );
    const logo = new File(['<svg/>'], 'logo.svg', {type: 'image/svg+xml'});
    const picker = activity().getByLabelText('Pictures to add');

    await userEvent.upload(picker, logo);
    await expect
      .element(activity().getByRole('alert'))
      .toHaveTextContent('logo.svg isn’t a PNG, JPEG, GIF or WebP picture.');
    await userEvent.upload(picker, shot);
    await expect.element(activity().getByText('shot.png')).toBeVisible();
    await activity().getByRole('button', {name: 'Send'}).click();

    await expect
      .element(activity().getByText('shot.png'))
      .not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.board.commentOnWorkItem')).toEqual([
      {
        taskId,
        number: 1,
        text: '',
        images: [{mimeType: 'image/png', data: DOT}],
      },
    ]);
    await expect
      .element(thread().getByRole('img', {name: 'Picture 1'}))
      .toBeVisible();
    await expect.element(activity().getByRole('alert')).not.toBeInTheDocument();
  });

  it('says why a comment was refused, until one is sent', async () => {
    const {backend} = await openActivity();
    const [item] = backend.workItems.splice(0, 1);

    await composer().fill('Hello?');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(activity().getByRole('alert'))
      .toHaveTextContent('The task has no work item W1.');
    backend.workItems.push(item!);
    await composer().fill('Hello again?');
    await userEvent.keyboard('{Enter}');
    await expect.element(activity().getByRole('alert')).not.toBeInTheDocument();
  });

  it('says a comment goes in at once while an agent works', async () => {
    await openActivity((b, {taskId}) => {
      b.setStatus(b.addWorkItemSession(taskId, 1).id, 'working');
    });

    await expect
      .element(
        activity().getByText('it goes in at once; the workflow passes it on'),
      )
      .toBeVisible();
  });

  it('stops the session whose agent is on a turn', async () => {
    const {backend} = await openActivity((b, {taskId}) => {
      const working = b.addWorkItemSession(taskId, 1);
      b.agentHolds(working.id);
      void b.api.sessions.sendMessage({sessionId: working.id, text: 'Go on.'});
    });
    const working = backend.sessions.find(s => s.agentId !== null)!;
    await expect.element(activity().getByText('working')).toBeVisible();

    await activity().getByRole('button', {name: 'Stop'}).click();

    await expect
      .poll(() => callsTo(backend, 'sessions.stopSession'))
      .toEqual([{sessionId: working.id}]);
  });

  it('answers a question its agent asked, naming that agent', async () => {
    const {backend, taskId} = await openActivity((b, {taskId: task}) => {
      const build = b.addWorkItemSession(task, 1);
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
        sessionId: build.id,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      b.agentDoes(build.id, {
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
    const question = activity().getByRole('form', {
      name: 'Q1 Which scopes do we ask for?',
    });

    await expect
      .element(question.getByText('The answer goes to Build on W1'))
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
    const {backend} = await openActivity(async (b, {taskId}) => {
      const board = (await b.api.tasks.board.getBoard({taskId}))!;
      await b.api.workflows.agents.addAgent({
        workflowId: board.workflow.id,
        name: 'Reviewer',
      });
      b.addWorkItemSession(taskId, 1);
      const asker = b.addWorkItemSession(taskId, 1, 'Reviewer');
      b.setStatus(asker.id, 'working');
      b.agentDoes(asker.id, {
        type: 'permission',
        toolCallId: 't9',
        title: 'pnpm db:migrate',
      });
    });
    const asker = backend.sessions.find(
      s =>
        s.agentId !== null &&
        backend.agents.find(a => a.id === s.agentId)?.name === 'Reviewer',
    )!;

    await thread().getByRole('button', {name: 'Reject'}).click();

    await expect
      .poll(() => callsTo(backend, 'sessions.answerPermission'))
      .toEqual([{sessionId: asker.id, toolCallId: 't9', decision: 'reject'}]);
  });

  it('takes no comment on a cancelled task, nor an approved one, saying why', async () => {
    await openActivity(undefined, 'cancelled');
    await expect
      .element(
        activity().getByText(
          'Its agents are stopped. Restore the task to comment.',
        ),
      )
      .toBeVisible();
    expect(activity().getByRole('textbox').elements()).toEqual([]);
  });

  it('says an approved task’s folders are gone where the comment box was', async () => {
    await openActivity(undefined, 'approved');

    await expect
      .element(
        activity().getByText('The task is approved: its folders are gone.'),
      )
      .toBeVisible();
    expect(activity().getByRole('textbox').elements()).toEqual([]);
  });
});
