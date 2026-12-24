import {type ReactNode, useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {Composer} from '../chat/Composer';
import {Markdown} from '../chat/Markdown';
import {TextField} from '../forms/TextField';
import {ScopeItem} from '../plan/ScopeItem';
import {
  TaggedText,
  TaskChip,
  TaskTagsProvider,
  type TaskTagsValue,
} from './TaskTags';

const TASKS = [
  {key: 'TUK-14', title: 'Sign out everywhere', color: 'gray'},
  {key: 'TUK-9', title: 'Find accounts by email', color: 'green'},
] as const;

/** Around `children`, TUK-14 and TUK-9, whose pages are at #/<key>. */
function Around({
  children,
  own,
}: {
  children: ReactNode;
  own?: TaskTagsValue['own'];
}) {
  return (
    <TaskTagsProvider
      tasks={TASKS}
      own={own}
      linkTo={(key, part) => props => (
        <a {...props} href={part ? `#/${key}/${part}` : `#/${key}`} />
      )}
    >
      {children}
    </TaskTagsProvider>
  );
}

const nine = () => page.getByRole('link', {name: 'TUK-9'});
const list = () => page.getByRole('listbox', {name: 'What to tag'});
const options = () =>
  list()
    .getByRole('option')
    .elements()
    .map(option => option.textContent);

describe('a tag in a text', () => {
  it('is a link to the task with its colour and key, its title on hover', async () => {
    await render(
      <Around>
        <p>
          <TaggedText text="As #tuk-9 does, not #TUK-99." />
        </p>
      </Around>,
    );

    await expect.element(nine()).toHaveAttribute('href', '#/TUK-9');
    await expect
      .element(nine())
      .toHaveAttribute('title', 'Find accounts by email');
    expect(
      nine()
        .element()
        .querySelector('[data-color]')
        ?.getAttribute('data-color'),
    ).toBe('green');
    expect(page.getByRole('paragraph').element().textContent).toBe(
      'As TUK-9 does, not #TUK-99.',
    );
  });

  it('is one in Markdown too, but not in code or in the words of a link', async () => {
    await render(
      <Around>
        <Markdown text="**After #TUK-9** and `#TUK-14`, [see #TUK-14](https://x.dev)" />
      </Around>,
    );

    await expect.element(nine()).toBeVisible();
    await expect
      .element(page.getByRole('link', {name: 'TUK-14', exact: true}))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole('link', {name: 'see #TUK-14'}))
      .toHaveAttribute('href', 'https://x.dev');
  });

  it('is only its words where no tasks are around', async () => {
    await render(<Markdown text="After #TUK-9" />);
    await expect.element(page.getByText('After #TUK-9')).toBeVisible();
    await expect.element(nine()).not.toBeInTheDocument();
  });

  it('is one in what a scope changes, a link of its own over the line’s', async () => {
    await render(
      <Around>
        <ScopeItem
          place={{
            number: 1,
            scope: 'api',
            module: 'auth/',
            changes: 'As #TUK-9',
            impact: 'low',
            notes: '',
          }}
          render={<a href="#place" />}
        />
      </Around>,
    );
    await expect.element(nine()).toBeVisible();
    const {left, top, width, height} = nine().element().getBoundingClientRect();
    const at = document.elementFromPoint(left + width / 2, top + height / 2);
    expect(nine().element().contains(at)).toBe(true);
  });
});

describe('a part of the page’s task', () => {
  const PARTS = [
    {
      key: 'S1',
      name: 'users.ts',
      title: 'src/api/users.ts',
      about: 'Finds them by email',
      mark: <i>▂▄▆</i>,
    },
    {
      key: 'Q2',
      name: 'Which one?',
      title: 'Which one?',
      note: 'Open',
      mark: '',
    },
  ];
  const Own = ({children}: {children: ReactNode}) => (
    <Around own={{key: 'TUK-1', parts: PARTS}}>{children}</Around>
  );
  const link = (name: string | RegExp) => page.getByRole('link', {name});

  it('is a link to it with its mark and number, and says what it is while hovered', async () => {
    await render(
      <Own>
        <p>
          <TaggedText text="See #s1, #TUK-1-Q2 and #S7" />
        </p>
      </Own>,
    );

    await expect.element(link('Q2')).toHaveAttribute('href', '#/TUK-1/Q2');
    await expect.element(link(/S1$/)).toHaveAttribute('href', '#/TUK-1/S1');
    // There is no S7: it stays as written.
    expect(page.getByRole('paragraph').element().textContent).toBe(
      'See ▂▄▆S1, Q2 and #S7',
    );

    await link(/S1$/).hover();
    await expect.element(page.getByText('src/api/users.ts')).toBeVisible();
    await expect.element(page.getByText('Finds them by email')).toBeVisible();
  });

  it('is one in Markdown too', async () => {
    await render(
      <Own>
        <Markdown text="**#S1** is done, not `#Q2`" />
      </Own>,
    );
    await expect.element(link(/S1$/)).toBeVisible();
    await expect.element(link('Q2')).not.toBeInTheDocument();
  });

  it('of another task is that task’s chip, opening the part', async () => {
    await render(
      <Own>
        <TaggedText text="As #TUK-9-W3 does, not #TUK-99-W3" />
      </Own>,
    );
    await expect
      .element(link('TUK-9-W3'))
      .toHaveAttribute('href', '#/TUK-9/W3');
    await expect.element(link('TUK-99-W3')).not.toBeInTheDocument();
  });

  it('is only its words where no task’s page is around', async () => {
    await render(
      <Around>
        <p>
          <TaggedText text="See #S1" />
        </p>
      </Around>,
    );
    await expect.element(page.getByText('See #S1')).toBeVisible();
    await expect.element(link(/S1/)).not.toBeInTheDocument();
  });

  it('is listed before the tasks, and only its kind once its letter is typed', async () => {
    function Typed() {
      const [value, setValue] = useState('');
      return (
        <Composer
          status="idle"
          value={value}
          onValueChange={setValue}
          onSend={() => {}}
        />
      );
    }
    await render(
      <Own>
        <Typed />
      </Own>,
    );
    await page.getByRole('textbox').click();
    await userEvent.keyboard('Check #');
    await expect
      .poll(options)
      .toEqual([
        '▂▄▆S1users.ts',
        'Q2Which one?Open',
        'TUK-14Sign out everywhere',
        'TUK-9Find accounts by email',
      ]);

    await userEvent.keyboard('q');
    await expect.poll(options).toEqual(['Q2Which one?Open']);
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByRole('textbox')).toHaveValue('Check #Q2 ');
  });
});

