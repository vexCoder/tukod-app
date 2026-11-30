import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {
  AnsweredQuestion,
  AskQuestion,
  type NewQuestion,
  OpenQuestion,
  type QuestionAnswer,
} from './Question';

// The accent is Mono (design/tukod.figcraft, DS — Theme).
const ACCENT = '#e6e6e8';
const FAILED = '#e5534b';

/** The lowest opacity the element is seen at over the next `ms`, frame by frame. */
function lowestOpacity(find: () => Element, ms = 300): Promise<number> {
  return new Promise(resolve => {
    let lowest = Number.POSITIVE_INFINITY;
    const end = performance.now() + ms;
    const look = () => {
      lowest = Math.min(lowest, Number(getComputedStyle(find()).opacity));
      if (performance.now() < end) requestAnimationFrame(look);
      else resolve(lowest);
    };
    look();
  });
}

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

  it('takes nothing, its Answer dimmed, while it can’t be answered', async () => {
    await render(
      <OpenQuestion
        number={2}
        text="Which scopes do we ask for?"
        options={SCOPES}
        askedBy="Claude Code on W3"
        answersTo="Claude Code on W3"
        onAnswer={() => {}}
        disabled
      />,
    );

    await expect
      .element(page.getByRole('radio', {name: /calendar\.readonly/}))
      .toBeDisabled();
    await expect
      .element(page.getByRole('textbox', {name: 'Your own words'}))
      .toBeDisabled();
    const answer = page.getByRole('button', {name: 'Answer'});
    await expect.element(answer).toBeDisabled();
    expect(styleOf(answer.element()).opacity).toBe('0.35');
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

describe('OpenQuestion’s refusal', () => {
  it('says why the answer was refused, in red over its actions', async () => {
    await render(
      <OpenQuestion
        number={2}
        text="Which scopes do we ask for?"
        options={SCOPES}
        askedBy="You"
        answersTo="whoever works this task"
        onAnswer={() => {}}
        error="The task has no question Q2."
      />,
    );
    const question = page.getByRole('form', {
      name: 'Q2 Which scopes do we ask for?',
    });

    const alert = question.getByRole('alert');
    await expect
      .element(alert)
      .toHaveTextContent('The task has no question Q2.');
    expect(styleOf(alert.element()).color).toBe(rgb(FAILED));
    expect(alert.element().getBoundingClientRect().bottom).toBeLessThan(
      question
        .getByRole('button', {name: 'Answer'})
        .element()
        .getBoundingClientRect().top,
    );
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
      multiple: false,
    });
  });

  it('asks for any of its options to be picked once Multiple answers is ticked', async () => {
    const onAsk = vi.fn<(question: NewQuestion) => void>();
    await render(<AskQuestion number={4} onAsk={onAsk} onCancel={() => {}} />);
    const multiple = page.getByRole('checkbox', {name: 'Multiple answers'});

    await expect.element(multiple).not.toBeChecked();
    await page
      .getByRole('textbox', {name: 'Question'})
      .fill('Which providers come next?');
    await page.getByRole('button', {name: 'Add option'}).click();
    await page
      .getByRole('textbox', {name: 'Option 1', exact: true})
      .fill('GitHub');
    await page.getByRole('button', {name: 'Add option'}).click();
    await page
      .getByRole('textbox', {name: 'Option 2', exact: true})
      .fill('Microsoft');
    await multiple.click();
    await page.getByRole('button', {name: 'Ask'}).click();

    expect(onAsk).toHaveBeenCalledWith({
      text: 'Which providers come next?',
      options: [{label: 'GitHub'}, {label: 'Microsoft'}],
      multiple: true,
    });
  });

  it('slides a new option in under the last', async () => {
    await render(
      <AskQuestion number={4} onAsk={() => {}} onCancel={() => {}} />,
    );
    await page.getByRole('button', {name: 'Add option'}).click();
    await page
      .getByRole('textbox', {name: 'Option 1', exact: true})
      .fill('GitHub');

    await page.getByRole('button', {name: 'Add option'}).click();

    const second = page.getByRole('textbox', {name: 'Option 2', exact: true});
    const row = () => second.element().closest('[data-option]')!.parentElement!;
    expect(await lowestOpacity(row)).toBeLessThan(1);
    await expect.poll(() => getComputedStyle(row()).opacity).toBe('1');
    expect(second.element().getBoundingClientRect().top).toBeGreaterThan(
      page
        .getByRole('textbox', {name: 'Option 1', exact: true})
        .element()
        .getBoundingClientRect().bottom,
    );
  });

  it('says why asking was refused', async () => {
    await render(
      <AskQuestion
        number={4}
        onAsk={() => {}}
        onCancel={() => {}}
        error="There is no task TUK-9."
      />,
    );

    await expect
      .element(page.getByRole('form', {name: 'Ask Q4'}).getByRole('alert'))
      .toHaveTextContent('There is no task TUK-9.');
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

    expect(onAsk).toHaveBeenCalledWith({
      text: 'Which?',
      options: [],
      multiple: false,
    });
    expect(onCancel).toHaveBeenCalledOnce();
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
