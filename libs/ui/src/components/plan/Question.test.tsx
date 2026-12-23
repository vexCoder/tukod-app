import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {
  AnsweredQuestion,
  AskQuestion,
  GivenAnswers,
  type NewQuestion,
  OpenQuestion,
  type QuestionAnswer,
  WaitingQuestion,
} from './Question';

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

const asked = {
  number: 2,
  text: 'Which scopes do we ask for?',
  options: SCOPES,
};
const form = () =>
  page.getByRole('form', {name: 'Q2 Which scopes do we ask for?'});
const option = (name: RegExp) => form().getByRole('button', {name});

describe('OpenQuestion', () => {
  it('is answered by picking its option, with no button to press', async () => {
    const onAnswer = vi.fn<(answer: QuestionAnswer) => void>();
    await render(
      <OpenQuestion
        {...asked}
        time="14:04"
        hint="Goes on"
        onAnswer={onAnswer}
      />,
    );

    await expect.element(page.getByText('Pick one · 14:04')).toBeVisible();
    await expect.element(page.getByText('Goes on')).toBeVisible();
    expect(form().getByRole('button', {name: 'Done'}).elements()).toEqual([]);
    await option(/calendar\.readonly/).click();

    expect(onAnswer.mock.calls).toEqual([[{chosen: [1], words: ''}]]);
    await expect
      .element(option(/calendar\.readonly/))
      .toHaveAttribute('aria-pressed', 'true');
  });

  it('is picked with the keyboard on Enter, not by moving to an option', async () => {
    const onAnswer = vi.fn<(answer: QuestionAnswer) => void>();
    await render(<OpenQuestion {...asked} onAnswer={onAnswer} />);

    await userEvent.tab();
    await userEvent.tab();
    expect(onAnswer).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');

    expect(onAnswer.mock.calls).toEqual([[{chosen: [1], words: ''}]]);
  });

  it('takes any of its options with words of the person’s own, on Done or Enter', async () => {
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
        onAnswer={onAnswer}
      />,
    );
    const done = page.getByRole('button', {name: 'Done'});

    await expect.element(page.getByText('Pick any')).toBeVisible();
    await expect.element(done).toBeDisabled();
    await page.getByRole('checkbox', {name: 'pnpm lint'}).click();
    await page.getByRole('checkbox', {name: 'pnpm test'}).click();
    expect(onAnswer).not.toHaveBeenCalled();
    await done.click();
    await page
      .getByRole('textbox', {name: 'Your own words'})
      .fill(' And the e2e tests, but only on main. ');
    await userEvent.keyboard('{Enter}');

    expect(onAnswer.mock.calls).toEqual([
      [{chosen: [0, 1], words: ''}],
      [{chosen: [0, 1], words: 'And the e2e tests, but only on main.'}],
    ]);
  });

  it('takes nothing while it can’t be answered, or while an answer is on its way', async () => {
    let settle = () => {};
    const onAnswer = vi.fn<() => Promise<void>>(
      () =>
        new Promise(resolve => {
          settle = resolve;
        }),
    );
    const {rerender} = await render(
      <OpenQuestion {...asked} onAnswer={onAnswer} disabled />,
    );
    const box = form().getByRole('textbox', {name: 'Your own words'});
    await expect.element(option(/openid/)).toBeDisabled();
    await expect.element(box).toBeDisabled();

    await rerender(<OpenQuestion {...asked} onAnswer={onAnswer} />);
    await option(/openid/).click();
    await expect.element(option(/calendar/)).toBeDisabled();
    settle();

    await expect.element(option(/calendar/)).toBeEnabled();
    expect(onAnswer).toHaveBeenCalledOnce();
  });

  it('shows the answer it has while that is changed, and keeps it on Keep it, Esc or picking the same', async () => {
    const onAnswer = vi.fn<(answer: QuestionAnswer) => void>();
    const onKeep = vi.fn<() => void>();
    await render(
      <OpenQuestion
        {...asked}
        answer={{chosen: [0], words: ''}}
        onAnswer={onAnswer}
        onKeep={onKeep}
        onSkip={() => {}}
      />,
    );

    await expect
      .element(option(/openid/))
      .toHaveAttribute('aria-pressed', 'true');
    expect(form().getByRole('button', {name: 'Skip'}).elements()).toEqual([]);
    await option(/openid/).click();
    await form().getByRole('button', {name: 'Keep it'}).click();
    await form().getByRole('textbox', {name: 'Your own words'}).click();
    await userEvent.keyboard('{Escape}');
    expect(onKeep).toHaveBeenCalledTimes(3);
    expect(onAnswer).not.toHaveBeenCalled();
    await option(/calendar/).click();

    expect(onAnswer.mock.calls).toEqual([[{chosen: [1], words: ''}]]);
  });

  it('can be skipped, or talked over first', async () => {
    const onSkip = vi.fn<() => void>();
    const onDiscuss = vi.fn<() => void>();
    await render(
      <OpenQuestion
        {...asked}
        onAnswer={() => {}}
        onSkip={onSkip}
        onDiscuss={onDiscuss}
      />,
    );

    await page.getByRole('button', {name: 'Skip for now'}).click();
    await page.getByRole('button', {name: 'Discuss'}).click();

    expect(onSkip).toHaveBeenCalledOnce();
    expect(onDiscuss).toHaveBeenCalledOnce();
  });

  it('says which of several it is, with ways to the others', async () => {
    const onNext = vi.fn<() => void>();
    await render(
      <OpenQuestion
        {...asked}
        onAnswer={() => {}}
        steps={{about: 'For TUK-12', at: 1, of: 4, onNext}}
      />,
    );

    await expect.element(page.getByText('For TUK-12')).toBeVisible();
    await expect.element(page.getByText('1 of 4')).toBeVisible();
    await expect
      .element(page.getByRole('button', {name: 'Question before'}))
      .toBeDisabled();
    await page.getByRole('button', {name: 'Next question'}).click();
    expect(onNext).toHaveBeenCalledOnce();
  });

  it('says why the answer was refused, in red over its actions', async () => {
    await render(
      <OpenQuestion
        {...asked}
        onAnswer={() => {}}
        onSkip={() => {}}
        error="The task has no question Q2."
      />,
    );

    const alert = form().getByRole('alert');
    await expect
      .element(alert)
      .toHaveTextContent('The task has no question Q2.');
    expect(styleOf(alert.element()).color).toBe(rgb(FAILED));
    expect(alert.element().getBoundingClientRect().bottom).toBeLessThan(
      form()
        .getByRole('button', {name: 'Skip for now'})
        .element()
        .getBoundingClientRect().top,
    );
  });
});

