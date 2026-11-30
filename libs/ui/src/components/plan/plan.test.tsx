import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {EditPanel, TitleInput} from '../forms/EditPanel';
import {GoalItem, MilestoneItem, PlanWorkItem} from './PlanItems';
import {
  AnsweredQuestion,
  AskQuestion,
  type NewQuestion,
  OpenQuestion,
  type QuestionAnswer,
} from './Question';

const ACCENT = '#6b76db';

const SCOPES = [
  {label: 'openid email profile', description: 'Sign-in only.'},
  {label: '…plus calendar.readonly', description: 'For the calendar sync.'},
];

describe('OpenQuestion', () => {
  it('takes one of its options, says who hears it, and answers', async () => {
    const onAnswer = vi.fn<(answer: QuestionAnswer) => void>();
    await render(
      <OpenQuestion
        number={2}
        text="Which scopes do we ask for?"
        options={SCOPES}
        askedBy="Claude Code on W3"
        time="14:04"
        answersTo="Claude Code on W3"
        onAnswer={onAnswer}
      />,
    );
    const answer = page.getByRole('button', {name: 'Answer'});

    await expect.element(page.getByText('Pick one')).toBeVisible();
    await expect
      .element(page.getByText('The answer goes to Claude Code on W3'))
      .toBeVisible();
    await expect.element(answer).toBeDisabled();
    await page.getByText('openid email profile').click();
    await page.getByText('…plus calendar.readonly').click();
    await answer.click();

    expect(onAnswer).toHaveBeenCalledWith({chosen: [1], words: ''});
    const picked = page.getByRole('radio', {name: /calendar\.readonly/});
    expect(styleOf(picked.element()).borderTopColor).toBe(rgb(ACCENT));
  });

  it('takes any of its options with words of the person’s own', async () => {
    const onAnswer = vi.fn<(answer: QuestionAnswer) => void>();
    await render(
      <OpenQuestion
        number={4}
        text="Which checks run on Review?"
        multiple
        options={[
          {label: 'pnpm test'},
          {label: 'pnpm lint'},
          {label: 'pnpm build'},
        ]}
        askedBy="project chat"
        answersTo="Claude Code in the project chat"
        onAnswer={onAnswer}
      />,
    );

    await expect.element(page.getByText('Pick any')).toBeVisible();
    await page.getByRole('checkbox', {name: 'pnpm lint'}).click();
    await page.getByRole('checkbox', {name: 'pnpm test'}).click();
    await page
      .getByRole('textbox', {name: 'Your own words'})
      .fill(' And the e2e tests, but only on main. ');
    await userEvent.keyboard('{Enter}');

    expect(onAnswer).toHaveBeenCalledWith({
      chosen: [0, 1],
      words: 'And the e2e tests, but only on main.',
    });
  });

  it('leaves out its head under its event in comments', async () => {
    await render(
      <OpenQuestion
        bare
        number={2}
        text="Which scopes do we ask for?"
        options={SCOPES}
        askedBy="Claude Code on W3"
        answersTo="Claude Code on W3"
        onAnswer={() => {}}
      />,
    );

    expect(page.getByText('Pick one').elements()).toEqual([]);
    await expect
      .element(page.getByRole('form', {name: 'Q2 Which scopes do we ask for?'}))
      .toBeVisible();
  });
});

describe('AnsweredQuestion', () => {
  it('folds to one line: the question, its answer and who asked, the person’s words under it', async () => {
    await render(
      <AnsweredQuestion
        number={3}
        text="Which OAuth library?"
        answer="openid-client"
        words="It already handles PKCE."
        askedBy="project chat"
      />,
    );

    const question = page.getByRole('article', {
      name: 'Q3 Which OAuth library?',
    });
    await expect.element(question.getByText('openid-client')).toBeVisible();
    await expect.element(question.getByText('project chat')).toBeVisible();
    await expect
      .element(question.getByText('“It already handles PKCE.”'))
      .toBeVisible();
  });
});

