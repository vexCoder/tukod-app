import {useState} from 'react';
import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {BoardTask, Workflow} from '@/lib/api';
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
    expect(authors()).toEqual(['You', 'Build · Claude Code']);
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
      'Build · Claude Code',
      'Reviewer · Claude Code',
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
      'Build startedW1Google OAuth client',
      'Done withW1Google OAuth client',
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
      .element(thread().getByText('Move to Done refused: 3 at a time'))
      .toBeVisible();
    expect(rail()).toEqual([
      'Move to Done refused: 3 at a time',
      'Build failed: it ran out of tokens',
      'Stopped after 5 rounds',
      'You told Build to continue',
      'Build was stopped.',
      'Archived, and its folder was deleted',
    ]);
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
      'Workflow → BuildReview it.',
      "Workflow ended Build's conversationthe next message to it starts a new one",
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

  it('shows what Build says next as it says it, after what was there', async () => {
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
    ).toEqual(['First.', 'Second.']);
  });

  it('has its comment box on top, then a step for each comment, message of the workflow and move, the newest first, 32 apart', async () => {
    await openActivity((b, {taskId}) => {
      const build = b.workflowSent(taskId, 'n1', 'Do the work items.');
      b.startItem(taskId, 1);
      b.agentDoes(build.id, {type: 'message', text: 'The client is built.'});
      b.taskSays(taskId, 'comment', {text: 'Is the token kept?'});
      b.agentDoes(build.id, {type: 'message', text: 'In the keychain.'});
    });
    await expect.element(thread().getByText('In the keychain.')).toBeVisible();
    const box = (of: Element) => of.getBoundingClientRect();
    const steps = [...thread().element().children];

    expect(box(composer().element()).bottom).toBeLessThan(box(steps[0]!).top);
    expect(
      steps.map(step => step.textContent.replace(/\d\d:\d\d/g, '')),
    ).toEqual([
      'YouIs the token kept?Build · Claude CodeIn the keychain.',
      'Workflow → BuildDo the work items.Build startedW1Google OAuth clientBuild · Claude CodeThe client is built.',
    ]);
    expect(box(steps[1]!).top - box(steps[0]!).bottom).toBe(32);
    // Yours is on the agents' side, as wide as theirs.
    const [yours, theirs] = steps[0]!.querySelectorAll('article');
    expect(box(yours!.querySelector('[role=img]')!).left).toBe(
      box(theirs!.querySelector('[role=img]')!).left,
    );
    expect(box(yours!.lastElementChild!).right).toBe(
      box(theirs!.lastElementChild!).right,
    );
  });

  it('joins what happened and what an agent did in a row on one rail', async () => {
    await openActivity((b, {taskId}) => {
      const build = b.workflowSent(taskId, 'n1', 'Do the work items.');
      b.startItem(taskId, 1);
      b.agentDoes(build.id, {
        type: 'event',
        event: 'thought',
        data: {text: 'Look at the routes'},
      });
      b.finishItem(taskId, 1);
    });
    await expect.element(thread().getByText('Done with')).toBeVisible();

    const rails = [...thread().element().querySelectorAll('[data-rail]')];

    expect(rails.length).toBe(4);
    // One goes down from each to the next, and none from the last.
    expect(
      rails.map(line => getComputedStyle(line).display !== 'none'),
    ).toEqual([true, true, true, false]);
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

    it('leaves the thread for a line once it is skipped', async () => {
      const {backend, taskId} = await openActivity((b, seeded) => {
        asks(b, seeded, 'Keep the cookie?');
      });

      await form(/^Q1/).getByRole('button', {name: 'Skip for now'}).click();

      await expect.element(form(/^Q1/)).not.toBeInTheDocument();
      await expect
        .element(thread().getByText('Asked Q1: Keep the cookie?'))
        .toBeVisible();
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
        .element(thread().getByText('Asked Q1: Keep the cookie?'))
        .toBeVisible();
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
    expect(callsTo(backend, 'tasks.board.commentOnTask')).toEqual([
      {taskId, text: '', images: [{mimeType: 'image/png', data: DOT}]},
    ]);
    await expect
      .element(thread().getByRole('img', {name: 'Picture 1'}))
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

    await userEvent.upload(activity().getByLabelText('Pictures to add'), shot);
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
