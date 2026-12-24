import {useState} from 'react';
import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {BoardTask, Workflow} from '@/lib/api';
import {usePlaces} from '@/stores/places';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {type LockedBy, ReadOnly} from '../../hooks/read-only';
import {useSessionFeeds} from '../../hooks/use-session-feeds';
import {
  addItem,
  callsTo,
  type Seeded,
  seedTask,
  WithTask,
} from '../../testing/seed';
import type {QuestionUp} from '../../utils/task/questions';
import {TaskActivity} from './TaskActivity';

beforeEach(async () => {
  usePlaces.setState({activityView: 'all'});
  await page.viewport(1440, 900);
});

/** The activity fed by the streams of the task's sessions, as its page feeds it. */
function Fed({card, board}: {card: BoardTask; board: Workflow}) {
  const {feeds, listeners} = useSessionFeeds(card.sessions.map(s => s.id));
  const [up, setUp] = useState<QuestionUp | null>(null);
  return (
    <>
      {listeners}
      <TaskActivity
        task={card}
        agents={board.agents}
        feeds={feeds}
        up={up}
        onUp={setUp}
      />
    </>
  );
}

/** TUK-1's activity, in To do with W1, once `more` has happened to it. */
async function openActivity(
  more?: (b: FakeBackend, seeded: Seeded) => void | Promise<void>,
  locked: LockedBy = null,
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await addItem(b, seeded, 'Google OAuth client');
    await more?.(b, seeded);
    return (
      <ReadOnly value={locked}>
        <WithTask taskId={seeded.taskId}>
          {({card, board}) => <Fed card={card} board={board} />}
        </WithTask>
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
/** What the lines between the messages say, in order, without their times. */
const rail = () =>
  [...thread().element().querySelectorAll('time')]
    .filter(time => time.closest('article') === null)
    .map(time => time.parentElement!.textContent.replace(/\d\d:\d\d$/, ''));

/** The line that says what the workflow sent an agent, which opens to all of it. */
const sent = (to: string) =>
  thread().getByRole('button', {name: new RegExp(`^Workflow → ${to}`)});
/** Who said each message in the thread, by the workflow's name for them, with the coding agent whose logo is beside it. */
const logos = () =>
  thread()
    .getByRole('article')
    .elements()
    .map(a => [
      a.getAttribute('aria-label')!.split(/ (?:·|at) /)[0],
      a.querySelector('img')?.dataset['agent'] ?? null,
    ]);

/** The board's second agent, on Claude Code unless another is given. */
async function addReviewer(
  b: FakeBackend,
  {projectId}: Seeded,
  agent = 'claude-code',
) {
  const board = (await b.api.tasks.board.getBoard({projectId}))!;
  await b.api.workflows.agents.addAgent({
    workflowId: board.workflow.id,
    name: 'Reviewer',
    agent,
  });
}

describe('TaskActivity', () => {
  it('says nothing has happened yet while no agent has started on it', async () => {
    await openActivity();

    await expect
      .element(
        thread().getByText(
          'Nothing yet: what its agents do shows here once one starts on it.',
        ),
      )
      .toBeVisible();
  });

  it('says who each part is from: Build · Claude Code and you, and what the workflow sent on a line', async () => {
    await openActivity(async (b, {taskId}) => {
      // As the default workflow does on a move into In progress.
      await b.api.tasks.board.moveTask({taskId, to: 'In progress'});
      const build = b.sessions.find(s => s.agentId !== null)!;
      b.agentDoes(build.id, {type: 'message', text: 'The client is built.'});
      await b.api.tasks.board.commentOnTask({
        taskId,
        text: 'Keep the old provider.',
      });
    });

    await expect
      .element(thread().getByText('Keep the old provider.'))
      .toBeVisible();
    expect(authors()).toEqual(['You', 'Build · Claude Code']);
    expect(rail()).toEqual([
      'Workflow → BuildDo the work items of TUK-1.',
      'You moved itTo doIn progress',
    ]);
    await expect
      .element(thread().getByText('The client is built.'))
      .toBeVisible();
  });

  it('shows what the workflow sent as one line, which opens to all of it, with its pictures', async () => {
    await openActivity((b, {taskId}) => {
      b.agentDoes(b.addAgentSession(taskId).id, {
        type: 'event',
        event: 'prompt',
        data: {
          text: 'Look at the redirect in callback.ts. It fails.\n\nIt drops the state on the way back.',
          images: [{mimeType: 'image/png', data: DOT}],
          source: {from: 'Workflow', nodeId: 'n1'},
          cause: {event: 'task_moved', byPerson: false},
        },
      });
    });
    const rest = thread().getByText('It drops the state on the way back.');
    const picture = thread().getByRole('img', {name: 'Picture 1'});

    await expect.element(sent('Build')).toBeVisible();
    expect(rail()).toEqual([
      'Workflow → BuildLook at the redirect in callback.ts.',
    ]);
    expect(authors()).toEqual([]);
    expect(rest.elements()).toEqual([]);
    expect(picture.elements()).toEqual([]);

    await sent('Build').click();

    await expect.element(rest).toBeVisible();
    await expect.element(picture).toBeVisible();
    await sent('Build').click();
    await expect.element(rest).not.toBeInTheDocument();
  });

  it('shows your comment once, not again as it was passed on to the agent that answers it', async () => {
    await openActivity(async (b, {taskId}) => {
      await b.api.tasks.board.commentOnTask({
        taskId,
        text: 'Why a new table?',
      });
      const build = b.workflowSent(
        taskId,
        null,
        'The person commented on TUK-1: Why a new table?',
        {event: 'comment_added'},
      );
      b.agentDoes(build.id, {type: 'message', text: 'It holds the tokens.'});
    });

    await expect
      .element(thread().getByText('It holds the tokens.'))
      .toBeVisible();
    expect(authors()).toEqual(['Build · Claude Code', 'You']);
    expect(
      thread()
        .getByText(/Why a new table\?/)
        .elements(),
    ).toHaveLength(1);
    expect(rail()).toEqual([]);
  });

  it('shows each agent’s coding agent’s logo beside what it said, also once its session was cleared, and none beside you', async () => {
    await openActivity(async (b, seeded) => {
      const {taskId} = seeded;
      await addReviewer(b, seeded, 'antigravity');
      const build = b.addAgentSession(taskId);
      const reviewer = b.addAgentSession(taskId, 'Reviewer');
      b.sessions.find(s => s.id === reviewer.id)!.agent = 'antigravity';
      b.agentDoes(reviewer.id, {type: 'message', text: 'Fix the redirect.'});
      b.clearSession(taskId, 'Reviewer');
      const again = b.addAgentSession(taskId, 'Reviewer');
      b.sessions.find(s => s.id === again.id)!.agent = 'antigravity';
      b.agentDoes(build.id, {type: 'message', text: 'Fixed.'});
      b.agentDoes(again.id, {type: 'message', text: 'Looks fine.'});
      await b.api.tasks.board.commentOnTask({taskId, text: 'Thanks.'});
    });

    await expect.element(thread().getByText('Thanks.')).toBeVisible();
    expect(logos()).toEqual([
      ['You', null],
      ['Reviewer', 'antigravity'],
      ['Build', 'claude-code'],
      ['Reviewer', 'antigravity'],
    ]);
  });

  it('keeps every agent’s part in the one activity, each under its own name', async () => {
    await openActivity(async (b, seeded) => {
      await addReviewer(b, seeded);
      const {taskId} = seeded;
      const build = b.addAgentSession(taskId);
      const reviewer = b.addAgentSession(taskId, 'Reviewer');
      b.agentDoes(build.id, {type: 'message', text: 'Built.'});
      b.agentDoes(reviewer.id, {type: 'message', text: 'Reviewed.'});
    });

    await expect.element(thread().getByText('Reviewed.')).toBeVisible();
    expect(authors()).toEqual([
      'Reviewer · Claude Code',
      'Build · Claude Code',
    ]);
  });

  it('says who moved it, from where to where: you, an agent or the workflow', async () => {
    await openActivity((b, {taskId}) => {
      const colors = {from: 'gray', to: 'amber'};
      b.taskSays(taskId, 'moved', {
        from: 'To do',
        to: 'In progress',
        by: 'person',
        colors,
      });
      b.taskSays(taskId, 'moved', {
        from: 'In progress',
        to: 'Review',
        by: 'agent',
        agent: 'Build',
      });
      b.taskSays(taskId, 'moved', {
        from: 'Review',
        to: 'In progress',
        by: 'workflow',
      });
    });

    await expect.element(thread().getByText('You moved it')).toBeVisible();
    expect(rail()).toEqual([
      'Workflow moved itReviewIn progress',
      'Build moved itIn progressReview',
      'You moved itTo doIn progress',
    ]);
    // The oldest says its columns' colours.
    expect(
      [...thread().element().querySelectorAll('[data-color]')].map(mark =>
        mark.getAttribute('data-color'),
      ),
    ).toEqual(['gray', 'amber']);
  });

  it('says when an agent started on a work item, and when it was done', async () => {
    await openActivity((b, {taskId}) => {
      b.startItem(taskId, 1);
      b.finishItem(taskId, 1);
    });

    await expect.element(thread().getByText('Done with')).toBeVisible();
    expect(rail()).toEqual([
      'Done withW1Google OAuth client',
      'Build startedW1Google OAuth client',
    ]);
  });

  it('opens a finished work item to what its agent says it did', async () => {
    await openActivity((b, {taskId}) => {
      b.startItem(taskId, 1);
      b.finishItem(taskId, 1, 'The client refreshes its own tokens.');
    });
    const outcome = thread().getByText('The client refreshes its own tokens.');
    const done = thread().getByRole('button', {name: /^Done with/});
    await expect.element(done).toBeVisible();
    expect(outcome.elements()).toEqual([]);

    await done.click();

    await expect.element(outcome).toBeVisible();
  });

  it('has nothing to open on a finished work item with no word of what was done', async () => {
    await openActivity((b, {taskId}) => {
      b.startItem(taskId, 1);
      b.finishItem(taskId, 1, '');
    });

    await expect.element(thread().getByText('Done with')).toBeVisible();
    expect(thread().getByRole('button').elements()).toEqual([]);
  });

  it('says what was refused, stopped or held back, and what you did about it', async () => {
    await openActivity((b, {taskId}) => {
      b.taskSays(taskId, 'move_refused', {
        from: 'To do',
        to: 'Done',
        by: 'person',
        message: '3 at a time',
      });
      b.taskSays(taskId, 'turn_stuck', {
        agent: 'Build',
        message: 'it ran out of tokens',
      });
      b.taskSays(taskId, 'loop_stopped', {agent: 'Build', rounds: 5});
      b.taskSays(taskId, 'kept_going', {agent: 'Build'});
      b.taskSays(taskId, 'work_stopped', {
        agent: 'Build',
        message: 'Build was stopped.',
      });
      b.taskSays(taskId, 'archived', {});
    });

    await expect
      .element(thread().getByText('Move to Done refused'))
      .toBeVisible();
    expect(rail()).toEqual([
      'Archived, and its folder was deleted',
      'Build was stopped.',
      'You told Build to continue',
      'Build stopped· went round 5 times on its own',
      'Build stopped· it ran out of tokens',
      'Move to Done refused· 3 at a time',
    ]);
    // Only what happened is red, not why.
    const [red, soft] = ['Move to Done refused', '· 3 at a time'].map(
      text => getComputedStyle(thread().getByText(text).element()).color,
    );
    expect(red).toBe('rgb(229, 83, 75)');
    expect(soft).not.toBe(red);
  });

  it('shows the changes you asked for as yours, each work item’s first', async () => {
    await openActivity(async (b, {taskId}) => {
      b.changeWorkItem(taskId, 1, {status: 'done'});
      await b.api.tasks.board.requestChanges({
        taskId,
        items: [{number: 1, text: 'Use PKCE.'}],
        text: 'Add a sign-out link.',
      });
    });

    const asked = thread().getByRole('article', {name: /^You at /});
    await expect.element(asked.getByText('asked for changes')).toBeVisible();
    expect(asked.getByRole('paragraph').element().textContent).toBe(
      'W1: Use PKCE.\n\nAdd a sign-out link.',
    );
  });

  it('says the workflow ended Build’s conversation on the rail, keeps what was said in it, and marks the next Send a new conversation', async () => {
    await openActivity((b, {taskId}) => {
      const first = b.workflowSent(taskId, 'n1', 'Review it.');
      b.agentDoes(first.id, {type: 'message', text: 'Fix the redirect.'});
      b.clearSession(taskId, 'Build');
      b.workflowSent(taskId, 'n1', 'Review it again.');
    });

    const cleared = thread().getByText("Workflow ended Build's conversation", {
      exact: true,
    });
    await expect.element(cleared).toBeVisible();
    const rest = thread().getByText('the next message to it starts a new one', {
      exact: true,
    });
    expect(getComputedStyle(rest.element()).color).toBe('rgb(90, 91, 97)');
    expect(
      cleared.element().closest('.min-h-22')?.querySelector('svg')?.classList,
    ).toContain('lucide-eraser');
    await expect.element(thread().getByText('Fix the redirect.')).toBeVisible();
    expect(authors()).toEqual(['Build · Claude Code']);
    expect(rail()).toEqual([
      'Workflow → BuildReview it again.new conversation',
      "Workflow ended Build's conversationthe next message to it starts a new one",
      'Workflow → BuildReview it.',
    ]);
    expect(
      sent('Build')
        .first()
        .getByText('new conversation', {exact: true})
        .element()
        .querySelector('svg')?.classList,
    ).toContain('lucide-eraser');
  });

  it('shows what Build says while it says it, under its own name', async () => {
    await openActivity((b, {taskId}) => {
      const build = b.addAgentSession(taskId);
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

  it('shows what Build says next as it says it, over what was there', async () => {
    const {backend, taskId} = await openActivity((b, {taskId: task}) => {
      const build = b.addAgentSession(task);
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
    ).toEqual(['Second.', 'First.']);
  });

  it('has its comment box on top, then one thing after another, the newest first, joined by one line', async () => {
    await openActivity((b, {taskId}) => {
      const build = b.workflowSent(taskId, 'n1', 'Do the work items.');
      b.startItem(taskId, 1);
      b.agentDoes(build.id, {type: 'message', text: 'The client is built.'});
      b.taskSays(taskId, 'comment', {text: 'Is the token kept?'});
      b.agentDoes(build.id, {type: 'message', text: 'In the keychain.'});
    });
    await expect.element(thread().getByText('In the keychain.')).toBeVisible();
    const box = (of: Element) => of.getBoundingClientRect();
    const rows = [...thread().element().querySelectorAll('[data-row]')];

    expect(box(composer().element()).bottom).toBeLessThan(box(rows[0]!).top);
    expect(rows.map(row => row.textContent.replace(/\d\d:\d\d/g, ''))).toEqual([
      'Build · Claude CodeIn the keychain.',
      'YouIs the token kept?',
      'Build · Claude CodeThe client is built.',
      'Build startedW1Google OAuth client',
      'Workflow → BuildDo the work items.',
    ]);
    // Yours is as wide as theirs, and what was done starts where they do.
    const [theirs, yours] = thread().getByRole('article').elements();
    const [avatar, card] = yours!.children;
    expect(box(avatar!).left).toBe(box(theirs!.children[0]!).left);
    expect(box(card!).left).toBe(box(theirs!.children[1]!).left);
    expect(box(card!).right).toBe(box(theirs!.children[1]!).right);
    expect(box(thread().getByText('Build started').element()).left).toBe(
      box(card!).left,
    );
    // Each time is under the one over it.
    expect(
      new Set(
        [...thread().element().querySelectorAll('time')].map(t => box(t).right),
      ).size,
    ).toBe(1);
  });

  it('shows all of it, only what was said, or only what was done, and remembers which for every task', async () => {
    const {backend, taskId} = await openActivity((b, {taskId: task}) => {
      const build = b.workflowSent(task, 'n1', 'Do the work items.');
      b.agentDoes(build.id, {type: 'message', text: 'The client is built.'});
      b.taskSays(task, 'comment', {text: 'Is the token kept?'});
      b.taskSays(task, 'turn_stuck', {agent: 'Build', message: 'It closed.'});
    });
    const show = (view: string) =>
      activity().getByRole('radio', {name: view, exact: true});
    await expect.element(show('All')).toBeChecked();
    expect(rail()).toHaveLength(2);
    expect(authors()).toHaveLength(2);

    await show('Comments').click();
    // What stopped it shows here too: it is the person's to see to.
    await expect.poll(rail).toEqual(['Build stopped· It closed.']);
    expect(authors()).toEqual(['You', 'Build · Claude Code']);
    await expect.element(composer()).toBeVisible();

    await show('Work').click();
    await expect.poll(authors).toEqual([]);
    expect(rail()).toEqual([
      'Build stopped· It closed.',
      'Workflow → BuildDo the work items.',
    ]);
    await expect.element(composer()).toBeVisible();
    expect(usePlaces.getState().activityView).toBe('work');
    expect(backend.tasks.map(t => t.id)).toContain(taskId);
  });

  it('says when a view has nothing yet, though the task has', async () => {
    await openActivity((b, {taskId}) => {
      b.taskSays(taskId, 'comment', {text: 'Is the token kept?'});
    });

    await activity().getByRole('radio', {name: 'Work', exact: true}).click();

    await expect.element(thread().getByText('No work yet.')).toBeVisible();
  });

  it('has a way to have an agent go on at its last stop, only while it can', async () => {
    const {backend, taskId} = await openActivity((b, seeded) => {
      b.addAgentSession(seeded.taskId);
      for (const message of ['It closed.', 'It closed again.']) {
        b.taskSays(seeded.taskId, 'turn_stuck', {agent: 'Build', message});
      }
      b.changeTask(seeded.taskId, {
        heldSends: [
          {
            nodeId: null,
            agentId: seeded.buildId,
            text: 'Do the work items.',
            why: 'failed',
            at: new Date().toISOString(),
          },
        ],
      });
    });
    const goOn = thread().getByRole('button', {name: 'Continue Build'});
    await expect.element(goOn).toBeVisible();
    expect(goOn.elements()).toHaveLength(1);
    await expect.element(goOn).toHaveAttribute('title', 'Continue Build');
    expect(goOn.element().closest('[data-row]')!.textContent).toContain(
      'It closed again.',
    );

    await goOn.click();

    await expect
      .poll(() => callsTo(backend, 'tasks.board.continueAgent'))
      .toEqual([{taskId, agentId: expect.any(String)}]);
    await expect.element(goOn).not.toBeInTheDocument();
  });

  describe('a comment while Build works', () => {
    const stopped = {
      type: 'event',
      event: 'stop',
      data: {stopReason: 'cancelled'},
    } as const;

    it('says you interrupted it, which then goes on', async () => {
      await openActivity((b, {taskId}) => {
        const build = b.workflowSent(taskId, 'n1', 'Do the work items.');
        b.taskSays(taskId, 'comment', {text: 'Use port 80.'});
        b.agentDoes(build.id, stopped);
        b.workflowSent(taskId, null, 'The person commented: Use port 80.', {
          event: 'comment_added',
        });
        b.agentDoes(build.id, {type: 'message', text: 'It does now.'});
      });

      await expect.element(thread().getByText('It does now.')).toBeVisible();
      expect(rail()).toEqual([
        'You interrupted',
        'Workflow → BuildDo the work items.',
      ]);
      expect(thread().getByText('Stopped').elements()).toEqual([]);
    });

    it('says it stopped when it really did, though you comment later', async () => {
      await openActivity((b, {taskId}) => {
        const build = b.workflowSent(taskId, 'n1', 'Do the work items.');
        b.agentDoes(build.id, stopped);
        b.taskSays(taskId, 'comment', {text: 'Use port 80.'});
        b.workflowSent(taskId, null, 'The person commented: Use port 80.', {
          event: 'comment_added',
        });
        b.agentDoes(build.id, {type: 'message', text: 'It does now.'});
      });

      await expect.element(thread().getByText('It does now.')).toBeVisible();
      await expect.element(thread().getByText('Stopped')).toBeVisible();
      expect(thread().getByText('You interrupted').elements()).toEqual([]);
    });
  });

  describe('a question an agent stopped at', () => {
    const form = (name: RegExp) => thread().getByRole('form', {name});
    const asks = (b: FakeBackend, {taskId}: Seeded, ...texts: string[]) => {
      const {id} = b.addAgentSession(taskId);
      for (const text of texts) {
        b.agentAsks(id, taskId, {
          text,
          options: [{label: 'Yes'}, {label: 'No'}],
        });
      }
      return id;
    };

    it('shows several one at a time, with ways to the others, by number', async () => {
      const {backend, taskId} = await openActivity((b, seeded) => {
        asks(b, seeded, 'Keep the cookie?', 'Rotate the keys?');
      });

      await expect.element(form(/^Q1/).getByText('1 of 2')).toBeVisible();
      await expect
        .element(form(/^Q1/).getByText('Build asks', {exact: true}))
        .toBeVisible();
      expect(form(/^Q2/).elements()).toEqual([]);
      await thread().getByRole('button', {name: 'Next question'}).click();
      await expect.element(form(/^Q2/).getByText('2 of 2')).toBeVisible();
      await form(/^Q2/).getByRole('button', {name: 'No'}).click();

      // The one left has nothing to go to.
      await expect.element(form(/^Q1/)).toBeVisible();
      expect(thread().getByText('1 of 1').elements()).toEqual([]);
      expect(callsTo(backend, 'tasks.questions.answerQuestion')).toEqual([
        {taskId, number: 2, answer: {options: [1]}},
      ]);
    });

    it('goes back to where it was asked once you write something else, to answer there', async () => {
      const {backend, taskId} = await openActivity((b, seeded) => {
        asks(b, seeded, 'Keep the cookie?');
        b.changeTask(seeded.taskId, {lastAgentId: seeded.buildId});
      });
      await expect.element(form(/^Q1/)).toBeVisible();
      expect(rail()).toEqual([]);

      await composer().fill('What is in it?');
      await userEvent.keyboard('{Enter}');

      await expect.element(form(/^Q1/)).not.toBeInTheDocument();
      expect(rail()).toEqual(['AskedQ1Keep the cookie?Answer']);
      // Its row is under what you wrote after it.
      const rows = () => [...thread().element().querySelectorAll('[data-row]')];
      expect(rows()[0]!.textContent).toContain('What is in it?');

      await thread().getByRole('button', {name: 'Answer'}).click();

      await expect.element(form(/^Q1/)).toBeVisible();
      expect(rows()[0]!.textContent).toContain('What is in it?');
      expect(rows().at(-1)!.contains(form(/^Q1/).element())).toBe(true);
      await form(/^Q1/).getByRole('button', {name: 'Yes'}).click();

      await expect.poll(rail).toEqual(['AskedQ1Keep the cookie?Yes']);
      expect(callsTo(backend, 'tasks.questions.answerQuestion')).toEqual([
        {taskId, number: 1, answer: {options: [0]}},
      ]);
    });

    it('is up over the thread again when it is asked after what you wrote', async () => {
      await openActivity((b, seeded) => {
        b.taskSays(seeded.taskId, 'comment', {text: 'Go on.'});
        asks(b, seeded, 'Keep the cookie?');
      });

      await expect.element(form(/^Q1/)).toBeVisible();
      expect(rail()).toEqual([]);
    });

    it('leaves the thread for a line once it is skipped', async () => {
      const {backend, taskId} = await openActivity((b, seeded) => {
        asks(b, seeded, 'Keep the cookie?');
      });

      await form(/^Q1/).getByRole('button', {name: 'Skip for now'}).click();

      await expect.element(form(/^Q1/)).not.toBeInTheDocument();
      await expect
        .element(thread().getByRole('button', {name: 'Answer'}))
        .toBeVisible();
      expect(rail()).toEqual(['AskedQ1Keep the cookie?Answer']);
      expect(callsTo(backend, 'tasks.questions.skipQuestion')).toEqual([
        {taskId, number: 1},
      ]);
    });

    it('says a comment goes to one that waits on you, without interrupting it', async () => {
      await openActivity((b, seeded) => {
        asks(b, seeded, 'Keep the cookie?');
        b.changeTask(seeded.taskId, {lastAgentId: seeded.buildId});
      });

      await expect
        .element(activity().getByText('waiting on you', {exact: true}))
        .toBeVisible();
      await expect
        .element(
          activity().getByText('Enter to send · Shift+Enter for a new line'),
        )
        .toBeVisible();
    });

    it('says what a changed answer was before, as you said it', async () => {
      await openActivity(async (b, seeded) => {
        asks(b, seeded, 'Keep the cookie?');
        const {questions} = b.api.tasks;
        const at = {taskId: seeded.taskId, number: 1};
        await questions.answerQuestion({...at, answer: {options: [0]}});
        await questions.answerQuestion({...at, answer: {options: [1]}});
      });

      await expect.poll(authors).toEqual(['You', 'You']);
      const [changed, first] = thread().getByRole('article').elements();
      expect(changed!.querySelector('dl')!.textContent).toBe(
        'Keep the cookie?YesNo',
      );
      expect(first!.querySelector('dl')!.textContent).toBe(
        'Keep the cookie?Yes',
      );
      // Its line has the answer it has now.
      expect(rail()).toContain('AskedQ1Keep the cookie?No');
    });

    it('has none to answer on a task that can only be read', async () => {
      await openActivity((b, seeded) => {
        asks(b, seeded, 'Keep the cookie?');
      }, 'cancelled');

      await expect
        .element(thread().getByText('Keep the cookie?'))
        .toBeVisible();
      expect(rail()).toEqual(['AskedQ1Keep the cookie?']);
      expect(form(/^Q1/).elements()).toEqual([]);
    });

    it('is found by a search, with its options', async () => {
      await openActivity((b, seeded) => {
        asks(b, seeded, 'Keep the cookie?');
      });
      await expect.element(form(/^Q1/)).toBeVisible();

      await userEvent.keyboard('{Control>}f{/Control}');
      const search = page.getByRole('textbox', {name: 'Search the activity'});
      await search.fill('cookie');
      await expect.element(activity().getByText('1 of 1')).toBeVisible();
      await search.fill('yes');
      await expect.element(activity().getByText('1 of 1')).toBeVisible();
    });
  });

  describe('who answers a comment', () => {
    const BUILD =
      'Leave a comment: Build will answer. @name another agent to ask them…';
    const REVIEWER =
      'Leave a comment: Reviewer will answer. @name another agent to ask them…';

    it.each(['todo', 'doing', 'review', 'done'] as const)(
      'has a comment box in every column, saying the first agent will while none was told anything (%s)',
      async at => {
        await openActivity(async (b, seeded) => {
          await addReviewer(b, seeded);
          b.changeTask(seeded.taskId, {columnId: seeded.column[at]});
        });

        await expect.element(composer()).toHaveAttribute('placeholder', BUILD);
      },
    );

    it('says the last agent that was told something will, once it was', async () => {
      const {backend, taskId} = await openActivity(addReviewer);
      await expect.element(composer()).toHaveAttribute('placeholder', BUILD);

      backend.workflowSent(taskId, 'n1', 'Review it.', {agentName: 'Reviewer'});
      backend.changeTask(taskId, {});

      await expect.element(composer()).toHaveAttribute('placeholder', REVIEWER);
    });

    it('says the one working now will, though another was told last', async () => {
      await openActivity(async (b, seeded) => {
        await addReviewer(b, seeded);
        const {taskId} = seeded;
        b.setStatus(b.addAgentSession(taskId).id, 'working');
        b.workflowSent(taskId, 'n1', 'Review it.', {agentName: 'Reviewer'});
      });

      await expect.element(composer()).toHaveAttribute('placeholder', BUILD);
    });

    it('says no agent can when the workflow has none', async () => {
      await openActivity(b => {
        b.agents.splice(0);
      });

      await expect
        .element(composer())
        .toHaveAttribute(
          'placeholder',
          'Leave a comment… The workflow has no agent to answer it',
        );
    });

    it('names no one until it is known who will', async () => {
      await openActivity(b => {
        b.api.tasks.board.answererOf = () => new Promise(() => {});
      });

      await expect
        .element(composer())
        .toHaveAttribute('placeholder', 'Leave a comment…');
    });
  });

  it('sends a comment, clears the box, and shows it as yours', async () => {
    const {backend, taskId} = await openActivity();

    await composer().fill('Drop the debug line.');
    await userEvent.keyboard('{Enter}');

    await expect.element(composer()).toHaveValue('');
    expect(callsTo(backend, 'tasks.board.commentOnTask')).toEqual([
      {taskId, text: 'Drop the debug line.'},
    ]);
    await expect
      .element(thread().getByText('Drop the debug line.'))
      .toBeVisible();
    expect(authors()).toEqual(['You']);
  });

  it('sends an agent’s @Name as it was typed, for that agent to answer, and shows it', async () => {
    const {backend, taskId} = await openActivity(addReviewer);

    await composer().fill('@Reviewer is the redirect safe?');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(thread().getByText('@Reviewer is the redirect safe?'))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.board.commentOnTask')).toEqual([
      {taskId, text: '@Reviewer is the redirect safe?'},
    ]);
  });

  it('lists the board’s agents once you type an @, and names the one you pick', async () => {
    await openActivity(addReviewer);

    await composer().click();
    await userEvent.keyboard('@');
    const deck = page.getByRole('listbox', {name: 'Agents to ask'});
    await expect
      .poll(() =>
        deck
          .getByRole('option')
          .elements()
          .map(e => e.textContent),
      )
      .toEqual(['Build', 'Reviewer']);
    await deck.getByRole('option', {name: 'Reviewer'}).click();

    await expect.element(composer()).toHaveValue('@Reviewer ');
  });

  it('leaves the task where it is when you comment', async () => {
    const {backend, taskId, column} = await openActivity((b, seeded) =>
      b.changeTask(seeded.taskId, {columnId: seeded.column.review}),
    );

    await composer().fill('Why a new table?');
    await userEvent.keyboard('{Enter}');

    await expect.element(thread().getByText('Why a new table?')).toBeVisible();
    expect(callsTo(backend, 'tasks.board.moveTask')).toEqual([]);
    expect(callsTo(backend, 'tasks.board.requestChanges')).toEqual([]);
    expect(backend.tasks.find(t => t.id === taskId)!.columnId).toBe(
      column.review,
    );
  });

  /** Drops files on the comment box. */
  function drop(...files: File[]): void {
    const dataTransfer = new DataTransfer();
    for (const file of files) dataTransfer.items.add(file);
    // As a copy it would lose the size a test gave it.
    Object.defineProperty(dataTransfer, 'files', {value: files});
    composer()
      .element()
      .dispatchEvent(
        new DragEvent('drop', {dataTransfer, bubbles: true, cancelable: true}),
      );
  }

  it('sends pictures and files with a comment, even with nothing typed, shows them, and says why one is refused', async () => {
    const {backend, taskId} = await openActivity();
    const shot = new File(
      [Uint8Array.from(atob(DOT), c => c.charCodeAt(0))],
      'shot.png',
      {
        type: 'image/png',
      },
    );
    const plan = new File(['the plan'], 'plan.pdf', {type: 'application/pdf'});
    const film = new File(['x'], 'film.mp4', {type: 'video/mp4'});
    Object.defineProperty(film, 'size', {value: 212 * 1024 * 1024});

    drop(film);
    await expect
      .element(activity().getByRole('alert'))
      .toHaveTextContent('film.mp4 is 212 MB. A file can be up to 50 MB.');
    drop(shot, plan);
    await expect
      .element(activity().getByRole('button', {name: 'Remove shot.png'}))
      .toBeVisible();
    await expect.element(activity().getByRole('alert')).not.toBeInTheDocument();
    await activity().getByRole('button', {name: 'Send'}).click();

    await expect
      .element(activity().getByRole('button', {name: 'Remove shot.png'}))
      .not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.board.commentOnTask')).toEqual([
      {
        taskId,
        text: '',
        images: [{mimeType: 'image/png', data: DOT, name: 'shot.png'}],
        files: [backend.sentFiles[0]!.path],
      },
    ]);
    await thread()
      .getByRole('button', {name: 'Show plan.pdf in its folder'})
      .click();
    await expect
      .poll(() => backend.shownInFolder)
      .toEqual([backend.sentFiles[0]!.path]);
    await expect
      .element(thread().getByRole('img', {name: 'shot.png'}))
      .toBeVisible();
    await expect.element(activity().getByRole('alert')).not.toBeInTheDocument();
  });

  it('leaves out a picture taken off before the comment is sent', async () => {
    const {backend, taskId} = await openActivity();
    const shot = new File(
      [Uint8Array.from(atob(DOT), c => c.charCodeAt(0))],
      'shot.png',
      {type: 'image/png'},
    );

    await userEvent.upload(activity().getByLabelText('Files to add'), shot);
    await activity().getByRole('button', {name: 'Remove shot.png'}).click();
    await composer().fill('Never mind the picture.');
    await userEvent.keyboard('{Enter}');

    await expect
      .poll(() => callsTo(backend, 'tasks.board.commentOnTask'))
      .toEqual([{taskId, text: 'Never mind the picture.'}]);
  });

  it('says why a comment was refused and keeps it in the box, until one is sent', async () => {
    const {backend, taskId} = await openActivity();
    const [task] = backend.tasks.splice(0, 1);

    await composer().fill('Hello?');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(activity().getByRole('alert'))
      .toHaveTextContent(`There is no task "${taskId}".`);
    await expect.element(composer()).toHaveValue('Hello?');
    backend.tasks.push(task!);
    await composer().click();
    await userEvent.keyboard('{Enter}');
    await expect.element(activity().getByRole('alert')).not.toBeInTheDocument();
    await expect.element(composer()).toHaveValue('');
  });

  it('says whom sending a comment interrupts: who answers, or whom it names', async () => {
    await openActivity(async (b, seeded) => {
      await addReviewer(b, seeded);
      b.setStatus(b.addAgentSession(seeded.taskId, 'Reviewer').id, 'waiting');
      b.setStatus(b.addAgentSession(seeded.taskId).id, 'working');
      b.changeTask(seeded.taskId, {lastAgentId: seeded.buildId});
    });
    const hint = (name: string) =>
      activity().getByText(`Enter interrupts ${name} and sends it`);

    await expect.element(hint('Build')).toBeVisible();
    await expect
      .element(activity().getByText('working', {exact: true}))
      .toBeVisible();
    await composer().fill('@Reviewer wait');

    await expect.element(hint('Reviewer')).toBeVisible();
    await expect
      .element(activity().getByText('waiting on you', {exact: true}))
      .toBeVisible();
  });

  it('has no Stop in its comment box, and interrupts no one while whom it goes to is through', async () => {
    await openActivity(async (b, seeded) => {
      b.addAgentSession(seeded.taskId);
    });

    await expect
      .element(
        activity().getByText('Enter to send · Shift+Enter for a new line'),
      )
      .toBeVisible();
    expect(activity().getByRole('button', {name: 'Stop'}).elements()).toEqual(
      [],
    );
  });

  it('answers what an agent asks to run in the session that asked', async () => {
    const {backend} = await openActivity(async (b, seeded) => {
      await addReviewer(b, seeded);
      b.addAgentSession(seeded.taskId);
      const asker = b.addAgentSession(seeded.taskId, 'Reviewer');
      b.setStatus(asker.id, 'working');
      b.agentDoes(asker.id, {
        type: 'permission',
        toolCallId: 't9',
        title: 'pnpm db:migrate',
      });
    });
    const reviewer = backend.agents.find(a => a.name === 'Reviewer')!;
    const asker = backend.sessions.find(s => s.agentId === reviewer.id)!;

    await thread().getByRole('button', {name: 'Reject'}).click();

    await expect
      .poll(() => callsTo(backend, 'sessions.answerPermission'))
      .toEqual([{sessionId: asker.id, toolCallId: 't9', decision: 'reject'}]);
  });

  it('says why an answer to an agent was refused', async () => {
    await openActivity((b, {taskId}) => {
      const build = b.addAgentSession(taskId);
      b.setStatus(build.id, 'waiting');
      // It asked, but no longer waits to hear.
      b.agentDoes(build.id, {
        type: 'event',
        event: 'permission_asked',
        data: {toolCallId: 't9', toolCall: {id: 't9', title: 'pnpm install'}},
      });
    });

    await thread().getByRole('button', {name: 'Reject'}).click();

    await expect
      .element(activity().getByRole('alert'))
      .toHaveTextContent(
        'The session isn\'t waiting for an answer about "t9".',
      );
  });

  it('asks for nothing an agent never heard back on once the task can only be read', async () => {
    await openActivity((b, {taskId}) => {
      const build = b.addAgentSession(taskId);
      b.agentDoes(build.id, {type: 'message', text: 'Installing.'});
      b.agentDoes(build.id, {
        type: 'event',
        event: 'permission_asked',
        data: {toolCallId: 't9', toolCall: {id: 't9', title: 'pnpm install'}},
      });
    }, 'cancelled');

    await expect.element(thread().getByText('Installing.')).toBeVisible();
    expect(thread().getByRole('button', {name: 'Reject'}).elements()).toEqual(
      [],
    );
  });

  it('takes no comment on a cancelled task, saying why', async () => {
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

  it('says an archived task’s folder is gone where the comment box was', async () => {
    await openActivity(undefined, 'archived');

    await expect
      .element(
        activity().getByText('The task is archived: its folder is gone.'),
      )
      .toBeVisible();
    expect(activity().getByRole('textbox').elements()).toEqual([]);
  });
});