describe('AskQuestion', () => {
  it('asks with its options, each with a line, dropping blank ones', async () => {
    const onAsk = vi.fn<(question: NewQuestion) => void>();
    await render(<AskQuestion number={4} onAsk={onAsk} onCancel={() => {}} />);

    await expect
      .element(page.getByRole('button', {name: 'Ask'}))
      .toBeDisabled();
    await page
      .getByRole('textbox', {name: 'Question'})
      .fill('Which sign-in providers come after Google?');
    await page.getByRole('button', {name: 'Add option'}).click();
    await page
      .getByRole('textbox', {name: 'Option 1', exact: true})
      .fill('GitHub');
    await page
      .getByRole('textbox', {name: 'Option 1, said more'})
      .fill('Most of our people have it');
    await page.getByRole('button', {name: 'Add option'}).click();
    await page.getByRole('button', {name: 'Ask'}).click();

    expect(onAsk).toHaveBeenCalledWith({
      text: 'Which sign-in providers come after Google?',
      options: [{label: 'GitHub', description: 'Most of our people have it'}],
    });
  });

  it('removes an option, and gives up on Esc', async () => {
    const onAsk = vi.fn<(question: NewQuestion) => void>();
    const onCancel = vi.fn<() => void>();
    await render(<AskQuestion number={4} onAsk={onAsk} onCancel={onCancel} />);

    await page.getByRole('textbox', {name: 'Question'}).fill('Which?');
    await page.getByRole('button', {name: 'Add option'}).click();
    await page
      .getByRole('textbox', {name: 'Option 1', exact: true})
      .fill('One');
    await page.getByRole('button', {name: 'Remove option 1'}).click();
    await page.getByRole('button', {name: 'Ask'}).click();
    await page.getByRole('textbox', {name: 'Question'}).click();
    await userEvent.keyboard('{Escape}');

    expect(onAsk).toHaveBeenCalledWith({text: 'Which?', options: []});
    expect(onCancel).toHaveBeenCalledOnce();
  });
});

describe('GoalItem and MilestoneItem', () => {
  it('show a goal with its description, edited and removed from its row', async () => {
    const onEdit = vi.fn<() => void>();
    const onRemove = vi.fn<() => void>();
    await render(
      <GoalItem
        number={1}
        text="People sign in with Google"
        description="Through the Google consent screen"
        onEdit={onEdit}
        onRemove={onRemove}
      />,
    );

    await expect
      .element(page.getByText('Through the Google consent screen'))
      .toBeVisible();
    await page.getByText('People sign in with Google').hover();
    await page.getByRole('button', {name: 'Edit G1'}).click();
    await page.getByRole('button', {name: 'Remove G1'}).click();

    expect(onEdit).toHaveBeenCalledOnce();
    expect(onRemove).toHaveBeenCalledOnce();
  });

  it('show a milestone with how many are approved, and its work items', async () => {
    const onOpen = vi.fn<() => void>();
    await render(
      <MilestoneItem
        number={1}
        title="Sign-in works"
        description="The OAuth client, its callback and the users table"
        approved={{count: 1, of: 2}}
      >
        <PlanWorkItem
          number={1}
          title="Auth settings screen"
          session="working"
          column="Review"
          approved
          onOpen={onOpen}
        />
        <PlanWorkItem number={4} title="Callback route" column="Todo" />
      </MilestoneItem>,
    );
    const milestone = page.getByRole('region', {name: 'M1 Sign-in works'});

    await expect.element(milestone.getByText('1 of 2 approved')).toBeVisible();
    await expect.element(milestone.getByText('working')).toBeVisible();
    await expect
      .element(milestone.getByRole('img', {name: 'Approved'}))
      .toBeVisible();
    await milestone.getByRole('button', {name: 'Auth settings screen'}).click();

    expect(onOpen).toHaveBeenCalledOnce();
    expect(
      milestone.getByRole('img', {name: 'Approved'}).elements(),
    ).toHaveLength(1);
  });
});