describe('WaitingQuestion', () => {
  it('is one line that says who waits, and goes to where it is answered', async () => {
    const onAnswer = vi.fn<() => void>();
    await render(
      <WaitingQuestion
        number={2}
        text="Which scopes do we ask for?"
        note="Build is waiting"
        onAnswer={onAnswer}
      />,
    );
    const line = page.getByRole('article', {
      name: 'Q2 Which scopes do we ask for?',
    });

    await expect.element(line.getByText('Build is waiting')).toBeVisible();
    await line.getByRole('button', {name: 'Answer'}).click();

    expect(onAnswer).toHaveBeenCalledOnce();
  });
});

describe('AnsweredQuestion', () => {
  it('folds to one line: the question and its answer, the person’s words under it, and Change', async () => {
    const onChange = vi.fn<() => void>();
    await render(
      <AnsweredQuestion
        number={3}
        text="Which OAuth library?"
        answer="openid-client"
        words="It already handles PKCE."
        onChange={onChange}
      />,
    );

    const question = page.getByRole('article', {
      name: 'Q3 Which OAuth library?',
    });
    await expect.element(question.getByText('openid-client')).toBeVisible();
    await expect
      .element(question.getByText('“It already handles PKCE.”'))
      .toBeVisible();
    await question.getByRole('button', {name: 'Change'}).click();
    expect(onChange).toHaveBeenCalledOnce();
  });
});

it('shows a short answer whole beside a long question', async () => {
  await render(
    <div style={{width: 480}}>
      <AnsweredQuestion
        number={4}
        text="Which ticket number goes in the branch name? The branch it follows uses J1210."
        answer="No ticket number"
        onChange={() => {}}
      />
    </div>,
  );

  const cut = (words: string | RegExp) => {
    const {scrollWidth, clientWidth} = page
      .getByText(words, {exact: true})
      .element();
    return scrollWidth > clientWidth;
  };
  expect(cut(/^Which ticket number/)).toBe(true);
  expect(cut('No ticket number')).toBe(false);
});

describe('GivenAnswers', () => {
  const lines = (container: Element) =>
    [...container.querySelectorAll('p, dt, dd')].map(line => line.textContent);

  it('counts several, each question over its answer, a skipped one said so', async () => {
    const {container} = await render(
      <GivenAnswers
        answers={[
          {question: 'Where do tokens live?', answer: 'The OS keychain'},
          {question: 'Which library?', answer: null},
          {question: 'Which one?', answer: 'Both'},
        ]}
      />,
    );

    expect(lines(container)).toEqual([
      'Answered 2 questions',
      'Where do tokens live?',
      'The OS keychain',
      'Which library?',
      'Skipped for now',
      'Which one?',
      'Both',
    ]);
  });

  it('shows what a changed answer was, fainter before the new', async () => {
    const {container} = await render(
      <GivenAnswers
        answers={[
          {question: 'Ticket?', answer: 'No ticket number', was: 'J1210'},
        ]}
      />,
    );

    expect(lines(container)).toEqual(['Ticket?', 'J1210No ticket number']);
    const was = page.getByText('J1210', {exact: true}).element();
    expect(styleOf(was).color).not.toBe(styleOf(was.parentElement!).color);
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

  it('sparks from Done as it is pressed', async () => {
    await render(<Asking onAnswer={() => {}} />);

    await page.getByRole('textbox', {name: 'Your own words'}).fill('Both');
    const answer = page.getByRole('button', {name: 'Done'}).element();
    const spark = answer.querySelector<HTMLCanvasElement>(
      'canvas[data-click-spark]',
    );
    expect(spark).not.toBeNull();
    await page.getByRole('button', {name: 'Done'}).click();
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