describe('TaskChip', () => {
  it('says where it is with its title, and comes off with its ×', async () => {
    const onRemove = vi.fn<() => void>();
    await render(<TaskChip task={TASKS[1]} note="Done" onRemove={onRemove} />);
    await expect
      .element(page.getByTitle('Find accounts by email · Done'))
      .toBeVisible();
    await page.getByRole('button', {name: 'Remove TUK-9'}).click();
    expect(onRemove).toHaveBeenCalledOnce();
  });

  it('opens its page and comes off, each on its own', async () => {
    const onRemove = vi.fn<() => void>();
    await render(
      <TaskChip
        task={TASKS[1]}
        render={<a href="#nine" />}
        onRemove={onRemove}
      />,
    );
    const link = page.getByRole('link', {name: 'TUK-9', exact: true});
    const remove = page.getByRole('button', {name: 'Remove TUK-9'});
    expect(link.element().contains(remove.element())).toBe(false);

    await remove.click();
    expect(onRemove).toHaveBeenCalledOnce();
    expect(location.hash).toBe('');

    await link.click();
    expect(location.hash).toBe('#nine');
    location.hash = '';
  });
});

describe('a # in a field', () => {
  function Field({tags}: {tags?: boolean}) {
    const [value, setValue] = useState('');
    return (
      <TextField
        label="Overview"
        multiline
        tags={tags}
        value={value}
        onValueChange={setValue}
      />
    );
  }
  const field = () => page.getByRole('textbox', {name: 'Overview'});

  it('lists the tasks, narrows as more is typed, and puts the one picked in', async () => {
    await render(
      <Around>
        <Field tags />
      </Around>,
    );
    await field().click();
    await userEvent.keyboard('As #');
    await expect.element(list()).toBeVisible();
    expect(options()).toEqual([
      'TUK-14Sign out everywhere',
      'TUK-9Find accounts by email',
    ]);

    await userEvent.keyboard('acc');
    await expect.poll(options).toEqual(['TUK-9Find accounts by email']);
    await userEvent.keyboard('{Enter}');

    await expect.element(field()).toHaveValue('As #TUK-9 ');
    await expect.element(list()).not.toBeInTheDocument();
    await userEvent.keyboard('does');
    await expect.element(field()).toHaveValue('As #TUK-9 does');
  });

  it('is a plain # in a field that takes no tags', async () => {
    await render(
      <Around>
        <Field />
      </Around>,
    );
    await field().click();
    await userEvent.keyboard('As #{Enter}x');
    await expect.element(field()).toHaveValue('As #\nx');
    await expect.element(list()).not.toBeInTheDocument();
  });

  it('lists them in a message beside the agents an @ does', async () => {
    const onSend = vi.fn<(text: string) => void>();
    function Typed() {
      const [value, setValue] = useState('');
      return (
        <Composer
          status="idle"
          value={value}
          onValueChange={setValue}
          onSend={onSend}
          mentions={[{id: 'a', name: 'Build'}]}
        />
      );
    }
    await render(
      <Around>
        <Typed />
      </Around>,
    );
    await page.getByRole('textbox').click();
    await userEvent.keyboard('@{Enter}');
    await userEvent.keyboard('see #14');
    await expect.poll(options).toEqual(['TUK-14Sign out everywhere']);
    await userEvent.keyboard('{Enter}');
    await expect
      .element(page.getByRole('textbox'))
      .toHaveValue('@Build see #TUK-14 ');
    expect(onSend).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    expect(onSend.mock.calls[0]?.[0]).toBe('@Build see #TUK-14');
  });

  it('lists them where Enter saves: it picks one before it does', async () => {
    const onSubmit = vi.fn<() => void>();
    function Notes() {
      const [notes, setNotes] = useState('');
      return (
        <form
          onSubmit={event => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <TextField
            label="Notes"
            multiline
            tags
            enterSaves
            value={notes}
            onValueChange={setNotes}
          />
        </form>
      );
    }
    await render(
      <Around>
        <Notes />
      </Around>,
    );
    const notes = page.getByRole('textbox', {name: 'Notes'});
    await notes.click();
    await userEvent.keyboard('#9');
    await expect.element(list()).toBeVisible();
    await userEvent.keyboard('{Enter}');
    await expect.element(notes).toHaveValue('#TUK-9 ');
    expect(onSubmit).not.toHaveBeenCalled();
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}Then');
    await expect.element(notes).toHaveValue('#TUK-9 \nThen');
    expect(onSubmit).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledOnce();
  });
});