describe('EditPanel', () => {
  it('saves its fields on Enter, gives up on Esc', async () => {
    const onConfirm = vi.fn<(title: string) => void>();
    const onCancel = vi.fn<() => void>();
    function Editing() {
      const [title, setTitle] = useState('Google auth');
      return (
        <EditPanel
          label="Edit the task"
          hint="Its agents read the change on their next turn"
          onConfirm={() => onConfirm(title)}
          onCancel={onCancel}
          confirmDisabled={title.trim() === ''}
        >
          <TitleInput label="Title" value={title} onValueChange={setTitle} />
        </EditPanel>
      );
    }
    await render(<Editing />);
    const title = page.getByRole('textbox', {name: 'Title'});

    expect(styleOf(title.element()).fontSize).toBe('22px');
    await title.fill('Google sign-in');
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard('{Escape}');

    expect(onConfirm).toHaveBeenCalledWith('Google sign-in');
    expect(onCancel).toHaveBeenCalledOnce();
    await title.fill('');
    await expect
      .element(page.getByRole('button', {name: 'Save'}))
      .toBeDisabled();
  });
});

describe('MilestoneItem’s approvals', () => {
  it('ticks its approved count, and fills the line under its head to match', async () => {
    function Approving() {
      const [count, setCount] = useState(1);
      return (
        <div>
          <button type="button" onClick={() => setCount(3)}>
            Approve
          </button>
          <MilestoneItem
            number={1}
            title="Sign in works"
            approved={{count, of: 4}}
          />
        </div>
      );
    }
    await render(<Approving />);
    const line = () =>
      document.querySelector<HTMLElement>('[data-approved-line]')!.style.scale;

    await expect.element(page.getByText('1 of 4 approved')).toBeVisible();
    expect(line()).toBe('0.25 1');
    await page.getByRole('button', {name: 'Approve'}).click();

    await expect.element(page.getByText('3 of 4 approved')).toBeVisible();
    expect(line()).toBe('0.75 1');
  });
});

describe('OpenQuestion’s own words', () => {
  function Asking({onAnswer}: {onAnswer: (answer: QuestionAnswer) => void}) {
    return (
      <div className="w-400">
        <OpenQuestion
          number={1}
          text="Which pages should it cover?"
          options={[]}
          askedBy="project chat"
          answersTo="the project chat"
          onAnswer={onAnswer}
        />
      </div>
    );
  }

  it('grows with what is typed, a line with Shift+Enter, and answers on Enter', async () => {
    const onAnswer = vi.fn<(answer: QuestionAnswer) => void>();
    await render(<Asking onAnswer={onAnswer} />);
    const box = page.getByRole('textbox', {name: 'Your own words'});
    const height = () => box.element().getBoundingClientRect().height;
    const one = height();

    await box.click();
    await userEvent.keyboard('The board{Shift>}{Enter}{/Shift}and the plan');
    expect(height()).toBeGreaterThan(one);
    expect(onAnswer).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');

    expect(onAnswer).toHaveBeenCalledWith({
      chosen: [],
      words: 'The board\nand the plan',
    });
  });

  it('sparks from Answer as it is pressed', async () => {
    await render(<Asking onAnswer={() => {}} />);

    await page.getByRole('textbox', {name: 'Your own words'}).fill('Both');
    const answer = page.getByRole('button', {name: 'Answer'}).element();
    const spark = answer.querySelector<HTMLCanvasElement>(
      'canvas[data-click-spark]',
    );
    expect(spark).not.toBeNull();
    await page.getByRole('button', {name: 'Answer'}).click();
    await expect
      .poll(() => {
        const {data} = spark!
          .getContext('2d')!
          .getImageData(0, 0, spark!.width, spark!.height);
        return data.some((value, at) => at % 4 === 3 && value > 0);
      })
      .toBe(true);
  });
});
